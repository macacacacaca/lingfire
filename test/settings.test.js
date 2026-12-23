import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { loadSettings, saveSettings } from '../src/main/settings.js';
import { tempDir } from './helpers.js';

const DEFAULTS = { trayText: 'tokens', weekStart: 1, syncFolder: null, effects: true, game: null };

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
