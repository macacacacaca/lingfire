// Turns numbers and times into the text shown in the window and the menu bar.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const UNITS = [['兆', 1e12], ['億', 1e8], ['萬', 1e4]];

export const fullCount = (n) => n.toLocaleString('en-US');

// 3456789012 -> "34.57 億"
export function shortCount(n, maxDecimals = 2) {
  const unit = UNITS.find(([, size]) => n >= size * 0.99995); // 99,999,999 rounds up to 1 億
  if (!unit) return fullCount(n);
  const value = n / unit[1];
  const decimals = value >= 999.95 ? 0 : value >= 99.995 ? 1 : 2;
  return `${value.toLocaleString('en-US', { maximumFractionDigits: Math.min(decimals, maxDecimals) })} ${unit[0]}`;
}

export function usd(n, decimals = 2) {
  if (n > 0 && n < 0.01) return '< US$0.01';
  return `US$${n.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}

// Takes minor units of the currency, such as cents.
export function money(amount, currency) {
  const format = new Intl.NumberFormat('zh-TW', { style: 'currency', currency });
  return format.format(amount / 10 ** format.resolvedOptions().maximumFractionDigits);
}

export function duration(ms) {
  const [days, hours, minutes] = [Math.floor(ms / DAY), Math.floor((ms % DAY) / HOUR), Math.floor((ms % HOUR) / MINUTE)];
  if (days > 0) return hours ? `${days} 天 ${hours} 小時` : `${days} 天`;
  if (hours > 0) return minutes ? `${hours} 小時 ${minutes} 分` : `${hours} 小時`;
  return minutes > 0 ? `${minutes} 分` : '不到 1 分鐘';
}

export function ago(time, now = Date.now()) {
  const ms = now - time;
  if (ms < MINUTE) return '剛剛';
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)} 分鐘前`;
  if (ms < DAY) return `${Math.floor(ms / HOUR)} 小時前`;
  return `${Math.floor(ms / DAY)} 天前`;
}

const two = (n) => String(n).padStart(2, '0');
const midnight = (time) => new Date(time).setHours(0, 0, 0, 0);

export function date(time, now = Date.now()) {
  const d = new Date(time);
  const year = d.getFullYear() === new Date(now).getFullYear() ? '' : `${d.getFullYear()}/`;
  return `${year}${d.getMonth() + 1}/${d.getDate()}`;
}

// "今天 22:00", "明天 01:00", "週五 22:00" within a week, otherwise "12/30 22:00"
export function dayAndTime(time, now = Date.now()) {
  const d = new Date(time);
  const days = Math.round((midnight(time) - midnight(now)) / DAY);
  const weekday = days > 1 && days < 7 && `週${'日一二三四五六'[d.getDay()]}`;
  const day = { '-1': '昨天', 0: '今天', 1: '明天' }[days] ?? (weekday || date(time, now));
  return `${day} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

export function resetText(resetsAt, now = Date.now()) {
  if (!resetsAt) return '';
  return resetsAt <= now ? '已重置，等待更新' : `${duration(resetsAt - now)}後重置・${dayAndTime(resetsAt, now)}`;
}

// A limit whose reset time has passed: its percentage is out of date until the next answer.
export const hasEnded = (limit, now = Date.now()) => Boolean(limit.resetsAt) && limit.resetsAt <= now;

// Rounds down, so that 100% means the limit is really used up.
export const percentUsed = (limit) => Math.floor(limit.percent);

export function limitName({ kind, group, model, surface }) {
  const period = { session: '5 小時額度', weekly: '每週額度' }[group] ?? kind;
  const scope = model ?? surface ?? (group === 'weekly' ? '所有模型' : null);
  return scope ? `${period}・${scope}` : period;
}
