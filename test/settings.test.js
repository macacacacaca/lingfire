import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { loadSettings, saveSettings } from '../src/main/settings.js';
import { tempDir } from './helpers.js';

const DEFAULTS = { trayText: 'tokens', weekStart: 1, syncFolder: null, effects: true, sound: 'medium', spot: null, game: null };

test('starts with defaults when the file is missing or damaged', (t) => {
  const file = path.join(tempDir(t), 'settings.json');
  assert.deepEqual(loadSettings(file), DEFAULTS);
  fs.writeFileSync(file, '{"trayText":');
  assert.deepEqual(loadSettings(file), DEFAULTS);
});

test('saves valid changes and ignores everything else', (t) => {
  const file = path.join(tempDir(t), 'settings.json');
  const changes = { trayText: 'cost', weekStart: 3, syncFolder: '/somewhere', effects: 'no', surprise: 1 };
  const expected = { ...DEFAULTS, trayText: 'cost', syncFolder: '/somewhere' };
  assert.deepEqual(saveSettings(file, DEFAULTS, changes), expected);
  assert.deepEqual(loadSettings(file), expected);
  assert.equal(saveSettings(file, expected, { syncFolder: null }).syncFolder, null);
});

test('keeps the game, and as much as possible of a damaged one', (t) => {
  const file = path.join(tempDir(t), 'settings.json');
  const game = { realm: 5, taps: 12, seenAt: 1_800_000_000_000, seenPower: 12_345_678_901 };
  const saved = saveSettings(file, DEFAULTS, { game });
  assert.deepEqual(loadSettings(file).game, game);
  for (const damaged of [{ ...game, realm: 10 }, { ...game, realm: -1 }, { ...game, realm: '5' }, 'five']) {
    assert.deepEqual(saveSettings(file, saved, { game: damaged }).game, game);
  }
  assert.deepEqual(saveSettings(file, saved, { game: { realm: 4, taps: '12', seenAt: -1, extra: 1 } }).game, { realm: 4, taps: 0, seenAt: 0, seenPower: 0 });
  fs.writeFileSync(file, JSON.stringify({ trayText: 'cost', game: { realm: 'x' } }));
  assert.deepEqual(loadSettings(file), { ...DEFAULTS, trayText: 'cost' });
});

test('keeps the place of the panel only when it is one', (t) => {
  const file = path.join(tempDir(t), 'settings.json');
  const spot = { x: -1200, y: 40 };
  const saved = saveSettings(file, DEFAULTS, { spot });
  assert.deepEqual(loadSettings(file).spot, spot);
  for (const damaged of [{ x: 1.5, y: 2 }, { x: 1 }, 'left', { x: '1', y: 2 }]) assert.deepEqual(saveSettings(file, saved, { spot: damaged }).spot, spot);
  assert.equal(saveSettings(file, saved, { spot: null }).spot, null);
});

test('knows four loudnesses', (t) => {
  const file = path.join(tempDir(t), 'settings.json');
  for (const sound of ['off', 'low', 'medium', 'high']) assert.equal(saveSettings(file, DEFAULTS, { sound }).sound, sound);
  for (const sound of ['louder', 1, true, null]) assert.equal(saveSettings(file, DEFAULTS, { sound }).sound, 'medium');
});
