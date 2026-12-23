import fs from 'node:fs';
import { claudeStateFile } from './paths.js';
import { normalizeModel } from './pricing.js';

const isPrice = (n) => Number.isFinite(n) && n >= 0;

function toPrice(cost) {
  const { inputTokens: input, outputTokens: output, promptCacheReadTokens: cacheRead } = cost ?? {};
  if (!isPrice(input) || !isPrice(output) || !isPrice(cacheRead)) return null;
  const multiplier = (variant) => (input > 0 && isPrice(variant?.inputTokens) ? variant.inputTokens / input : undefined);
  return {
    input,
    output,
    cacheRead,
    write5m: isPrice(cost.promptCacheWriteTokens) ? cost.promptCacheWriteTokens : input * 1.25,
    write1h: isPrice(cost.promptCacheWrite1hTokens) ? cost.promptCacheWrite1hTokens : input * 2,
    fast: multiplier(cost.fast),
    long: multiplier(cost.longPrompt),
  };
}

// Reads the plan name and Claude Code's cached price list, which covers models released after
// this app. The file also holds account details: take nothing else from it.
export function readHints(file = claudeStateFile()) {
  let state;
  try {
    state = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return { plan: null, prices: {} };
  }
  const prices = {};
  for (const [id, cost] of Object.entries(state.additionalModelCostsCache ?? {})) {
    const price = toPrice(cost);
    if (price) prices[normalizeModel(id)] = price;
  }
  const plan = state.oauthAccount?.planDisplayName;
  return { plan: typeof plan === 'string' ? plan : null, prices };
}
