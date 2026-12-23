import { hasEnded, limitName, percentUsed, shortCount, usd } from '../ui/format.js';

const currentLimits = (state) => (state.quota.limits ?? []).filter((limit) => !hasEnded(limit));
const mainWeeklyLimit = (state) => currentLimits(state).find((l) => l.group === 'weekly' && !l.model && !l.surface);

// The text next to the menu bar icon on a Mac.
export function trayTitle(state, choice) {
  const today = state?.periods?.today;
  if (choice === 'tokens' && today) return shortCount(today.tokens, 1).replace(' ', '');
  if (choice === 'cost' && today) return usd(today.usd, today.usd < 100 ? 2 : 0);
  if (choice === 'weekly' && state) {
    const limit = mainWeeklyLimit(state);
    return limit ? `${percentUsed(limit)}%` : '';
  }
  return '';
}

// Shown when the pointer rests on the icon. Windows cuts it off after 127 characters.
export function trayTooltip(state) {
  if (!state?.periods) return '靈火錄 Lingfire';
  const { today } = state.periods;
  const limits = currentLimits(state).map((l) => `${limitName(l)} 已用 ${percentUsed(l)}%`);
  return [`今日 ${shortCount(today.tokens)} tokens・${usd(today.usd)}`, ...limits].join('\n').slice(0, 127);
}
