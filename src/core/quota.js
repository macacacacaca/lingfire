import { spawn } from 'node:child_process';
import { claudePrograms } from './paths.js';

// Asks the user's own copy of Claude Code for the plan limits, using the report that /usage gives
// to scripts (SDKUsageReport, https://code.claude.com/docs/en/agent-sdk/typescript).
// Claude Code makes the request with its own login, so this app never sees or handles the login.
// The command sends nothing to a model and uses none of the plan.

const ARGS = [
  '-p',
  '/usage',
  '--output-format',
  'stream-json',
  '--verbose',
  '--no-session-persistence',
  '--strict-mcp-config',
  '--settings',
  JSON.stringify({ disableAllHooks: true, autoMemoryEnabled: false }),
  // A safety net: these matter only if a later version treated "/usage" as a prompt.
  '--model',
  'claude-haiku-5-5',
  '--max-budget-usd',
  '0.01',
];
const FIRST_VERSION_WITH_REPORT = [2, 1, 273];
const SEVERITIES = ['normal', 'warning', 'critical'];
const TIMEOUT_MS = 45_000;
const MAX_PROGRAMS = 4;

function isOlder(version, minimum) {
  const parts = String(version).split('.').map(Number);
  const i = minimum.findIndex((n, k) => parts[k] !== n);
  return i >= 0 && parts[i] < minimum[i];
}

function toLimit(limit) {
  if (!Number.isFinite(limit?.percent)) return null;
  return {
    kind: String(limit.kind),
    group: String(limit.group),
    percent: Math.min(Math.max(limit.percent, 0), 100),
    resetsAt: Date.parse(limit.resets_at) || null,
    model: limit.scope?.model?.display_name ?? null,
    surface: limit.scope?.surface?.display_name ?? null,
    severity: SEVERITIES.includes(limit.severity) ? limit.severity : 'normal',
  };
}

// Usage credits, in minor units of the currency, such as cents.
function toCredits(extra) {
  if (!extra?.is_enabled) return null;
  return { used: extra.used_credits ?? 0, limit: extra.monthly_limit ?? null, currency: extra.currency ?? 'USD' };
}

// Failure reasons: "busy" (asked too often, try again soon), "signed-out", "outdated", "failed".
export function parseUsage(output) {
  let version;
  let report;
  for (const text of output.split('\n')) {
    let message;
    try {
      message = JSON.parse(text);
    } catch {
      continue;
    }
    if (message?.subtype === 'init') version = message.claude_code_version;
    if (message?.usage_report) report = message.usage_report;
  }
  if (report) {
    const { limits, extra_usage: extra } = report.rate_limits ?? {};
    if (!Array.isArray(limits)) return { ok: false, reason: 'busy' };
    return { ok: true, limits: limits.map(toLimit).filter(Boolean), credits: toCredits(extra) };
  }
  if (/rate_limit_error|rate limited/i.test(output)) return { ok: false, reason: 'busy' };
  if (!version) return { ok: false, reason: 'failed' };
  return { ok: false, reason: isOlder(version, FIRST_VERSION_WITH_REPORT) ? 'outdated' : 'signed-out' };
}

// Settings meant for another Claude session, or for Electron, must not leak into this one.
function cleanEnv() {
  const keep = ([name]) => name === 'CLAUDE_CONFIG_DIR' || !/^(CLAUDE|ANTHROPIC_|ELECTRON_|NODE_OPTIONS$)/i.test(name);
  return Object.fromEntries(Object.entries(process.env).filter(keep));
}

function run(program, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(program, ARGS, {
      cwd,
      env: cleanEnv(),
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
    });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      child.stdout?.destroy(); // a wrapper script's own child could keep it open
      reject(new Error('timeout'));
    }, TIMEOUT_MS);
    let output = '';
    child.stdout?.setEncoding('utf8').on('data', (text) => (output += text));
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', () => {
      clearTimeout(timer);
      resolve(output);
    });
  });
}

export async function fetchQuota(cwd, programs = claudePrograms()) {
  let failure = { ok: false, reason: 'not-installed' };
  for (const program of programs.slice(0, MAX_PROGRAMS)) {
    const result = await run(program, cwd).then(parseUsage, () => ({ ok: false, reason: 'failed' }));
    if (result.reason !== 'failed' && result.reason !== 'outdated') return result;
    if (failure.reason !== 'outdated') failure = result; // another copy may be newer
  }
  return failure;
}
