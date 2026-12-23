import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fetchQuota, parseUsage } from '../src/core/quota.js';
import { Tracker } from '../src/core/tracker.js';
import { line, tempDir } from './helpers.js';

const RESETS = '2027-01-01T00:00:00+00:00';
const init = (version = '2.1.301') => JSON.stringify({ type: 'system', subtype: 'init', claude_code_version: version });
const report = (rateLimits) => JSON.stringify({ type: 'assistant', message: { content: [] }, usage_report: { session: {}, rate_limits: rateLimits } });

// The form is that of Claude Code 2.1.301, the numbers are made up.
const LIMITS = [
  { kind: 'weekly_all', group: 'weekly', percent: 91, resets_at: RESETS, scope: null, severity: 'critical', is_active: false },
  { kind: 'weekly_scoped', group: 'weekly', percent: 97, resets_at: RESETS, scope: { model: { display_name: 'Fable' }, surface: null }, severity: 'critical', is_active: true },
];
const CREDITS_OFF = { is_enabled: false, monthly_limit: null, used_credits: null, utilization: null, currency: null };

test('reads the plan limits from the usage report', () => {
  const output = ['Warning: something', init(), report({ limits: LIMITS, extra_usage: CREDITS_OFF }), '{"type":"result"}', ''].join('\n');
  const resetsAt = Date.parse(RESETS);
  assert.deepEqual(parseUsage(output), {
    ok: true,
    limits: [
      { kind: 'weekly_all', group: 'weekly', percent: 91, resetsAt, model: null, surface: null, severity: 'critical' },
      { kind: 'weekly_scoped', group: 'weekly', percent: 97, resetsAt, model: 'Fable', surface: null, severity: 'critical' },
    ],
    credits: null,
  });
});

test('reads usage credits, and limits that have not started', () => {
  const extra = { is_enabled: true, monthly_limit: 5000, used_credits: 1234, currency: 'USD' };
  const limits = [{ kind: 'session', group: 'session', percent: 0, resets_at: null }, { kind: 'odd' }];
  const result = parseUsage(report({ limits, extra_usage: extra }));
  assert.deepEqual(result.credits, { used: 1234, limit: 5000, currency: 'USD' });
  assert.deepEqual(result.limits.map((l) => [l.kind, l.resetsAt]), [['session', null]]);
});

test('tells apart the reasons for having no limits', () => {
  assert.equal(parseUsage([init(), report({ limits: null, extra_usage: CREDITS_OFF })].join('\n')).reason, 'busy');
  assert.equal(parseUsage([init(), report(null)].join('\n')).reason, 'busy');
  assert.equal(parseUsage([init(), JSON.stringify({ type: 'result', result: 'API Error: rate_limit_error' })].join('\n')).reason, 'busy');
  assert.equal(parseUsage(init('2.1.215')).reason, 'outdated');
  assert.equal(parseUsage(init('2.1.273')).reason, 'signed-out');
  assert.equal(parseUsage(init('3.0.0')).reason, 'signed-out');
  assert.equal(parseUsage('command not found').reason, 'failed');
});

test('moves on to a newer copy of Claude Code when the first is too old', { skip: process.platform === 'win32' }, async (t) => {
  const dir = tempDir(t);
  const program = (name, ...lines) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, `#!/bin/sh\ncat <<'END'\n${lines.join('\n')}\nEND\n`, { mode: 0o755 });
    return file;
  };
  const old = program('old', init('2.1.215'));
  const current = program('current', init(), report({ limits: LIMITS }));
  const missing = path.join(dir, 'missing');
  assert.equal((await fetchQuota(dir, [old, current])).ok, true);
  assert.equal((await fetchQuota(dir, [old, missing])).reason, 'outdated');
  assert.equal((await fetchQuota(dir, [missing])).reason, 'failed');
  assert.equal((await fetchQuota(dir, [])).reason, 'not-installed');
});
