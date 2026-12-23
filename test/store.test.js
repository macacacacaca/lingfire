import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { listTranscripts, scan } from '../src/core/scanner.js';
import { isDue } from '../src/core/clock.js';
import { openStore } from '../src/core/store.js';
import { addUp, periodStarts, summarize, usageInLimit } from '../src/core/summary.js';
import { cleanUp, line, linkOrSkip, record, rowsOf, tempDir, tempStore } from './helpers.js';

function transcripts(t) {
  const root = tempDir(t);
  const file = (name) => path.join(root, name);
  return {
    root,
    write: (name, text) => {
      fs.mkdirSync(path.dirname(file(name)), { recursive: true });
      fs.writeFileSync(file(name), text);
    },
    append: (name, text) => fs.appendFileSync(file(name), text),
    remove: (name) => fs.rmSync(file(name)),
  };
}

test('counts a response once, however many lines and files repeat it', async (t) => {
  const store = tempStore(t);
  const files = transcripts(t);
  const partial = line({ usage: { output_tokens: 5 } });
  const complete = line({ at: '2026-12-22T04:00:09Z', usage: { output_tokens: 900 } });
  files.write('a/one.jsonl', `${partial}\n${complete}\n`);
  files.write('a/one/subagents/agent-1.jsonl', `${line({ id: 'msg_2' })}\n`);
  files.write('b/resumed.jsonl', `${complete}\n${partial}\n${line({ id: 'msg_3' })}\n`);
  await scan(store, listTranscripts([files.root]));
  const rows = rowsOf(store);
  assert.equal(rows.length, 3);
  const repeated = rows.find((r) => r.output === 900);
  assert.equal(repeated.ts, Date.parse('2026-12-22T04:00:00Z'), 'keeps the earliest time');
});

test('takes the model from the most complete copy of a response, and the effort from any that knows it', (t) => {
  const store = tempStore(t);
  const stored = () => rowsOf(store).map((r) => [r.model, r.effort, r.output]);
  store.add(record({ model: 'claude-fable-5-2', effort: '', output: 1 }));
  store.add(record({ model: 'claude-opus-4-8', effort: '', output: 264 }));
  assert.deepEqual(stored(), [['claude-opus-4-8', '', 264]]);
  assert.equal(store.add(record({ model: 'claude-fable-5-2', effort: 'max', output: 1 })), true);
  assert.equal(store.add(record({ model: 'claude-fable-5-2', effort: '', output: 1 })), false);
  assert.deepEqual(stored(), [['claude-opus-4-8', 'max', 264]]);
});

test('finds the effort of requests that were recorded before it was kept', async (t) => {
  const files = transcripts(t);
  files.write('s.jsonl', `${line({ effort: 'max' })}\n`);
  const file = path.join(tempDir(t), 'usage.db');
  let store = openStore(file);
  await scan(store, listTranscripts([files.root]));
  store.add(record({ id: 'gone'.padEnd(16, '0') })); // its transcript no longer exists
  store.setMeta('syncFolder', 'cloud');
  store.close();
  const old = new DatabaseSync(file);
  old.exec('ALTER TABLE usage DROP COLUMN effort');
  old.close();

  store = openStore(file);
  cleanUp(t, () => store.close());
  assert.deepEqual(rowsOf(store).map((r) => r.effort), ['', '']);
  assert.equal(store.meta('syncFolder'), undefined, 'so that the next sync sends everything again');
  await scan(store, listTranscripts([files.root]));
  assert.deepEqual(rowsOf(store).map((r) => [r.effort, r.output]).sort(), [['', 2], ['max', 20]]);
});

test('reads only what was added, and waits for unfinished lines', async (t) => {
  const store = tempStore(t);
  const files = transcripts(t);
  const second = `${line({ id: 'msg_2' })}\n`;
  files.write('s.jsonl', `${line()}\n${second.slice(0, 80)}`);
  assert.equal((await scan(store, listTranscripts([files.root]))).changed, 1);
  assert.equal((await scan(store, listTranscripts([files.root]))).read, 0, 'unchanged files are skipped');
  files.append('s.jsonl', second.slice(80));
  assert.equal((await scan(store, listTranscripts([files.root]))).changed, 1);
  assert.equal(rowsOf(store).length, 2);
});

test('starts over when a file was replaced by a longer or shorter one', async (t) => {
  const store = tempStore(t);
  const files = transcripts(t);
  files.write('s.jsonl', `${line({ id: 'msg_1' })}\n`);
  await scan(store, listTranscripts([files.root]));
  files.write('s.jsonl', `${line({ id: 'msg_a' })}\n${line({ id: 'msg_b' })}\n${line({ id: 'msg_c' })}\n`);
  await scan(store, listTranscripts([files.root]));
  assert.equal(rowsOf(store).length, 4);
  files.write('s.jsonl', `${line({ id: 'msg_d' })}\n`);
  await scan(store, listTranscripts([files.root]));
  assert.equal(rowsOf(store).length, 5);
});

test('keeps usage after Claude Code deletes the transcript', async (t) => {
  const store = tempStore(t);
  const files = transcripts(t);
  files.write('s.jsonl', `${line()}\n`);
  await scan(store, listTranscripts([files.root]));
  files.remove('s.jsonl');
  await scan(store, listTranscripts([files.root, path.join(files.root, 'missing')]));
  assert.equal(rowsOf(store).length, 1);
});

test('leaves out what is no ordinary file, because reading it might never end', (t) => {
  const files = transcripts(t);
  files.write('good.jsonl', `${line()}\n`);
  if (!linkOrSkip(t, '/dev/zero', path.join(files.root, 'endless.jsonl'))) return;
  assert.deepEqual(listTranscripts([files.root]).map((file) => path.basename(file.path)), ['good.jsonl']);
});

test('handles lines longer than the read buffer', async (t) => {
  const store = tempStore(t);
  const files = transcripts(t);
  const filler = JSON.stringify({ type: 'user', text: 'é'.repeat(5_000_000) });
  const big = line({ id: 'msg_big', padding: 'x'.repeat(9_000_000) });
  files.write('s.jsonl', `${filler}\n${big}\n${filler}\n${line({ id: 'msg_last' })}\n`);
  assert.deepEqual(await scan(store, listTranscripts([files.root])), { read: 1, changed: 2, failed: [] });
});

test('restores the daily backup when the database is damaged', (t) => {
  const file = path.join(tempDir(t), 'usage.db');
  let store = openStore(file);
  store.add(record());
  assert.equal(store.backup(), true);
  assert.equal(store.backup(), false, 'once a day');
  store.close();
  fs.writeFileSync(file, 'not a database, just some text that is long enough to be read as a header');
  store = openStore(file);
  assert.equal(rowsOf(store).length, 1);
  store.close();
  assert.ok(fs.readdirSync(path.dirname(file)).some((n) => n.includes('damaged')), 'keeps the damaged file');
});

test('continues from the backup when the database is gone, and from nothing when both are damaged', (t) => {
  const file = path.join(tempDir(t), 'usage.db');
  const reopen = () => {
    const store = openStore(file);
    const rows = rowsOf(store).length;
    store.close();
    return rows;
  };
  const store = openStore(file);
  store.add(record());
  store.backup();
  store.close();
  fs.rmSync(file);
  assert.equal(reopen(), 1);

  const garbage = 'not a database, just some text that is long enough to be read as a header';
  for (let i = 0; i < 2; i += 1) {
    for (const name of [file, `${file}.backup`]) fs.writeFileSync(name, garbage);
    assert.equal(reopen(), 0);
  }
  const names = fs.readdirSync(path.dirname(file)).filter((n) => n.includes('damaged'));
  assert.deepEqual(names.sort(), ['usage.db.backup.damaged', 'usage.db.damaged'], 'old copies do not pile up');
});

test('leaves the database alone when it cannot be opened for another reason than damage', (t) => {
  const file = path.join(tempDir(t), 'usage.db');
  fs.mkdirSync(file); // SQLite reports "unable to open", as it does on a full disk
  assert.throws(() => openStore(file));
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['usage.db']);
});

test('treats a time in the future as due, because the clock was wrong', () => {
  assert.deepEqual([isDue(100, 10, 105), isDue(100, 10, 110), isDue(100, 10, 50)], [false, true, true]);
});

test('starts periods at local midnight, including across a clock change', (t) => {
  const zone = process.env.TZ;
  t.after(() => (zone === undefined ? delete process.env.TZ : (process.env.TZ = zone)));
  const iso = (starts) => Object.fromEntries(Object.entries(starts).map(([k, v]) => [k, new Date(v).toISOString()]));

  process.env.TZ = 'Asia/Taipei';
  const tuesday = new Date('2026-12-22T12:30:00Z');
  assert.deepEqual(iso(periodStarts(tuesday, 1)), {
    today: '2026-12-21T16:00:00.000Z', week: '2026-12-20T16:00:00.000Z', month: '2026-11-30T16:00:00.000Z', all: '1970-01-01T00:00:00.000Z',
  });
  assert.equal(iso(periodStarts(tuesday, 0)).week, '2026-12-19T16:00:00.000Z');
  const sunday = new Date('2026-12-20T04:00:00Z');
  assert.equal(iso(periodStarts(sunday, 1)).week, '2026-12-13T16:00:00.000Z');

  process.env.TZ = 'America/New_York';
  const afterChange = new Date('2026-11-02T17:00:00Z');
  assert.equal(iso(periodStarts(afterChange, 0)).week, '2026-11-01T04:00:00.000Z', 'Sunday began in summer time');
  assert.equal(iso(periodStarts(afterChange, 1)).week, '2026-11-02T05:00:00.000Z');
});

test('adds up periods, models and unpriced tokens', (t) => {
  const store = tempStore(t);
  const now = new Date(2026, 11, 22, 12);
  const at = (day, month = 11) => new Date(2026, month, day, 10).getTime();
  store.add(record({ id: 'today'.padEnd(16, '0'), ts: at(22) }));
  store.add(record({ id: 'week'.padEnd(16, '0'), ts: at(21), model: 'claude-fable-5-2' }));
  store.add(record({ id: 'month'.padEnd(16, '0'), ts: at(3), model: 'claude-next-9' }));
  store.add(record({ id: 'older'.padEnd(16, '0'), ts: at(3, 9) }));
  const periods = summarize(store, { now });
  assert.deepEqual(Object.values(periods).map((p) => [p.requests, p.tokens]), [[1, 10], [2, 20], [3, 30], [4, 40]]);
  assert.equal(periods.all.from, at(3, 9));
  assert.equal(periods.month.unpricedTokens, 10);
  assert.deepEqual(periods.week.models.map((m) => m.label), ['Fable 5.2', 'Opus 5.6']);
});

test('adds up requests and tokens per model and effort', (t) => {
  const store = tempStore(t);
  for (const [i, effort] of ['max', 'high', 'max'].entries()) store.add(record({ id: `${i}`.padEnd(16, '0'), effort, input: 100 }));
  store.add(record({ id: 'fable'.padEnd(16, '0'), model: 'claude-fable-5-2', effort: 'max' }));
  const { kinds } = addUp(store.totals(0));
  assert.deepEqual(kinds.sort((a, b) => b.tokens - a.tokens), [
    { model: 'claude-opus-5-6', label: 'Opus 5.6', effort: 'max', requests: 2, tokens: 218 },
    { model: 'claude-opus-5-6', label: 'Opus 5.6', effort: 'high', requests: 1, tokens: 109 },
    { model: 'claude-fable-5-2', label: 'Fable 5.2', effort: 'max', requests: 1, tokens: 10 },
  ]);
});

test('counts usage dated in the future only in the total', (t) => {
  const store = tempStore(t);
  store.add(record({ ts: new Date(2026, 11, 23, 0, 0, 1).getTime() }));
  const periods = summarize(store, { now: new Date(2026, 11, 22, 23, 59) });
  assert.deepEqual(Object.values(periods).map((p) => p.requests), [0, 0, 0, 1]);
});

test('prices long Haiku prompts per request, not per total', (t) => {
  const store = tempStore(t);
  const haiku = { model: 'claude-haiku-5-5', input: 60_000, output: 0, write1h: 0, cacheRead: 0 };
  store.add(record({ ...haiku, id: 'short1'.padEnd(16, '0') }));
  store.add(record({ ...haiku, id: 'short2'.padEnd(16, '0') }));
  store.add(record({ ...haiku, id: 'long'.padEnd(16, '0'), input: 100_001 }));
  const { usd } = addUp(store.totals(0));
  assert.ok(Math.abs(usd - (0.12 * 0.1 + 0.100001 * 0.5)) < 1e-9, String(usd));
});

test('still adds up when the numbers are far too large to be true', (t) => {
  const store = tempStore(t);
  for (const id of ['a', 'b']) store.add(record({ id: id.padEnd(16, '0'), input: Number.MAX_SAFE_INTEGER }));
  assert.ok(addUp(store.totals(0)).tokens > Number.MAX_SAFE_INTEGER);
});

test('measures recorded usage inside a plan limit window', (t) => {
  const store = tempStore(t);
  const resetsAt = Date.parse('2027-01-01T00:00:00Z');
  const day = 24 * 3600_000;
  store.add(record({ id: 'in'.padEnd(16, '0'), ts: resetsAt - 6 * day }));
  store.add(record({ id: 'fable'.padEnd(16, '0'), ts: resetsAt - 3600_000, model: 'claude-fable-5-2' }));
  store.add(record({ id: 'before'.padEnd(16, '0'), ts: resetsAt - 8 * day }));
  const weekly = { group: 'weekly', resetsAt };
  assert.equal(usageInLimit(store, weekly).tokens, 20);
  assert.equal(usageInLimit(store, { ...weekly, model: 'Fable' }).tokens, 10);
  assert.equal(usageInLimit(store, { group: 'session', resetsAt }).tokens, 10);
  assert.equal(usageInLimit(store, { group: 'weekly', resetsAt: null }), null);
  assert.equal(usageInLimit(store, { group: 'something-new', resetsAt }), null);
});
