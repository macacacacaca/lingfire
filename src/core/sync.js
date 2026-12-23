import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { MAX_COUNT } from './parser.js';

// Computers share usage through a folder in the user's own cloud drive:
//
//   <chosen folder>/Lingfire Sync/<device id>/device.json
//   <chosen folder>/Lingfire Sync/<device id>/2026-12-22.json.gz   one per UTC day
//
// Each computer writes only to its own subfolder, so the cloud drive never sees two writers.
// Day files list single requests, which lets a request recorded on two computers count once.
// They hold times, model names, effort levels and token counts. No text, file names or project names.
//
// The folder may be shared or damaged, so nothing in it is trusted: a file of an unusual kind or size is
// refused, writing never follows a link, and synced usage never changes what this computer recorded.

const FOLDER = 'Lingfire Sync';
const VERSION = 2; // of the files; 1 had no effort
const DAY_FILE = /^(\d{4}-\d{2}-\d{2})\.json\.gz$/;
const DEVICE_FOLDER = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const FIELDS = ['id', 'ts', 'model', 'effort', 'fast', 'us', 'input', 'output', 'write5m', 'write1h', 'cacheRead', 'webSearch'];
// Far above a very busy day, which has tens of thousands of requests and a handful of models.
const MAX_ABOUT_BYTES = 10_000;
const MAX_DAY_BYTES = 8 * 1024 * 1024;
const MAX_UNPACKED_BYTES = 32 * 1024 * 1024;
const MAX_KINDS_A_DAY = 100; // models with their effort levels
const DAY_MS = 24 * 3600_000;

const syncRoot = (chosen) => (path.basename(chosen) === FOLDER ? chosen : path.join(chosen, FOLDER));

function writeFile(file, data) {
  const temporary = path.join(path.dirname(file), `.${path.basename(file)}.tmp`);
  fs.rmSync(temporary, { force: true });
  fs.writeFileSync(temporary, data, { flush: true, flag: 'wx' }); // fails instead of writing through a link
  fs.renameSync(temporary, file);
}

function readFile(file, maxBytes) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.size > maxBytes) throw new Error(`${path.basename(file)} has an unknown format`);
  return fs.readFileSync(file);
}

// Somebody else could have put a link to any folder there.
function refuseLink(dir) {
  if (fs.lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`${path.basename(dir)} is a link`);
}

function markAllDays(db) {
  db.exec(`INSERT OR IGNORE INTO unsyncedDays
    SELECT DISTINCT strftime('%Y-%m-%d', ts / 1000, 'unixepoch') FROM usage WHERE device = ''`);
}

function exportDays(store, dir, device, now) {
  const { db } = store;
  const aboutFile = path.join(dir, 'device.json');
  if (!fs.existsSync(aboutFile)) {
    // First sync to this folder, or its contents were deleted.
    fs.mkdirSync(dir, { recursive: true });
    markAllDays(db);
  }
  const select = db.prepare(
    `SELECT ${FIELDS.join(', ')} FROM usage WHERE device = '' AND ts >= ? AND ts < ? ORDER BY ts, id`,
  );
  const days = db.prepare('SELECT day FROM unsyncedDays ORDER BY day').all();
  for (const { day } of days) {
    const start = Date.parse(`${day}T00:00:00Z`);
    const rows = select.all(start, start + DAY_MS).map((row) => FIELDS.map((f) => row[f]));
    writeFile(path.join(dir, `${day}.json.gz`), zlib.gzipSync(JSON.stringify({ v: VERSION, rows })));
    db.prepare('DELETE FROM unsyncedDays WHERE day = ?').run(day);
  }
  writeFile(aboutFile, JSON.stringify({ v: VERSION, name: device.name, platform: device.platform, updatedAt: now }));
  return days.length;
}

function toRecord(row) {
  if (!Array.isArray(row) || row.length < FIELDS.length) return null;
  const record = Object.fromEntries(FIELDS.map((f, i) => [f, row[i]]));
  const { id, ts, model, effort, fast, us, ...counts } = record;
  const isText = (text, max) => typeof text === 'string' && text.length <= max;
  const isCount = (n, max) => Number.isSafeInteger(n) && n >= 0 && n <= max;
  const valid =
    isText(id, 16) &&
    /^[\w-]{16}$/.test(id) &&
    isText(model, 100) &&
    isText(effort, 20) &&
    isCount(ts, Number.MAX_SAFE_INTEGER) &&
    isCount(fast, 1) &&
    isCount(us, 1) &&
    Object.values(counts).every((n) => isCount(n, MAX_COUNT));
  return valid ? record : null;
}

function importDevice(store, dir, id) {
  const { db } = store;
  const about = JSON.parse(readFile(path.join(dir, 'device.json'), MAX_ABOUT_BYTES));
  if (about.v !== VERSION) throw new Error('other-version');
  db.prepare('INSERT OR REPLACE INTO devices (id, name, platform, updatedAt) VALUES (?, ?, ?, ?)').run(
    id,
    String(about.name).slice(0, 100),
    String(about.platform).slice(0, 20),
    Number.isSafeInteger(about.updatedAt) ? about.updatedAt : 0,
  );

  const known = db.prepare('SELECT size, mtime FROM remoteFiles WHERE path = ?');
  const remember = db.prepare('INSERT OR REPLACE INTO remoteFiles (path, size, mtime) VALUES (?, ?, ?)');
  const importDay = (name) => {
    const file = path.join(dir, name);
    const { size, mtimeMs } = fs.statSync(file);
    const key = `${id}/${name}`;
    const seen = known.get(key);
    if (seen && seen.size === size && seen.mtime === mtimeMs) return;
    const { v, rows } = JSON.parse(zlib.gunzipSync(readFile(file, MAX_DAY_BYTES), { maxOutputLength: MAX_UNPACKED_BYTES }));
    if (v !== VERSION) throw new Error('other-version');
    const kinds = Array.isArray(rows) && new Set(rows.map((row) => `${row?.[FIELDS.indexOf('model')]} ${row?.[FIELDS.indexOf('effort')]}`));
    if (!kinds || kinds.size > MAX_KINDS_A_DAY) throw new Error(`${name} has an unknown format`);
    store.transaction(() => {
      for (const row of rows) {
        const record = toRecord(row);
        if (record) store.add(record, id);
      }
      remember.run(key, size, mtimeMs);
    });
  };

  let problem = null;
  for (const name of fs.readdirSync(dir).filter((n) => DAY_FILE.test(n))) {
    try {
      importDay(name);
    } catch (error) {
      problem ??= error; // the other days are still read
    }
  }
  if (problem) throw problem;
}

// For when sync is turned off or another folder is chosen. The usage of other computers came from the
// old folder, so it goes. The next folder may miss any of this computer's days, so all are sent again.
export function forgetOthers(store, nextFolder = '') {
  if ((store.meta('syncFolder') ?? '') === nextFolder) return;
  store.transaction(() => {
    store.db.exec("DELETE FROM usage WHERE device <> ''; DELETE FROM remoteFiles; DELETE FROM devices;");
    markAllDays(store.db);
    store.setMeta('syncFolder', nextFolder);
  });
}

// Writes this computer's new usage to the folder and reads what the other computers wrote.
// A problem with one computer's files, this one's included, is reported without stopping the rest.
export function sync(store, chosenFolder, device, now = Date.now()) {
  if (!fs.existsSync(chosenFolder)) throw new Error('folder-missing');
  forgetOthers(store, chosenFolder);
  const root = syncRoot(chosenFolder);
  if (root !== chosenFolder) refuseLink(root); // the chosen folder itself may be one
  const problems = [];
  const attempt = (id, work) => {
    try {
      refuseLink(path.join(root, id));
      return work();
    } catch (error) {
      problems.push({ device: id, message: error.message });
      return 0;
    }
  };
  const exportedDays = attempt(device.id, () => exportDays(store, path.join(root, device.id), device, now));
  const others = fs.existsSync(root) ? fs.readdirSync(root).filter((id) => id !== device.id && DEVICE_FOLDER.test(id)) : [];
  for (const id of others) attempt(id, () => importDevice(store, path.join(root, id), id));
  return { exportedDays, problems, syncedAt: now };
}

export const listDevices = (store) => store.db.prepare('SELECT id, name, platform, updatedAt FROM devices').all();
