import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { isDue } from './clock.js';
import { LONG_PROMPT_TOKENS } from './pricing.js';

// Claude Code deletes old transcripts, so this database is the only lasting record of past usage.

const TOKEN_COLUMNS = ['input', 'output', 'write5m', 'write1h', 'cacheRead', 'webSearch'];
const DETAIL_COLUMNS = ['model', 'fast', 'us', ...TOKEN_COLUMNS];
const COLUMNS = ['id', 'ts', 'effort', ...DETAIL_COLUMNS, 'device'];

// usage.device is '' for this computer, otherwise the ID of the synced computer it came from.
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS usage (
    id TEXT PRIMARY KEY, ts INTEGER NOT NULL, model TEXT NOT NULL, effort TEXT NOT NULL,
    fast INTEGER NOT NULL, us INTEGER NOT NULL,
    ${TOKEN_COLUMNS.map((c) => `${c} INTEGER NOT NULL`).join(', ')},
    device TEXT NOT NULL
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS usageByTime ON usage (ts);
  CREATE TABLE IF NOT EXISTS files (
    path TEXT PRIMARY KEY, size INTEGER NOT NULL, mtime REAL NOT NULL,
    offset INTEGER NOT NULL, tail TEXT NOT NULL
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS remoteFiles (
    path TEXT PRIMARY KEY, size INTEGER NOT NULL, mtime REAL NOT NULL
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS unsyncedDays (day TEXT PRIMARY KEY) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS devices (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, platform TEXT NOT NULL, updatedAt INTEGER NOT NULL
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
`;

// For databases from before the effort was recorded: reads every transcript once more to fill it in, and
// sends everything to the cloud folder again.
const HAS_EFFORT = "SELECT 1 FROM pragma_table_info('usage') WHERE name = 'effort'";
const ADD_EFFORT = `
  BEGIN;
  ALTER TABLE usage ADD COLUMN effort TEXT NOT NULL DEFAULT '';
  DELETE FROM files;
  DELETE FROM meta WHERE key = 'syncFolder';
  COMMIT;
`;

const SQLITE_CORRUPT = 11;
const SQLITE_NOTADB = 26;
const DAY_MS = 24 * 3600_000;

const utcDay = (ts) => new Date(ts).toISOString().slice(0, 10);

function connect(file) {
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
    db.exec(SCHEMA);
    if (!db.prepare(HAS_EFFORT).get()) db.exec(ADD_EFFORT);
    const { quick_check: result } = db.prepare('PRAGMA quick_check(1)').get();
    if (result !== 'ok') throw Object.assign(new Error(`database check failed: ${result}`), { errcode: SQLITE_CORRUPT });
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

// Returns null when the database is damaged. Any other problem, such as a full disk, is thrown:
// the database itself is fine and will open again later.
function connectUnlessDamaged(file) {
  try {
    return connect(file);
  } catch (error) {
    if ([SQLITE_CORRUPT, SQLITE_NOTADB].includes(error.errcode & 0xff)) return null;
    throw error;
  }
}

function setAside(file) {
  for (const suffix of ['', '-wal', '-shm']) {
    if (fs.existsSync(file + suffix)) fs.renameSync(file + suffix, `${file}.damaged${suffix}`);
  }
}

function restore(file, backup) {
  if (!fs.existsSync(backup)) return;
  fs.copyFileSync(backup, `${file}.tmp`);
  fs.renameSync(`${file}.tmp`, file);
}

// Opens the database. If it is missing or damaged, continues from the daily backup, and if that is
// damaged too, from an empty one, which the transcripts fill again.
function connectOrRestore(file) {
  const backup = `${file}.backup`;
  if (!fs.existsSync(file)) restore(file, backup);
  const db = connectUnlessDamaged(file);
  if (db) return db;
  setAside(file);
  restore(file, backup);
  const restored = connectUnlessDamaged(file);
  if (restored) return restored;
  fs.rmSync(file);
  setAside(backup);
  return connect(file);
}

export function openStore(file) {
  const db = connectOrRestore(file);

  // A response appears on several lines and can be copied into resumed sessions and onto other
  // computers. Keep one row per response: the most complete counts, the earliest time, and the effort
  // as soon as one of them knows it. What this computer recorded itself always wins over a synced copy,
  // so nothing in the sync folder can change it.
  const isOwnAtLast = "(usage.device <> '' AND excluded.device = '')";
  const isSameKind = "((usage.device = '') = (excluded.device = ''))";
  const upsert = db.prepare(`
    INSERT INTO usage (${COLUMNS.join(', ')}) VALUES (${COLUMNS.map((c) => `:${c}`).join(', ')})
    ON CONFLICT (id) DO UPDATE SET
      ts = CASE WHEN ${isOwnAtLast} THEN excluded.ts ELSE min(usage.ts, excluded.ts) END,
      effort = CASE WHEN ${isOwnAtLast} OR usage.effort = '' THEN excluded.effort ELSE usage.effort END,
      ${DETAIL_COLUMNS.map((c) => `${c} = CASE WHEN ${isOwnAtLast} OR excluded.output > usage.output THEN excluded.${c} ELSE usage.${c} END`).join(', ')},
      device = excluded.device
    WHERE ${isOwnAtLast} OR ${isSameKind} AND (
      excluded.output > usage.output
      OR excluded.ts < usage.ts
      OR (usage.effort = '' AND excluded.effort <> '')
    )
  `);
  const markDay = db.prepare('INSERT OR IGNORE INTO unsyncedDays (day) VALUES (?)');
  const getMeta = db.prepare('SELECT value FROM meta WHERE key = ?');
  const setMeta = db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)');
  const getFile = db.prepare('SELECT size, mtime, offset, tail FROM files WHERE path = ?');
  const setFile = db.prepare('INSERT OR REPLACE INTO files (path, size, mtime, offset, tail) VALUES (?, ?, ?, ?, ?)');
  const countChanges = db.prepare('SELECT total_changes() AS n');
  const long = `(input + write5m + write1h + cacheRead > ${LONG_PROMPT_TOKENS}) AS long`;

  return {
    db,

    transaction(work) {
      db.exec('BEGIN');
      try {
        const result = work();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },

    // Returns true when the record added or changed something.
    add(record, device = '') {
      const changed = upsert.run({ ...record, device }).changes > 0;
      if (changed && device === '') markDay.run(utcDay(record.ts));
      return changed;
    },

    meta: (key) => getMeta.get(key)?.value,
    setMeta: (key, value) => setMeta.run(key, String(value)),

    fileState: (path) => getFile.get(path),
    saveFileState: (path, s) => setFile.run(path, s.size, s.mtime, s.offset, s.tail),

    // Token sums since `from`, grouped by everything that affects the price or the game, plus the device.
    totals(from, to = Number.MAX_SAFE_INTEGER) {
      return db
        .prepare(
          `SELECT model, effort, fast, us, device, ${long},
             count(*) AS requests, ${TOKEN_COLUMNS.map((c) => `total(${c}) AS ${c}`).join(', ')}
           FROM usage WHERE ts >= ? AND ts < ?
           GROUP BY model, effort, fast, us, device, long`,
        )
        .all(from, to);
    },

    // Grows with every row written, so an unchanged number means unchanged totals.
    changeCount: () => countChanges.get().n,

    // This computer's requests since `from`, oldest first.
    requestsSince: (from) =>
      db.prepare(`SELECT id, ts, effort, ${DETAIL_COLUMNS.join(', ')}, ${long} FROM usage WHERE ts >= ? AND device = '' ORDER BY ts, id`).all(from),

    firstTimestamp: () => db.prepare('SELECT min(ts) AS ts FROM usage').get().ts,
    lastTimestamp: () => db.prepare('SELECT max(ts) AS ts FROM usage').get().ts,

    // Copies the database once a day, replacing the previous copy only when the new one is complete.
    backup(now = Date.now()) {
      if (!isDue(Number(this.meta('backupAt') ?? 0), DAY_MS, now)) return false;
      const target = `${file}.backup`;
      fs.rmSync(`${target}.tmp`, { force: true });
      this.setMeta('backupAt', now);
      db.prepare('VACUUM INTO ?').run(`${target}.tmp`);
      fs.renameSync(`${target}.tmp`, target);
      return true;
    },

    close: () => db.close(),
  };
}
