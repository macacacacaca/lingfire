import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { Tracker } from '../src/core/tracker.js';
import { cleanUp, line, tempDir } from './helpers.js';

const MINUTE = 60_000;
const SETTINGS = { weekStart: 1, syncFolder: null };
const WEEKLY = { kind: 'weekly_all', group: 'weekly', percent: 40, resetsAt: Date.now() + 3600_000, model: null };
const answer = { ok: true, limits: [WEEKLY], credits: null };

function setUp(t, { quota = async () => answer, settings = SETTINGS } = {}) {
  const dir = tempDir(t);
  const root = path.join(dir, 'projects');
  fs.mkdirSync(root);
  const write = (name, ...lines) => fs.appendFileSync(path.join(root, name), `${lines.join('\n')}\n`);
  const tracker = new Tracker(path.join(dir, 'data'), settings, { roots: () => [root], quota });
  const states = [];
  const problems = [];
  tracker.on('state', (state) => states.push(state));
  tracker.on('problem', (problem) => problems.push(problem));
  cleanUp(t, () => tracker.stop());
  return { dir, root, write, tracker, states, problems, last: () => states.at(-1) };
}

const settled = () => new Promise((done) => setTimeout(done, 20));
const tokensOf = (list) => list.reduce((sum, { tokens }) => sum + tokens, 0);
const now = () => new Date().toISOString();

test('reports token totals and plan limits, with the usage inside each limit', async (t) => {
  const { write, tracker, last } = setUp(t);
  write('a.jsonl', line({ id: 'msg_1', at: now() }), line({ id: 'msg_2', at: '2025-01-01T00:00:00Z' }));
  await tracker.start();
  await settled();
  const { periods, quota, progress } = last();
  assert.equal(progress, 1);
  assert.deepEqual([periods.today.requests, periods.all.requests], [1, 2]);
  assert.deepEqual([quota.limits[0].percent, quota.limits[0].used.tokens, quota.asking], [40, periods.today.tokens, false]);
});

test('shows progress instead of partial totals during the first scan', async (t) => {
  const { write, tracker, states } = setUp(t);
  for (const name of ['a', 'b', 'c']) write(`${name}.jsonl`, line({ id: name, at: now() }));
  await tracker.start();
  const early = states.filter((s) => s.progress < 1);
  assert.ok(early.length >= 2);
  assert.ok(early.every((s) => s.periods === null));
});

test('keeps updating the totals while the plan limits take long to answer', async (t) => {
  let reply;
  const { write, tracker, last } = setUp(t, { quota: () => new Promise((done) => (reply = done)) });
  write('a.jsonl', line({ id: 'msg_1', at: now() }));
  await tracker.start();
  write('a.jsonl', line({ id: 'msg_2', at: now() }));
  await tracker.refresh();
  assert.deepEqual([last().periods.today.requests, last().quota.limits, last().quota.asking], [2, null, true]);
  reply(answer);
  await settled();
  assert.deepEqual([last().quota.limits[0].percent, last().quota.asking], [40, false]);
});

test('keeps the last plan limits when a later query fails, also after a restart', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const dir = tempDir(t);
  for (const reply of [answer, { ok: false, reason: 'busy' }]) {
    const tracker = new Tracker(dir, SETTINGS, { roots: () => [], quota: async () => reply });
    let state;
    tracker.on('state', (s) => (state = s));
    await tracker.start();
    await settled();
    await tracker.stop();
    assert.deepEqual([state.quota.limits[0].percent, state.quota.problem], [40, reply.reason ?? null]);
    t.mock.timers.tick(30 * MINUTE);
  }
});

// Lets the app run for a while in simulated time, with a restart every 20 minutes, and returns the
// minutes at which it asked for the plan limits.
async function minutesOfQueries(t, { reply, minutes, eachMinute = () => {} }) {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: Date.now() });
  const start = Date.now();
  const asked = [];
  const quota = async () => {
    asked.push(Math.round((Date.now() - start) / MINUTE));
    return reply;
  };
  const dir = tempDir(t);
  const root = tempDir(t);
  const work = () => fs.appendFileSync(path.join(root, 'a.jsonl'), `${line({ id: `msg_${Date.now()}`, at: now() })}\n`);
  let tracker;
  const restart = async () => {
    await tracker?.stop();
    tracker = new Tracker(dir, SETTINGS, { roots: () => [root], quota });
    await tracker.start();
  };
  await restart();
  cleanUp(t, () => tracker.stop());
  for (let minute = 1; minute <= minutes; minute += 1) {
    t.mock.timers.tick(MINUTE);
    await eachMinute(tracker, work);
    if (minute % 20 === 0) await restart();
    await new Promise(setImmediate);
    await new Promise(setImmediate);
  }
  return asked;
}

test('rarely asks for the plan limits: every 30 minutes, 15 while tokens are used, 10 when a person keeps refreshing', async (t) => {
  assert.deepEqual(await minutesOfQueries(t, { reply: answer, minutes: 61 }), [0, 30, 60]);
  t.mock.timers.reset();
  const whileWorking = await minutesOfQueries(t, { reply: answer, minutes: 47, eachMinute: (_tracker, work) => work() });
  assert.ok(whileWorking.length === 4 && whileWorking.every((minute, i) => Math.abs(minute - i * 15) <= i), String(whileWorking));
  t.mock.timers.reset();
  assert.deepEqual(await minutesOfQueries(t, { reply: answer, minutes: 31, eachMinute: (tracker) => tracker.refresh() }), [0, 10, 20, 30]);
});

test('waits longer after every refusal, also when a person refreshes or restarts the app', async (t) => {
  const eachMinute = (tracker) => tracker.refresh();
  const reply = { ok: false, reason: 'busy' };
  assert.deepEqual(await minutesOfQueries(t, { reply, minutes: 470, eachMinute }), [0, 15, 45, 105, 225, 465]);
});

test('asks again soon after Claude Code was installed or signed in', async (t) => {
  const eachMinute = (tracker) => tracker.refresh();
  assert.deepEqual(await minutesOfQueries(t, { reply: { ok: false, reason: 'signed-out' }, minutes: 3, eachMinute }), [0, 1, 2, 3]);
});

test('reports new usage every second while someone watches, without asking for plan limits', async (t) => {
  let queries = 0;
  const { write, tracker } = setUp(t, { quota: async () => ((queries += 1), answer) });
  const live = [];
  tracker.on('live', (value) => live.push(value));
  write('a.jsonl', line({ id: 'msg_1', at: now() }));
  await tracker.start();
  assert.equal(live.length, 0, 'nobody is watching');

  tracker.watch(true);
  await settled();
  assert.deepEqual([live.length, live[0].requests.length, tokensOf(live[0].today.kinds)], [1, 1, live[0].requests[0].tokens]);
  assert.equal(live[0].today.from, new Date().setHours(0, 0, 0, 0));
  write('a.jsonl', line({ id: 'msg_2', at: now(), effort: 'max' }));
  await new Promise((done) => setTimeout(done, 1300));
  assert.deepEqual([live.length, live.at(-1).requests.length], [2, 2]);
  assert.deepEqual(live.at(-1).today.kinds.map(({ model, effort, requests }) => [model, effort, requests]).sort(), [['claude-opus-5-6', '', 1], ['claude-opus-5-6', 'max', 1]]);
  assert.ok(live.at(-1).requests.some(({ model, label, effort }) => model === 'claude-opus-5-6' && label === 'Opus 5.6' && effort === 'max'));
  assert.equal(tokensOf(live.at(-1).today.kinds), 2 * tokensOf(live[0].today.kinds));

  tracker.watch(false);
  write('a.jsonl', line({ id: 'msg_3', at: now() }));
  await new Promise((done) => setTimeout(done, 1300));
  assert.deepEqual([live.length, queries], [2, 1]);
});

test('a refresh during an update starts another one afterwards', async (t) => {
  const { write, tracker, last } = setUp(t);
  write('a.jsonl', line({ id: 'msg_1', at: now() }));
  const first = tracker.start();
  write('b.jsonl', line({ id: 'msg_2', at: now() })); // too late for the first scan
  await Promise.all([first, tracker.refresh()]);
  assert.equal(last().periods.today.requests, 2);
});

test('reports a failed update and recovers with the next one', async (t) => {
  let broken = true;
  const dir = tempDir(t);
  const roots = () => {
    if (broken) throw new Error('disk problem');
    return [];
  };
  const tracker = new Tracker(dir, SETTINGS, { roots, quota: async () => answer });
  cleanUp(t, () => tracker.stop());
  const problems = [];
  let periods;
  tracker.on('problem', (problem) => problems.push(problem));
  tracker.on('state', (state) => (periods = state.periods));
  await tracker.start();
  assert.deepEqual(problems, ['disk problem']);
  broken = false;
  await tracker.refresh();
  assert.equal(periods.today.requests, 0);
});

test('syncs as soon as a folder is chosen and reports a folder that is gone', async (t) => {
  const { dir, write, tracker, last } = setUp(t);
  write('a.jsonl', line({ id: 'msg_1', at: now() }));
  await tracker.start();
  assert.equal(last().sync.folder, null);
  await tracker.configure({ ...SETTINGS, syncFolder: dir });
  assert.equal(last().sync.problem, null);
  assert.ok(last().sync.syncedAt);
  assert.equal(fs.readdirSync(path.join(dir, 'Lingfire Sync')).length, 1);
  await tracker.configure({ ...SETTINGS, syncFolder: path.join(dir, 'gone') });
  assert.deepEqual([last().sync.problem, last().sync.syncedAt], ['folder-missing', null]);
});

test('adds up again only when something changed', async (t) => {
  const { write, tracker, last } = setUp(t);
  write('a.jsonl', line({ id: 'msg_1', at: now() }));
  await tracker.start();
  await settled();
  const { periods } = last();
  await tracker.refresh();
  assert.equal(last().periods, periods);
  write('a.jsonl', line({ id: 'msg_2', at: now() }));
  await tracker.refresh();
  assert.equal(last().periods.today.requests, 2);
});
