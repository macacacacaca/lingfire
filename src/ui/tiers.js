// The steps that decide colors and effects.
import { hasEnded, percentUsed } from './format.js';

const USED_STEPS = [25, 50, 75, 90, 100]; // percent of the plan that is used
const TODAY_STEPS = [1, 1e7, 5e7, 2e8, 5e8, 1e9, 3e9]; // tokens used today

export const TIERS = ['充足', '順手', '過半', '偏低', '快用完', '用完了'];
export const LEVELS = ['還沒開始', '銅', '銀', '金', '白金', '鑽石', '大師', '傳說'];

const step = (steps, value) => steps.filter((from) => value >= from).length;

// The limit that stops all work first. Limits for a single model count only when there are no others.
export function mainLimit(limits) {
  const current = limits.filter((limit) => !hasEnded(limit));
  const general = current.filter((limit) => !limit.model && !limit.surface);
  return (general.length ? general : current).toSorted((a, b) => b.percent - a.percent)[0] ?? null;
}

export const tierOf = (used) => step(USED_STEPS, used);

// tier 0..5 (null while unknown): how much of the plan is used. level 0..7: how much was used today.
export function status(state) {
  const limit = mainLimit(state?.quota.limits ?? []);
  const used = limit && percentUsed(limit);
  const today = state?.periods?.today.tokens ?? 0;
  const level = step(TODAY_STEPS, today);
  return { limit, used, tier: limit && tierOf(used), today, level, nextLevelAt: TODAY_STEPS[level] ?? null };
}

// The effect for what just happened, the most important one first. null when no step was crossed.
export function effectBetween(before, after) {
  const change = before.tier === null || after.tier === null ? 0 : after.tier - before.tier;
  if (change < 0) return 'refill';
  if (change > 0 && after.tier === 5) return 'empty';
  if (before.level > 0 && after.level > before.level) return 'level';
  return change > 0 ? 'tier' : null;
}
