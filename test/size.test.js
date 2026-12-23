// What people download stays small, and the moving pictures are what the page expects.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { loopReader } from '../src/main/loops.js';
import { ART } from '../src/ui/game/art-list.js';

const LIMIT_MB = 12;
const src = path.join(import.meta.dirname, '../src');
const ui = path.join(src, 'ui');
const pictures = fs.readdirSync(src, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && /\.(avif|webp|png|jpe?g|gif|svg|ico)$/i.test(entry.name))
  .map((entry) => path.join(entry.parentPath, entry.name));

// Finds a part of an AVIF file by the names of the boxes around it. Some boxes have other data before the boxes inside.
const BEFORE = { stsd: 8, av01: 78 };
function boxes(data) {
  const found = [];
  for (let at = 0; at < data.length;) {
    const size = data.readUInt32BE(at);
    assert.ok(size >= 8 && at + size <= data.length, 'a box reaches past the end of the file');
    found.push([data.toString('latin1', at + 4, at + 8), data.subarray(at + 8, at + size)]);
    at += size;
  }
  return found;
}
const inside = (data, ...names) => names.reduce((all, name) => all.flatMap((part) => boxes(part).filter(([kind]) => kind === name).map(([, body]) => body.subarray(BEFORE[name] ?? 0))), [data]);

function loop(file) {
  const data = fs.readFileSync(file);
  const top = boxes(data);
  assert.equal(top[0][1].toString('latin1', 0, 4), 'avis', 'it does not move');
  const media = data.indexOf('mdat');
  return inside(data, 'moov', 'trak').map((track) => {
    const table = inside(track, 'mdia', 'minf', 'stbl')[0];
    const [sizes] = inside(table, 'stsz');
    const [start] = inside(table, 'stco');
    const entry = boxes(table).find(([name]) => name === 'stsd')[1].subarray(16); // after its own head and that of av01
    const count = sizes.readUInt32BE(8);
    const bytes = Array.from({ length: count }, (_, i) => sizes.readUInt32BE(12 + i * 4)).reduce((a, b) => a + b);
    const from = start.readUInt32BE(8);
    return { count, from, to: from + bytes, media: media + 4, end: data.length, width: entry.readUInt16BE(24), height: entry.readUInt16BE(26), parts: inside(table, 'stsd', 'av01').flatMap((part) => boxes(part).map(([name]) => name)) };
  });
}

test('all pictures together stay small', () => {
  const sizes = pictures.map((file) => [fs.statSync(file).size, path.relative(src, file)]).sort(([a], [b]) => b - a);
  const all = sizes.reduce((sum, [size]) => sum + size, 0);
  const biggest = sizes.slice(0, 8).map(([size, name]) => `${name} ${Math.round(size / 1024)} KB`).join(', ');
  assert.ok(all < LIMIT_MB * 2 ** 20, `${(all / 2 ** 20).toFixed(1)} MB of pictures, the limit is ${LIMIT_MB}. The biggest: ${biggest}`);
});

test('every moving picture has a track with colors and one with transparency', () => {
  const files = pictures.filter((file) => file.endsWith('.avif'));
  assert.ok(files.length > 0);
  for (const file of files) {
    const name = path.relative(ui, file);
    const [color, alpha, ...more] = loop(file);
    assert.equal(more.length, 0, name);
    assert.ok(color.count > 1 && color.count === alpha.count, name);
    assert.deepEqual([color.width, color.height], [alpha.width, alpha.height], name);
    assert.deepEqual([color.from, color.to, alpha.to], [color.media, alpha.from, alpha.end], `${name} is cut off`);
    assert.ok(color.parts.includes('av1C') && alpha.parts.includes('auxi'), name);
  }
});

test('the list of the game fits to its files', () => {
  for (const [name, { size }] of Object.entries(ART)) {
    const file = path.join(ui, 'game/art', `${name}.${size ? 'avif' : 'webp'}`);
    assert.ok(fs.existsSync(file), `${name} is missing`);
    if (!size) continue;
    const [{ width, height }] = loop(file);
    assert.ok(Math.abs(width / size[0] - height / size[1]) < 0.02, `${name} has another shape`);
  }
});

test('the page gets loops by their names and nothing else', async () => {
  const read = loopReader(ui);
  assert.deepEqual(await read('turn-0'), fs.readFileSync(path.join(ui, 'game/stones/turn-0.avif')));
  for (const name of ['unknown', '', '../loops.js', 'game/stones/turn-0', 'turn-0.avif', '/etc/hosts', undefined, null, {}, ['turn-0'], '__proto__']) assert.equal(await read(name), null);
  assert.equal(await loopReader('/there is no such folder')('turn-0'), null);
});
