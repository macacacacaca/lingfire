import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';
import { ensureDevice } from '../src/core/device.js';
import { parseLine } from '../src/core/parser.js';
import { forgetOthers, listDevices, sync } from '../src/core/sync.js';
import { addUp } from '../src/core/summary.js';
import { line, linkOrSkip, record, rowsOf, tempDir, tempStore } from './helpers.js';

const id = (name) => name.padEnd(16, '0');

function computers(t) {
  const folder = tempDir(t);
  const make = (name) => {
    const store = tempStore(t);
    const device = { ...ensureDevice(store, `hardware of ${name}`), name };
    return { store, device, dir: path.join(folder, 'Lingfire Sync', device.id), sync: (now) => sync(store, folder, device, now) };
  };
  return { folder, mac: make('mac'), windows: make('windows') };
}

test('adds up usage from two computers and counts shared requests once', (t) => {
  const { mac, windows } = computers(t);
  mac.store.add(record({ id: id('mac'), effort: 'max' }));
  mac.store.add(record({ id: id('both'), output: 5 }));
  windows.store.add(record({ id: id('windows') }));
  windows.store.add(record({ id: id('both'), output: 9 }));
  mac.sync();
  windows.sync();
  mac.sync();

  for (const [{ store }, own] of [[mac, 5], [windows, 9]]) {
    assert.deepEqual(rowsOf(store).map((r) => [r.id, r.effort, r.output]), [[id('both'), 'high', own], [id('mac'), 'max', 2], [id('windows'), 'high', 2]]);
  }
  const devices = addUp(mac.store.totals(0)).devices;
  assert.deepEqual(devices.map((d) => [d.device, d.requests]).sort(), [['', 2], [windows.device.id, 1]]);
  assert.deepEqual(listDevices(mac.store).map((d) => d.name), ['windows']);
});

test('never lets the shared folder change what this computer recorded', (t) => {
  const { mac, windows } = computers(t);
  const forged = record({ id: id('own'), ts: 1000, model: 'claude-fable-5-2', effort: 'max', output: 1e9 });
  windows.store.add(forged);
  windows.sync();

  mac.store.add(record({ id: id('own') }));
  mac.sync();
  assert.deepEqual(rowsOf(mac.store), [{ ...record({ id: id('own') }), device: '' }]);

  // The same when the copy came first, for example after this computer's database was lost.
  const { store } = mac;
  store.db.exec('DELETE FROM usage');
  store.add(forged, windows.device.id);
  store.add(record({ id: id('own') }));
  assert.deepEqual(rowsOf(store), [{ ...record({ id: id('own') }), device: '' }]);
});

test('sends and reads only days that changed', (t) => {
  const { mac, windows } = computers(t);
  mac.store.add(record({ id: id('a'), ts: Date.parse('2026-12-20T10:00:00Z') }));
  mac.store.add(record({ id: id('b'), ts: Date.parse('2026-12-21T10:00:00Z') }));
  assert.equal(mac.sync().exportedDays, 2);
  assert.equal(mac.sync().exportedDays, 0);
  windows.sync();
  mac.store.add(record({ id: id('c'), ts: Date.parse('2026-12-21T11:00:00Z') }));
  assert.equal(mac.sync().exportedDays, 1);
  windows.sync();
  assert.equal(rowsOf(windows.store).length, 3);
  assert.equal(windows.sync().exportedDays, 0, 'does not send other computers\' usage as its own');
});

test('writes nothing that identifies conversations or projects', (t) => {
  const { mac } = computers(t);
  mac.store.add(record());
  mac.sync();
  assert.deepEqual(fs.readdirSync(mac.dir).sort(), ['2026-12-22.json.gz', 'device.json']);
  const { rows } = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(mac.dir, '2026-12-22.json.gz'))));
  assert.deepEqual(rows, [['aaaaaaaaaaaaaaaa', 1797912000000, 'claude-opus-5-6', 'high', 0, 0, 1, 2, 0, 3, 4, 0]]);
});

test('ignores conflict copies and bad rows, and retries files that are still downloading', (t) => {
  const { mac, windows } = computers(t);
  windows.store.add(record({ id: id('w') }));
  windows.sync();
  const day = path.join(windows.dir, '2026-12-22.json.gz');
  const good = fs.readFileSync(day);
  fs.writeFileSync(path.join(windows.dir, '2026-12-22 2.json.gz'), 'conflict copy');
  fs.mkdirSync(path.join(windows.dir, '..', 'not a device'));

  fs.writeFileSync(day, good.subarray(0, 20));
  assert.equal(mac.sync().problems.length, 1);
  assert.equal(rowsOf(mac.store).length, 0);

  const bad = [[id('x'), -1, 'm', '', 0, 0, 0, 0, 0, 0, 0, 0], [[id('l')], 1, 'm', '', 0, 0, 0, 0, 0, 0, 0, 0], [id('y'), 1, { a: 1 }, '', 0, 0, 0, 0, 0, 0, 0, 0], [id('z'), 1, 'm', 5, 0, 0, 0, 0, 0, 0, 0, 0], 'text', null];
  const { rows } = JSON.parse(zlib.gunzipSync(good));
  fs.writeFileSync(day, zlib.gzipSync(JSON.stringify({ v: 2, rows: [...bad, ...rows] })));
  assert.deepEqual(mac.sync().problems, []);
  assert.deepEqual(rowsOf(mac.store).map((r) => r.id), [id('w')]);
});

test('writes everything again when its cloud folder was emptied or changed', (t) => {
  const { mac } = computers(t);
  mac.store.add(record());
  mac.sync();
  fs.rmSync(mac.dir, { recursive: true });
  assert.equal(mac.sync().exportedDays, 1);
  assert.equal(sync(mac.store, tempDir(t), mac.device).exportedDays, 1);
  assert.throws(() => sync(mac.store, path.join(tempDir(t), 'unplugged'), mac.device), /folder-missing/);
});

test('sends all days again after another folder was used for a while', (t) => {
  const { mac, windows } = computers(t);
  mac.store.add(record({ id: id('a'), ts: Date.parse('2026-12-20T10:00:00Z') }));
  mac.sync();
  mac.store.add(record({ id: id('b'), ts: Date.parse('2026-12-21T10:00:00Z') }));
  sync(mac.store, tempDir(t), mac.device);
  mac.sync();
  windows.sync();
  assert.deepEqual(rowsOf(windows.store).map((r) => r.id), [id('a'), id('b')]);
});

test('reads the other days and computers when one file is damaged or the own files cannot be written', (t) => {
  const { mac, windows } = computers(t);
  windows.store.add(record({ id: id('a'), ts: Date.parse('2026-12-20T10:00:00Z') }));
  windows.store.add(record({ id: id('b'), ts: Date.parse('2026-12-21T10:00:00Z') }));
  windows.sync();
  fs.writeFileSync(path.join(windows.dir, '2026-12-20.json.gz'), Buffer.alloc(50));
  fs.writeFileSync(mac.dir, 'a file where the own folder should be');
  const { problems } = mac.sync();
  assert.deepEqual(problems.map((p) => p.device), [mac.device.id, windows.device.id]);
  assert.deepEqual(rowsOf(mac.store).map((r) => r.id), [id('b')]);
});

test('ignores impossible numbers from the shared folder', (t) => {
  const { mac, windows } = computers(t);
  windows.store.add(record({ id: id('w') }));
  windows.sync();
  const about = path.join(windows.dir, 'device.json');
  fs.writeFileSync(about, fs.readFileSync(about, 'utf8').replace(/"updatedAt":\d+/, '"updatedAt":1e300'));
  const rows = [
    [id('x'), 1, 'm', '', 0, 0, Number.MAX_SAFE_INTEGER, 0, 0, 0, 0, 0],
    [id('y'), 1, 'm', '', 2, 0, 1, 1, 0, 0, 0, 0], // fast is 0 or 1
  ];
  fs.writeFileSync(path.join(windows.dir, '2026-12-22.json.gz'), zlib.gzipSync(JSON.stringify({ v: 2, rows })));
  assert.deepEqual(mac.sync().problems, []);
  assert.deepEqual([rowsOf(mac.store), listDevices(mac.store)[0].updatedAt], [[], 0]);
});

test('refuses a file with more models or more data than a day can have', (t) => {
  const { mac, windows } = computers(t);
  windows.store.add(record({ id: id('w') }));
  windows.sync();
  const day = path.join(windows.dir, '2026-12-22.json.gz');
  const dayOf = (kind) => {
    const rows = Array.from({ length: 101 }, (_, i) => [String(i).padStart(16, '0'), 1, ...kind(i), 0, 0, 1, 1, 0, 0, 0, 0]);
    return zlib.gzipSync(JSON.stringify({ v: 2, rows }));
  };
  const manyModels = dayOf((i) => [`model ${i}`, '']);
  const manyEfforts = dayOf((i) => ['model', `effort ${i}`]);
  const manyBytes = zlib.gzipSync(Buffer.alloc(33 * 1024 * 1024, ' '));
  const manyPackedBytes = Buffer.alloc(9 * 1024 * 1024);
  for (const content of [manyModels, manyEfforts, manyBytes, manyPackedBytes]) {
    fs.writeFileSync(day, content);
    assert.equal(mac.sync().problems.length, 1);
    assert.equal(rowsOf(mac.store).length, 0);
  }
});

test('does not follow links in the shared folder', (t) => {
  const { mac, windows } = computers(t);
  const personal = path.join(tempDir(t), 'personal file');
  fs.writeFileSync(personal, 'personal');
  mac.store.add(record());
  mac.sync();
  if (!linkOrSkip(t, personal, path.join(mac.dir, '.device.json.tmp'))) return;
  assert.deepEqual(mac.sync().problems, []);
  assert.equal(fs.readFileSync(personal, 'utf8'), 'personal');

  windows.store.add(record({ id: id('w') }));
  windows.sync();
  const about = path.join(windows.dir, 'device.json');
  fs.renameSync(about, `${about}.moved`);
  fs.symlinkSync(`${about}.moved`, about);
  assert.deepEqual(mac.sync().problems.map((p) => p.device), [windows.device.id]);

  // A link in place of the own folder, or of the whole sync folder.
  const outside = tempDir(t);
  fs.rmSync(mac.dir, { recursive: true });
  fs.symlinkSync(outside, mac.dir, 'dir');
  assert.ok(mac.sync().problems.some((p) => p.device === mac.device.id));
  const root = path.dirname(mac.dir);
  fs.renameSync(root, `${root}.moved`);
  fs.symlinkSync(outside, root, 'dir');
  assert.throws(() => mac.sync(), /is a link/);
  assert.deepEqual(fs.readdirSync(outside), []);
});

test('says so when another computer runs a different version, and still reads the others', (t) => {
  const { folder, mac, windows } = computers(t);
  const third = tempStore(t);
  third.add(record({ id: id('third') }));
  sync(third, folder, { ...ensureDevice(third, 'hardware of the third'), name: 'third' });
  windows.store.add(record({ id: id('windows') }));
  windows.sync();
  const about = path.join(windows.dir, 'device.json');
  for (const version of [1, 3]) {
    fs.writeFileSync(about, JSON.stringify({ ...JSON.parse(fs.readFileSync(about, 'utf8')), v: version }));
    assert.deepEqual(mac.sync().problems, [{ device: windows.device.id, message: 'other-version' }]);
    assert.deepEqual(rowsOf(mac.store).map((r) => r.id), [id('third')]);
  }
});

test('sends requests with very long model and effort names as well', (t) => {
  const { mac, windows } = computers(t);
  parseLine(Buffer.from(line({ model: 'm'.repeat(500), effort: 'e'.repeat(500) }))).forEach((request) => mac.store.add(request));
  mac.sync();
  windows.sync();
  assert.deepEqual(rowsOf(windows.store).map((r) => [r.model.length, r.effort.length]), [[100, 20]]);
});

test('accepts the sync folder itself as the chosen folder', (t) => {
  const { folder, mac, windows } = computers(t);
  mac.store.add(record());
  mac.sync();
  sync(windows.store, path.join(folder, 'Lingfire Sync'), windows.device);
  assert.equal(rowsOf(windows.store).length, 1);
});

test('gives a database copied to another computer its own ID', (t) => {
  const store = tempStore(t);
  const first = ensureDevice(store, 'old computer').id;
  assert.equal(ensureDevice(store, 'old computer').id, first);
  assert.notEqual(ensureDevice(store, 'new computer').id, first);
  assert.match(ensureDevice(store).id, /^[0-9a-f-]{36}$/);
});

test('counts only this computer again after sync is turned off or moved', (t) => {
  const { folder, mac, windows } = computers(t);
  mac.store.add(record({ id: id('mac') }));
  windows.store.add(record({ id: id('windows') }));
  windows.sync();
  mac.sync();
  assert.equal(rowsOf(mac.store).length, 2);

  forgetOthers(mac.store);
  assert.deepEqual([rowsOf(mac.store).map((r) => r.id), listDevices(mac.store)], [[id('mac')], []]);

  mac.sync();
  assert.equal(rowsOf(mac.store).length, 2, 'choosing the folder again reads the other computer back');

  const other = tempDir(t);
  sync(mac.store, other, mac.device);
  assert.deepEqual(rowsOf(mac.store).map((r) => r.id), [id('mac')]);
  assert.equal(fs.existsSync(path.join(folder, 'Lingfire Sync', windows.device.id, 'device.json')), true);
});
