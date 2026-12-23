import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { readHints } from '../src/core/hints.js';
import { parseLine } from '../src/core/parser.js';
import { costOf, modelLabel, normalizeModel } from '../src/core/pricing.js';
import { line, record, tempDir } from './helpers.js';

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);
const none = { input: 0, output: 0, write5m: 0, write1h: 0, cacheRead: 0 };
const parse = (text) => parseLine(Buffer.from(text));

test('matches the worked examples on the official pricing page', () => {
  near(costOf(record({ ...none, input: 50_000, output: 15_000 })), 0.5);
  near(costOf(record({ ...none, input: 10_000, cacheRead: 40_000, output: 15_000 })), 0.348);
});

test('prices every category, modifier and add-on', () => {
  const million = { ...none, input: 1e6, output: 1e6, write5m: 1e6, write1h: 1e6, cacheRead: 1e6 };
  near(costOf(record({ ...million, model: 'claude-opus-5-6' })), 4 + 20 + 5 + 8 + 0.2);
  near(costOf(record({ ...million, model: 'claude-fable-5-2' })), 8 + 40 + 10 + 16 + 0.2);
  near(costOf(record({ ...million, model: 'claude-haiku-5-5' })), 0.1 + 0.5 + 0.125 + 0.2 + 0.01);
  near(costOf(record({ ...million, model: 'claude-haiku-5-5', long: 1 })), 0.5 + 2.5 + 0.625 + 1 + 0.05);
  near(costOf(record({ ...million, model: 'claude-opus-5-6', long: 1 })), 37.2);
  near(costOf(record({ ...million, model: 'claude-opus-5-5', fast: 1 })), 2 * 37.2);
  near(costOf(record({ ...million, us: 1 })), 1.1 * 37.2);
  near(costOf(record({ ...none, webSearch: 3 })), 0.03);
});

test('reports an unknown model as unpriced instead of free', () => {
  assert.equal(costOf(record({ model: 'claude-next-9' })), null);
  near(costOf(record({ ...none, input: 1e6, model: 'claude-next-9' }), { 'claude-next-9': { input: 7 , output: 0, write5m: 0, write1h: 0, cacheRead: 0 } }), 7);
});

test('knows no price for a model that is called like something built into JavaScript', () => {
  for (const model of ['constructor', 'toString', '__proto__']) assert.equal(costOf(record({ model })), null, model);
});

test('recognises the same model under its different IDs', () => {
  for (const id of ['claude-haiku-4-5-20251001', 'us.anthropic.claude-haiku-4-5-20251001-v1:0', 'claude-haiku-4-5@20251001', 'claude-haiku-4-5[1m]']) {
    assert.equal(normalizeModel(id), 'claude-haiku-4-5');
  }
  assert.equal(modelLabel('claude-opus-5-6'), 'Opus 5.6');
  assert.equal(modelLabel('claude-sonnet-5'), 'Sonnet 5');
  assert.equal(modelLabel('something-else'), 'something-else');
});

test('reads the counts of one response', () => {
  const [r, ...others] = parse(line({ effort: 'max' }));
  assert.equal(others.length, 0);
  assert.match(r.id, /^[\w-]{16}$/);
  assert.deepEqual({ ...r, id: '' }, {
    id: '', ts: Date.parse('2026-12-22T04:00:00Z'), model: 'claude-opus-5-6', effort: 'max', fast: 0, us: 0,
    input: 10, output: 20, write5m: 100, write1h: 200, cacheRead: 4000, webSearch: 0,
  });
});

test('knows no effort when the line does not say it', () => {
  assert.deepEqual([undefined, null, 5].map((effort) => parse(line({ effort }))[0].effort), ['', '', '']);
});

test('treats cache writes without a breakdown as 5 minute writes', () => {
  const [r] = parse(line({ usage: { cache_creation: undefined } }));
  assert.deepEqual([r.write5m, r.write1h], [300, 0]);
});

test('counts a model that declined partway, and prices the answer as the model that gave it', () => {
  const attempt = (type, model, output_tokens) => ({ type, model, input_tokens: 500, output_tokens });
  const iterations = [
    attempt('message', 'claude-fable-5-2', 0),
    attempt('message', 'claude-opus-5-6', 40),
    attempt('fallback_message', 'claude-opus-4-8', 264),
  ];
  const records = parse(line({ model: 'claude-fable-5-2', usage: { output_tokens: 264, iterations } }));
  assert.deepEqual(records.map((r) => [r.model, r.output]), [['claude-opus-4-8', 264], ['claude-opus-5-6', 40]]);
});

test('adds advisor and compaction passes, which the top-level counts leave out', () => {
  const usage = {
    iterations: [
      { type: 'message', input_tokens: 10, output_tokens: 20 },
      { type: 'advisor_message', model: 'claude-fable-5-2', input_tokens: 823, output_tokens: 1612 },
      { type: 'compaction', input_tokens: 180_000, output_tokens: 3500 },
    ],
  };
  const records = parse(line({ usage }));
  assert.deepEqual(records.map((r) => [r.model, r.input, r.output]), [
    ['claude-opus-5-6', 10, 20],
    ['claude-fable-5-2', 823, 1612],
    ['claude-opus-5-6', 180_000, 3500],
  ]);
  assert.equal(new Set(records.map((r) => r.id)).size, 3);
});

test('leaves out impossible numbers, which would spoil every total', () => {
  const [r] = parse(line({ usage: { input_tokens: 1e16, output_tokens: '20', cache_read_input_tokens: -1 } }));
  assert.deepEqual([r.input, r.output, r.cacheRead, r.write1h], [0, 20, 0, 200]);
});

test('ignores lines that are not billable responses', () => {
  const quoted = JSON.stringify({ type: 'user', timestamp: '2026-12-22T04:00:00Z', message: { content: line() } });
  const ignored = [
    '', '{"type":"assistant"', '{"type":"assistant"}', quoted,
    line({ model: '<synthetic>' }), line({ id: null }), line({ at: 'not a date' }),
    line({ id: 5 }), line({ model: { name: 'x' } }), line({ id: '' }), line({ model: '' }),
    JSON.stringify({ type: 'user', note: { type: 'assistant' }, message: { id: 'x', model: 'm', usage: {} } }),
  ];
  for (const text of ignored) assert.deepEqual(parse(text), [], text.slice(0, 60));
});

test('takes only the plan name and prices from the Claude Code state file', (t) => {
  const file = path.join(tempDir(t), '.claude.json');
  assert.deepEqual(readHints(file), { plan: null, prices: {} });
  fs.writeFileSync(file, JSON.stringify({
    oauthAccount: { planDisplayName: 'Ultra', emailAddress: 'someone@example.com' },
    additionalModelCostsCache: {
      'claude-haiku-9-20270101': {
        inputTokens: 1, outputTokens: 5, promptCacheWriteTokens: 1.25, promptCacheWrite1hTokens: 2, promptCacheReadTokens: 0.1,
        fast: { inputTokens: 2 }, longPrompt: { abovePromptTokens: 100000, inputTokens: 5 },
      },
      broken: { inputTokens: 'free' },
    },
  }));
  const hints = readHints(file);
  assert.deepEqual(Object.keys(hints).sort(), ['plan', 'prices']);
  assert.equal(hints.plan, 'Ultra');
  assert.deepEqual(hints.prices, { 'claude-haiku-9': { input: 1, output: 5, cacheRead: 0.1, write5m: 1.25, write1h: 2, fast: 2, long: 5 } });
});
