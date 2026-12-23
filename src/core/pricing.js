// List prices in USD per million tokens.
// Source: https://platform.claude.com/docs/en/about-claude/pricing (checked 2026-12-22)
//
// Cache writes cost 1.25x (5 minute) and 2x (1 hour) the input price on every model,
// so only the cache-read price needs listing.
//   fast: multiplier on every token price when the request ran in fast mode
//   long: multiplier on every token price when the prompt exceeds LONG_PROMPT_TOKENS

const price = (input, output, cacheRead, extra) => ({
  input,
  output,
  cacheRead,
  write5m: input * 1.25,
  write1h: input * 2,
  ...extra,
});

export const LONG_PROMPT_TOKENS = 100_000;
const WEB_SEARCH_USD = 0.01;
const US_ONLY_MULTIPLIER = 1.1;

const PRICES = {
  'claude-fable-5-2': price(8, 40, 0.2, { fast: 2 }),
  'claude-fable-5-1': price(10, 50, 0.25),
  'claude-fable-5': price(10, 50, 1),
  'claude-mythos-5-2': price(8, 40, 0.2, { fast: 2 }),
  'claude-mythos-5-1': price(10, 50, 0.25),
  'claude-mythos-5': price(10, 50, 1),
  'claude-opus-5-6': price(4, 20, 0.2, { fast: 2 }),
  'claude-opus-5-5': price(4, 20, 0.2, { fast: 2 }),
  'claude-opus-5': price(5, 25, 0.5, { fast: 2 }),
  'claude-opus-4-8': price(5, 25, 0.5),
  'claude-opus-4-7': price(5, 25, 0.5),
  'claude-opus-4-6': price(5, 25, 0.5),
  'claude-opus-4-5': price(5, 25, 0.5),
  'claude-opus-4-1': price(15, 75, 1.5),
  'claude-opus-4': price(15, 75, 1.5),
  'claude-sonnet-5-6': price(2, 10, 0.1),
  'claude-sonnet-5-5': price(2, 10, 0.1),
  'claude-sonnet-5': price(2, 10, 0.2),
  'claude-sonnet-4-6': price(3, 15, 0.3),
  'claude-sonnet-4-5': price(3, 15, 0.3),
  'claude-sonnet-4': price(3, 15, 0.3),
  'claude-haiku-5-5': price(0.1, 0.5, 0.01, { long: 5 }),
  'claude-haiku-4-5': price(1, 5, 0.1),
};

// Turns the IDs used by dated snapshots, 1M-context aliases, Bedrock and Vertex into the plain ID.
export function normalizeModel(id) {
  return String(id)
    .replace(/^.*anthropic\./, '')
    .replace(/\[1m\]$/i, '')
    .replace(/@.*$/, '')
    .replace(/-v\d+(:\d+)?$/, '')
    .replace(/-\d{8}$/, '');
}

// "claude-opus-5-6" -> "Opus 5.6"
export function modelLabel(id) {
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d+))?$/.exec(id);
  if (!m) return id;
  return `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ''}`;
}

// `extra` holds prices for models newer than this table; see hints.js.
export function costOf(row, extra = {}) {
  const priceIn = (prices) => (Object.hasOwn(prices, row.model) ? prices[row.model] : null);
  const p = priceIn(PRICES) ?? priceIn(extra);
  if (!p) return null;
  let usd =
    (row.input * p.input +
      row.output * p.output +
      row.write5m * p.write5m +
      row.write1h * p.write1h +
      row.cacheRead * p.cacheRead) /
    1e6;
  if (row.fast) usd *= p.fast ?? 1;
  if (row.long) usd *= p.long ?? 1;
  if (row.us) usd *= US_ONLY_MULTIPLIER;
  return usd + row.webSearch * WEB_SEARCH_USD;
}
