import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { shortCount } from '../src/ui/format.js';
import {
  finale,
  fullUpdate,
  gather,
  GRADES,
  liveUpdate,
  MONSTER_LIFE,
  powerOf,
  progress,
  REALMS,
  soFar,
  speedStep,
  startFight,
  stepFight,
  stoneOf,
  TAP_DAMAGE,
  tapFight,
  totalPower,
} from '../src/ui/game/rules.js';

const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const MODELS = ['haiku', 'sonnet', 'opus', 'fable'];
const gradesOf = (model) => EFFORTS.map((effort) => GRADES[stoneOf({ model, effort }).grade].name);

test('better models and higher effort give more precious stones', () => {
  assert.deepEqual(gradesOf('claude-fable-5-2'), ['上品', '上品', '極品', '極品', '極品']);
  assert.deepEqual(gradesOf('claude-opus-5-6'), ['中品', '中品', '上品', '上品', '上品']);
  assert.deepEqual(gradesOf('claude-sonnet-5-6'), ['下品', '下品', '中品', '中品', '中品']);
  assert.deepEqual(gradesOf('claude-haiku-5-5'), ['下品', '下品', '下品', '下品', '下品']);
  for (const model of MODELS) {
    const worths = EFFORTS.map((effort) => stoneOf({ model, effort }).worth);
    assert.deepEqual(worths, worths.toSorted((a, b) => a - b));
    assert.equal(worths.at(-1), worths[0] * 2);
  }
});

test('the table of grades and the README tell the real numbers', () => {
  const readme = fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  const stones = MODELS.flatMap((model) => EFFORTS.map((effort) => stoneOf({ model, effort })));
  GRADES.forEach(({ name, model, worth }, grade) => {
    const worths = stones.filter((stone) => stone.grade === grade).map((stone) => stone.worth);
    assert.equal(worth, `${Math.min(...worths)}–${Math.max(...worths)} 倍`);
    assert.ok(readme.includes(`| ${name} | ${model} | ${worth.replace(' 倍', '')} |`), name);
  });
  for (const { name, at } of REALMS) assert.ok(readme.includes(`| ${name} | ${shortCount(at)} |`), name);
  assert.ok(readme.includes(`每滿 ${shortCount(MONSTER_LIFE)}靈力斬一隻妖`) && readme.includes(`一下算 ${shortCount(TAP_DAMAGE)}。`));
});

test('knows what to do with a model or an effort it has never heard of', () => {
  assert.deepEqual(stoneOf({ model: 'claude-opus-4', effort: '' }), stoneOf({ model: 'claude-opus-5-6', effort: 'high' }));
  assert.equal(stoneOf({ model: 'something-new', effort: 'max' }).worth, 4);
  assert.equal(stoneOf({ model: 'claude-mythos-5-2', effort: 'max' }).worth, 16);
});

test('adds up the power of all requests', () => {
  const kinds = [{ model: 'claude-fable-5-2', effort: 'max', tokens: 100 }, { model: 'claude-haiku-5-5', effort: 'medium', tokens: 10 }];
  assert.deepEqual(kinds.map(powerOf), [1600, 13]);
  assert.equal(totalPower(kinds), 1613);
  assert.equal(totalPower([]), 0);
});

// The numbers of the tracker, for a day on which `tokens` were used in `requests` requests.
const kinds = (tokens, requests = 1, effort = 'high') => [{ model: 'claude-opus-5-6', effort, requests, tokens }];
const full = (updatedAt, from, all, today) => ({ updatedAt, periods: { all: { kinds: all }, today: { from, kinds: today } } });
const summed = (known) => [totalPower(soFar(known)) / 6, soFar(known).reduce((sum, { requests }) => sum + requests, 0)];

test('adds what is used every second to the last full update', () => {
  let known = fullUpdate(null, full(1, 'monday', kinds(1000, 10), kinds(100, 2)));
  assert.deepEqual(summed(known), [1000, 10]);
  known = liveUpdate(known, { from: 'monday', kinds: kinds(150, 3) });
  assert.deepEqual(summed(known), [1050, 11]);
  assert.equal(fullUpdate(known, full(1, 'monday', kinds(1000, 10), kinds(100, 2))), known, 'the same update again takes nothing back');
  known = fullUpdate(known, full(2, 'monday', kinds(900, 9), kinds(100, 2)));
  assert.deepEqual(summed(known), [900, 9], 'another computer is no longer counted');
});

test('starts to count a new day at midnight, and only then', () => {
  let known = fullUpdate(null, full(1, 'monday', kinds(1000, 10), kinds(100, 2)));
  known = liveUpdate(known, { from: 'monday', kinds: kinds(80, 2) });
  assert.deepEqual(summed(known), [980, 10], 'less than before, but no new day');
  known = liveUpdate(known, { from: 'monday', kinds: kinds(130, 3) });
  known = liveUpdate(known, { from: 'tuesday', kinds: [] });
  assert.deepEqual(summed(known), [1030, 11]);
  assert.deepEqual(summed(liveUpdate({ ...known, day: 'monday' }, { from: 'tuesday', kinds: kinds(200) })), [1030, 11], 'usage dated ahead was already counted');
  known = liveUpdate(known, { from: 'tuesday', kinds: kinds(500, 1) });
  assert.deepEqual(summed(known), [1530, 12]);
  known = liveUpdate(known, { from: 'tuesday', kinds: [...kinds(500, 1), ...kinds(5, 1, 'max')] });
  assert.deepEqual(soFar(known).map(({ effort, requests, tokens }) => [effort, requests, tokens]), [['high', 12, 1530], ['max', 1, 5]]);
});

test('turns power into cultivation, stages, kills and attack', () => {
  const start = { realm: 0, taps: 0 };
  const full = REALMS[1].at;
  const after = (part) => progress(full * part, start);
  assert.deepEqual([0, 0.4, 0.7, 1, 500].map((part) => [after(part).stage, after(part).gates]), [['一層', 1], ['四層', 2], ['七層', 3], ['圓滿', 4], ['圓滿', 4]]);
  assert.deepEqual([0, 0.4, 0.7].map((part) => progress(full + (REALMS[2].at - full) * part, { realm: 1, taps: 0 }).stage), ['初期', '中期', '後期']);
  assert.deepEqual([full - 1, full].map((power) => progress(power, start).canFight), [false, true]);
  assert.deepEqual([progress(2.5 * MONSTER_LIFE, start).attack, progress(2.5 * MONSTER_LIFE, start).life], [2, 0.5]);
  assert.equal(progress(0, { realm: 0, taps: 40 }).attack, 1, 'tapping kills monsters as well, slowly');
  assert.equal(progress(REALMS[6].at - 2e9, { realm: 5, taps: 0 }).missing, 2e9);
  const last = progress(1e13, { realm: REALMS.length - 1, taps: 0 });
  assert.deepEqual([last.canFight, last.share], [false, 1]);
});

test('knows how fast the energy flows', () => {
  assert.deepEqual([0, 1e5, 3e6, 1e7, 3e7, 1e8].map(speedStep), [0, 1, 2, 3, 4, 5]);
});

// Plays a fight the way a person would and returns how it ended and how long it took.
function play(realm, { tapsPerSecond = 0, blocks = () => false, aims = () => false, power = 1 }) {
  const fight = startFight(realm, (REALMS[realm + 1].at / MONSTER_LIFE) * power);
  let sinceTap = 0;
  let places = 0;
  for (const step = 1 / 60; !fight.result && fight.time < 120; ) {
    stepFight(fight, step, () => (places++ % 4) / 4);
    sinceTap += step;
    if (fight.warning && fight.time > fight.warning.from + 0.55 && blocks()) tapFight(fight, 'warning');
    if (sinceTap > 1 / tapsPerSecond) {
      tapFight(fight, aims() ? 'weak' : 'boss');
      sinceTap = 0;
    }
    finale(fight);
  }
  return fight;
}

test('a boss cannot be beaten by waiting, but by a few taps', () => {
  for (let realm = 0; realm < REALMS.length - 1; realm += 1) {
    assert.equal(play(realm, {}).result, 'lost', `boss ${realm} must need a player`);
    const calm = play(realm, { tapsPerSecond: 1.5, blocks: () => true });
    assert.equal(calm.result, 'won', `boss ${realm}: slow taps and good blocks`);
    assert.ok(calm.time > 12 && calm.time < 40, `boss ${realm} takes ${calm.time.toFixed(0)} s`);
    const eager = play(realm, { tapsPerSecond: 5, aims: () => true });
    assert.equal(eager.result, 'won', `boss ${realm}: fast taps on the weak spot`);
    assert.ok(eager.time > 6, `boss ${realm} falls in ${eager.time.toFixed(1)} s`);
  }
});

test('more attack than needed makes a boss easier, up to double', () => {
  const player = { tapsPerSecond: 1.5, blocks: () => true };
  assert.ok(play(4, { ...player, power: 1.5 }).time < play(4, player).time);
  assert.equal(startFight(4, 1e9).power, 2);
});

test('stones that arrive in a fight charge the special attack, precious ones faster', () => {
  const needed = GRADES.map((_, grade) => {
    const fight = startFight(0, 10);
    let stones = 0;
    for (; fight.focus < 1; stones += 1) gather(fight, grade);
    return stones;
  });
  assert.deepEqual(needed, needed.toSorted((a, b) => b - a));
  assert.ok(needed[3] >= 10, 'even the best stones do not win the fight alone');
});

test('ignores taps that come too fast, and a special attack that is not ready', () => {
  const fight = startFight(0, 10);
  assert.ok(tapFight(fight, 'boss'));
  assert.equal(tapFight(fight, 'boss'), null);
  assert.equal(finale(fight), null);
});
