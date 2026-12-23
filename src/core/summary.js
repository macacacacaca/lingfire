import { costOf, modelLabel } from './pricing.js';

const MINUTE_MS = 60_000;
const WEEK_MS = 7 * 24 * 3600_000;
const SESSION_MS = 5 * 3600_000;

// Local midnight today, the start of this week and of this month. weekStart: 0 Sunday, 1 Monday.
export function periodStarts(now = new Date(), weekStart = 1) {
  const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()];
  const daysIntoWeek = (now.getDay() - weekStart + 7) % 7;
  return {
    today: new Date(y, m, d).getTime(),
    week: new Date(y, m, d - daysIntoWeek).getTime(),
    month: new Date(y, m, 1).getTime(),
    all: 0,
  };
}

const emptyTotals = () => ({
  requests: 0,
  tokens: 0,
  input: 0,
  output: 0,
  cacheWrite: 0,
  cacheRead: 0,
  usd: 0,
  unpricedTokens: 0,
});

function addRow(totals, row, usd) {
  const cacheWrite = row.write5m + row.write1h;
  const tokens = row.input + row.output + cacheWrite + row.cacheRead;
  totals.requests += row.requests;
  totals.tokens += tokens;
  totals.input += row.input;
  totals.output += row.output;
  totals.cacheWrite += cacheWrite;
  totals.cacheRead += row.cacheRead;
  if (usd === null) totals.unpricedTokens += tokens;
  else totals.usd += usd;
}

const bySize = (a, b) => b.usd - a.usd || b.tokens - a.tokens;

// Adds up grouped rows from store.totals(), overall, per model and per device. `kinds` is for the game.
export function addUp(rows, extraPrices) {
  const totals = emptyTotals();
  const models = new Map();
  const devices = new Map();
  const kinds = new Map();
  const bucket = (map, key, label) => {
    if (!map.has(key)) map.set(key, { ...label, ...emptyTotals() });
    return map.get(key);
  };
  for (const row of rows) {
    const usd = costOf(row, extraPrices);
    addRow(totals, row, usd);
    addRow(bucket(models, row.model, { model: row.model, label: modelLabel(row.model) }), row, usd);
    addRow(bucket(devices, row.device, { device: row.device }), row, usd);
    addRow(bucket(kinds, `${row.model} ${row.effort}`, { model: row.model, label: modelLabel(row.model), effort: row.effort }), row, usd);
  }
  return {
    ...totals,
    models: [...models.values()].sort(bySize),
    devices: [...devices.values()].sort(bySize),
    kinds: [...kinds.values()].map(({ model, label, effort, requests, tokens }) => ({ model, label, effort, requests, tokens })),
  };
}

const startOfTomorrow = (now) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();

export function summarize(store, { now = new Date(), weekStart = 1, extraPrices } = {}) {
  const periods = {};
  const tomorrow = startOfTomorrow(now);
  for (const [name, from] of Object.entries(periodStarts(now, weekStart))) {
    const to = name === 'all' ? undefined : tomorrow; // leaves out usage recorded while the clock was ahead
    periods[name] = { from, ...addUp(store.totals(from, to), extraPrices) };
  }
  periods.all.from = store.firstTimestamp() ?? now.getTime();
  return periods;
}

// For the live view: what was used today, and every request of the last minute.
export function liveUsage(store, now = new Date()) {
  const { today: from } = periodStarts(now);
  const { kinds } = addUp(store.totals(from, startOfTomorrow(now)));
  const requests = store.requestsSince(now.getTime() - MINUTE_MS).map((row) => ({
    id: row.id,
    ts: row.ts,
    model: row.model,
    label: modelLabel(row.model),
    effort: row.effort,
    tokens: row.input + row.output + row.write5m + row.write1h + row.cacheRead,
  }));
  return { at: now.getTime(), today: { from, kinds }, requests };
}

// Recorded usage inside the window that a plan limit measures, or null when the window is unknown.
export function usageInLimit(store, limit, extraPrices) {
  const length = { session: SESSION_MS, weekly: WEEK_MS }[limit.group];
  if (!length || !limit.resetsAt || limit.surface) return null;
  const family = limit.model?.toLowerCase();
  const rows = store
    .totals(limit.resetsAt - length, limit.resetsAt)
    .filter((row) => !family || row.model.includes(family));
  const { tokens, usd } = addUp(rows, extraPrices);
  return { tokens, usd };
}
