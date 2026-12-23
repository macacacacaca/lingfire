import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { loopReader } from '../src/main/loops.js';
import { FILES, noteOf } from '../src/ui/sound.js';

const LIMIT_KB = 600;
const ui = path.join(import.meta.dirname, '../src/ui');
const folder = path.join(ui, 'sounds');

test('every sound has its file, and every file is a sound that is used', () => {
  assert.deepEqual(fs.readdirSync(folder).sort(), FILES.map((name) => `${name}.ogg`).sort());
  const code = ['app.js', 'game/game.js', 'game/stage.js', 'tiers.js'].map((file) => fs.readFileSync(path.join(ui, file), 'utf8')).join('\n');
  for (const name of FILES.map((file) => file.replace(/-\d$/, ''))) assert.ok(name === 'stone' ? code.includes('sound.stone(') : code.includes(`'${name}'`), `${name} is never played`);
});

test('all sounds together stay small', () => {
  const all = FILES.reduce((sum, name) => sum + fs.statSync(path.join(folder, `${name}.ogg`)).size, 0);
  assert.ok(all < LIMIT_KB * 1024, `${Math.round(all / 1024)} KB of sounds`);
});

test('the page gets a sound by its name and nothing else', async () => {
  const read = loopReader(ui);
  assert.deepEqual(await read('sounds/kill'), fs.readFileSync(path.join(folder, 'kill.ogg')));
  for (const name of ['kill', 'sounds/kill.ogg', 'sounds/../app', 'sounds/']) assert.equal(await read(name), null);
});

test('the melody of the stones has five notes, and its first note is the same in every realm', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((step) => noteOf(step)), [0, 2, 4, 7, 9, 12]);
  assert.deepEqual([-2, -1, 0, 1].map((step) => noteOf(step)), [-5, -3, 0, 2]);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((step) => noteOf(step, 4)), [0, 3, 5, 7, 10, 12]);
  for (let mode = 0; mode < 5; mode += 1) {
    const notes = Array.from({ length: 12 }, (_, i) => noteOf(i - 3, mode));
    assert.equal(noteOf(0, mode), 0);
    assert.ok(notes.every((note, i) => i === 0 || (note > notes[i - 1] && note <= notes[i - 1] + 3)), `mode ${mode} climbs in small steps`);
  }
});
