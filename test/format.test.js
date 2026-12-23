import assert from 'node:assert/strict';
import test from 'node:test';
import { trayTitle, trayTooltip } from '../src/main/tray-text.js';
import { ago, date, dayAndTime, duration, limitName, money, resetText, shortCount, usd } from '../src/ui/format.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const at = (text) => new Date(text).getTime(); // local time

test('shortens counts with Chinese units', () => {
  const examples = {
    0: '0', 9999: '9,999', 10_000: '1 萬', 123_456: '12.35 萬', 1_234_567: '123.5 萬', 99_994_999: '9,999 萬',
    99_999_999: '1 億', 3_456_789_012: '34.57 億', 12_345_678_901: '123.5 億', 1_234_500_000_000: '1.23 兆',
  };
  for (const [n, text] of Object.entries(examples)) assert.equal(shortCount(Number(n)), text);
  assert.equal(shortCount(3_456_789_012, 1), '34.6 億');
});

test('formats money', () => {
  assert.deepEqual([usd(0), usd(0.004), usd(1234.5678), usd(1234.5678, 0)], ['US$0.00', '< US$0.01', 'US$1,234.57', 'US$1,235']);
  assert.equal(money(1234, 'USD'), 'US$12.34');
  assert.match(money(1234, 'JPY'), /1,234$/); // yen has no smaller unit
});

test('formats times relative to now', () => {
  const now = at('2026-12-22T20:52:00'); // a Tuesday
  assert.deepEqual([30_000, 5 * MINUTE, 3 * HOUR, 50 * HOUR].map((ms) => ago(now - ms, now)), ['剛剛', '5 分鐘前', '3 小時前', '2 天前']);
  assert.deepEqual([30_000, 8 * MINUTE, 68 * MINUTE, 2 * HOUR, 76 * HOUR, 48 * HOUR].map(duration), ['不到 1 分鐘', '8 分', '1 小時 8 分', '2 小時', '3 天 4 小時', '2 天']);
  const days = ['2026-12-21T09:05:00', '2026-12-22T22:00:00', '2026-12-23T01:00:00', '2026-12-25T22:00:00', '2026-12-29T22:00:00', '2027-01-02T03:04:00'];
  assert.deepEqual(days.map((d) => dayAndTime(at(d), now)), ['昨天 09:05', '今天 22:00', '明天 01:00', '週五 22:00', '12/29 22:00', '2027/1/2 03:04']);
  assert.equal(date(at('2025-07-08T00:00:00'), now), '2025/7/8');
  assert.equal(resetText(at('2026-12-22T22:00:00'), now), '1 小時 8 分後重置・今天 22:00');
  assert.deepEqual([resetText(now - 1, now), resetText(null, now)], ['已重置，等待更新', '']);
});

const limits = [
  { kind: 'session', group: 'session', percent: 12.4, model: null, surface: null },
  { kind: 'weekly_scoped', group: 'weekly', percent: 100, model: 'Fable', surface: null },
  { kind: 'weekly_all', group: 'weekly', percent: 95.9, model: null, surface: null },
];

test('names limits', () => {
  assert.deepEqual(limits.map(limitName), ['5 小時額度', '每週額度・Fable', '每週額度・所有模型']);
  assert.equal(limitName({ kind: 'something_new', group: 'other' }), 'something_new');
});

test('writes the menu bar text and the tooltip', () => {
  const state = { periods: { today: { tokens: 3_456_789_012, usd: 1234.57 } }, quota: { limits } };
  assert.deepEqual(['tokens', 'cost', 'weekly', 'none'].map((choice) => trayTitle(state, choice)), ['34.6億', 'US$1,235', '95%', '']);
  assert.equal(trayTitle(null, 'tokens'), '');
  assert.equal(trayTitle({ periods: null, quota: { limits: null } }, 'weekly'), '');
  const ended = { ...state, quota: { limits: limits.map((l) => ({ ...l, resetsAt: Date.now() - 1 })) } };
  assert.equal(trayTitle(ended, 'weekly'), '', 'a percentage from before the reset is not shown');
  assert.equal(trayTooltip(ended), '今日 34.57 億 tokens・US$1,234.57');
  assert.equal(trayTooltip(null), '靈火錄 Lingfire');
  assert.equal(
    trayTooltip(state),
    '今日 34.57 億 tokens・US$1,234.57\n5 小時額度 已用 12%\n每週額度・Fable 已用 100%\n每週額度・所有模型 已用 95%',
  );
});
