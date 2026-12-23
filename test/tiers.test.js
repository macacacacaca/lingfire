import assert from 'node:assert/strict';
import test from 'node:test';
import { effectBetween, LEVELS, mainLimit, status, TIERS } from '../src/ui/tiers.js';

const limit = (percent, more = {}) => ({ group: 'weekly', percent, resetsAt: Date.now() + 1000, model: null, surface: null, ...more });
const state = (limits, tokens = 0) => ({ quota: { limits }, periods: { today: { tokens } } });

test('steps up at 25, 50, 75, 90 and 100 % of the plan', () => {
  const tiers = [0, 24.9, 25, 50, 75, 89.9, 90, 99.9, 100].map((percent) => status(state([limit(percent)])).tier);
  assert.deepEqual(tiers, [0, 0, 1, 2, 3, 3, 4, 4, 5]);
  assert.equal(TIERS.length, 6);
});

test('steps up with the tokens used today', () => {
  const levels = [0, 1, 1e7, 5e7, 2e8, 5e8, 1e9, 3e9, 1e12].map((tokens) => status(state(null, tokens)).level);
  assert.deepEqual(levels, [0, 1, 2, 3, 4, 5, 6, 7, 7]);
  assert.equal(LEVELS.length, 8);
  assert.deepEqual([status(state(null, 6e7)).nextLevelAt, status(state(null, 4e9)).nextLevelAt], [2e8, null]);
});

test('follows the fullest limit that covers all models and has not been reset', () => {
  const session = limit(60, { group: 'session' });
  const fable = limit(95, { model: 'Fable' });
  const ended = limit(100, { resetsAt: Date.now() - 1 });
  assert.equal(mainLimit([limit(40), session, fable, ended]), session);
  assert.equal(mainLimit([fable]), fable);
  assert.equal(status(state([ended])).tier, null);
  assert.equal(status(null).tier, null);
});

test('picks one effect for a change, the most important one first', () => {
  const effect = ([tier, level], [nextTier, nextLevel]) => effectBetween({ tier, level }, { tier: nextTier, level: nextLevel });
  assert.equal(effect([4, 3], [0, 4]), 'refill');
  assert.equal(effect([4, 3], [5, 4]), 'empty');
  assert.equal(effect([1, 3], [2, 4]), 'level');
  assert.equal(effect([1, 3], [2, 3]), 'tier');
  assert.equal(effect([1, 3], [1, 3]), null);
  assert.equal(effect([null, 3], [5, 3]), null, 'nothing is known about before');
  assert.equal(effect([1, 7], [1, 0]), null, 'a new day starts quietly');
  assert.equal(effect([1, 0], [1, 1]), null, 'the first tokens of a day are not a celebration');
});
