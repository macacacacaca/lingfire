import { CREDITS } from './credits.js';
import {
  ago,
  date,
  dayAndTime,
  fullCount,
  hasEnded,
  limitName,
  money,
  percentUsed,
  resetText,
  shortCount,
  usd,
} from './format.js';
import { createGame } from './game/game.js';
import { createHero } from './hero.js';
import { createSound } from './sound.js';
import { effectBetween, mainLimit, status, tierOf } from './tiers.js';
import { trayFrames } from './tray-pictures.js';

const PERIODS = { today: '今日', week: '本週', month: '本月', all: '累計' };
const TOKEN_TYPES = { input: '輸入', output: '輸出', cacheWrite: '快取寫入', cacheRead: '快取讀取' };

const QUOTA_PROBLEMS = {
  'not-installed': '這台電腦找不到 Claude Code。裝好並登入後，這裡會顯示方案用量。',
  'signed-out': 'Claude Code 沒有回報方案用量。還沒登入 Claude 方案的話，登入後就會顯示；用 API 金鑰或按用量計費的帳號沒有方案額度。',
  outdated: 'Claude Code 版本太舊，更新後才看得到方案用量。',
  busy: '暫時查不到方案用量，晚一點會自動再試。',
  failed: '暫時查不到方案用量，晚一點會自動再試。',
};

const SYNC_PROBLEMS = {
  'folder-missing': '找不到同步資料夾。請確認雲端硬碟已經開啟，或重新選擇資料夾。',
  'other-version': '另一台電腦的靈火錄版本不同。兩台都更新到最新版，才能讀到那台的用量。',
};

const STILL_FRESH_MS = 15 * 60_000;

let view; // everything to show, sent by the main process
let page = 'usage';
let openPeriod = null;

const pin = (isOn) => window.app.send('pin', isOn);
const setLoudness = (sound) => window.app.send('changeSettings', { sound });
const sound = createSound();
const hero = createHero();
const game = createGame({
  save: (value) => window.app.send('saveGame', value),
  watch: (isOn) => window.app.send('watch', isOn),
  pin,
  sound,
  setLoudness,
  close: () => show('usage'),
});
const prefersStill = window.matchMedia('(prefers-reduced-motion: reduce)');
let shown = null; // the status the hero shows, with the last known tier
let trayDrawn = null;
let waiting = null; // an effect that plays as soon as the window is open
let wasOpen = false;
let loudness = null;

// el('p', 'soft', 'text') or el('button', { id: 'x', onclick }, 'text'). Leaves out empty children.
function el(tag, attributes, ...children) {
  const node = document.createElement(tag);
  const all = typeof attributes === 'string' ? { class: attributes } : (attributes ?? {});
  for (const [name, value] of Object.entries(all)) {
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else if (value !== null && value !== false) node.setAttribute(name, value === true ? '' : value);
  }
  node.append(...children.flat(Infinity).filter(Boolean));
  return node;
}

function icon(name) {
  const [svg, use] = ['svg', 'use'].map((tag) => document.createElementNS('http://www.w3.org/2000/svg', tag));
  svg.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', `#${name}`);
  svg.append(use);
  return svg;
}

const button = (id, text, onclick) => el('button', { id, class: 'button', onclick }, text);

const iconButton = (name, label, onclick, isBusy) =>
  el(
    'button',
    { id: `button-${name}`, class: `icon-button ${isBusy ? 'busy' : ''}`, 'aria-label': label, title: label, onclick },
    icon(name),
  );

// Only there while the panel is pinned, for example after it was dragged somewhere.
const pinButton = () =>
  view.isPinned &&
  el(
    'button',
    {
      id: 'button-pin',
      class: 'icon-button',
      'aria-pressed': 'true',
      'aria-label': '釘住面板',
      title: '已釘住，點別的地方也不會關。按一下取消',
      onclick: () => pin(false),
    },
    icon('pin'),
  );

const row = (className, left, right = '') => el('div', className, el('div', null, left), el('div', null, right));
const notice = (text) => el('div', { class: 'notice', role: 'status' }, icon('warning'), el('span', null, text));

function show(nextPage) {
  page = nextPage;
  render();
  window.scrollTo(0, 0);
}

function openGame() {
  show('game');
  sound.play('enter');
}

/* Usage page: plan limits. The hero shows the one that stops all work first. */

// A wick that has burned down to what is left.
function limitRow(limit) {
  const name = limitName(limit);
  if (hasEnded(limit)) return el('div', 'limit', row('row', name, el('span', 'soft', resetText(limit.resetsAt))));
  const used = percentUsed(limit);
  const wick = el('div', {
    class: 'wick',
    role: 'meter',
    'aria-label': name,
    'aria-valuemin': 0,
    'aria-valuemax': 100,
    'aria-valuenow': used,
  });
  const cord = el('div', 'cord');
  const ember = icon('ember');
  cord.style.width = ember.style.left = `${100 - limit.percent}%`;
  wick.append(cord, ember);

  const recorded = limit.used && {
    title: `這段期間記錄到 ${fullCount(limit.used.tokens)} tokens，等值 API 價 ${usd(limit.used.usd)}`,
    text: `${shortCount(limit.used.tokens)} tokens・${usd(limit.used.usd)}`,
  };
  return el(
    'div',
    { class: 'limit', 'data-tier': tierOf(used) },
    row('row', name, [
      limit.severity !== 'normal' && icon('warning'),
      used >= 100 ? el('strong', null, '已用完') : [`已用 ${used}%・`, el('strong', null, `剩 ${100 - used}%`)],
    ]),
    wick,
    row('row soft', recorded && el('span', { title: recorded.title }, recorded.text), resetText(limit.resetsAt)),
  );
}

function creditsRow({ used, limit, currency }) {
  const cap = limit === null ? '' : `，上限 ${money(limit, currency)}`;
  return row('row soft credits', '額外用量', `已用 ${money(used, currency)}${cap}`);
}

function quotaNotice({ limits, fetchedAt, problem }) {
  const isFresh = problem === 'busy' && Date.now() - fetchedAt < STILL_FRESH_MS;
  const age = limits ? `現在顯示的是 ${ago(fetchedAt)}的數字。` : '';
  return problem && !isFresh && notice(QUOTA_PROBLEMS[problem] + age);
}

function limitsSection({ limits, credits }) {
  const main = mainLimit(limits ?? []);
  const others = limits?.filter((limit) => limit !== main) ?? [];
  return (others.length > 0 || credits) && el('section', 'limits', others.map(limitRow), credits && creditsRow(credits));
}

/* Usage page: tokens */

function priceText({ tokens, unpricedTokens, usd: amount }) {
  return tokens > 0 && unpricedTokens === tokens ? '價格未知' : usd(amount);
}

const cells = (name, tokens, price = '') => [
  el('span', null, name),
  el('span', { title: `${fullCount(tokens)} tokens` }, shortCount(tokens)),
  el('span', null, price),
];

function details(name, totals) {
  const line = (label, part) => el('div', 'columns', cells(label, part.tokens, priceText(part)));
  const computerName = (id) => view.state.sync.devices.find((d) => d.id === id)?.name ?? '其他電腦';
  return el(
    'div',
    'details',
    el('h3', null, name === 'today' ? date(totals.from) : `${date(totals.from)} 起`),
    Object.entries(TOKEN_TYPES).map(([type, label]) => el('div', 'columns', cells(label, totals[type]))),
    totals.models.length > 0 && el('h3', null, '依模型'),
    totals.models.map((model) => line(model.label, model)),
    totals.devices.length > 1 && [
      el('h3', null, '依電腦'),
      totals.devices.map((device) => line(computerName(device.device), device)),
    ],
  );
}

function periodRows([name, label]) {
  const totals = view.state.periods[name];
  const isOpen = openPeriod === name;
  const onclick = () => {
    openPeriod = isOpen ? null : name;
    render();
  };
  const [title, tokens, price] = cells(label, totals.tokens, priceText(totals));
  title.append(icon('chevron'));
  const isToday = name === 'today';
  if (isToday) tokens.append(el('span', 'soft', ' tokens'));
  const caption = isToday && el('span', 'soft', '等值 API 價');
  return [
    el(
      'button',
      { id: `period-${name}`, class: `columns period ${name}`, 'aria-expanded': String(isOpen), onclick },
      [title, caption, tokens, price],
    ),
    isOpen && details(name, totals),
  ];
}

function tokensSection({ periods, progress }) {
  if (!periods) {
    const percent = Math.floor(progress * 100);
    const bar = el('progress', { max: 100, value: percent, 'aria-label': '讀取紀錄' });
    return el('section', null, el('h2', null, 'Token 消耗'), el('p', 'soft', `第一次使用，正在讀取這台電腦的紀錄… ${percent}%`), bar);
  }
  const unpriced = periods.all.unpricedTokens;
  return el(
    'section',
    'tokens',
    el('button', { id: 'open-game', class: 'button' , onclick: openGame }, '修仙'),
    Object.entries(PERIODS).map(periodRows),
    periods.all.tokens === 0 && el('p', 'soft', '這台電腦還沒有 Claude Code 的用量紀錄。用過之後會自動出現在這裡。'),
    unpriced > 0 && notice(`有 ${shortCount(unpriced)} tokens 來自還沒有價格資料的模型，沒有算進金額。`),
  );
}

/* Usage page: sync */

const syncProblem = (problem) => SYNC_PROBLEMS[problem] ?? `有資料沒同步成功，稍後會再試：${problem}`;

function syncStatus({ folder, syncedAt, problem, devices }) {
  if (!folder) return '未開啟，只計算這台電腦';
  if (!syncedAt) return problem ? '同步沒有成功' : '正在同步…';
  return `${devices.length} 台電腦・${ago(syncedAt)}`;
}

function footer({ sync, updatedAt }) {
  return el(
    'footer',
    null,
    sync.problem && notice(syncProblem(sync.problem)),
    row(
      'setting',
      ['雲端同步 ', el('span', 'soft', syncStatus(sync))],
      [
        el('span', 'soft', `${dayAndTime(updatedAt).replace('今天 ', '')} 更新`),
        button('open-sync', sync.folder ? '管理' : '設定', () => show('settings')),
      ],
    ),
  );
}

function usagePage() {
  const { state, problem } = view;
  if (!state) return [el('section', null, problem ? notice(problem) : el('p', 'soft', '正在啟動…'))];
  const notices = [problem && notice(`更新時發生問題：${problem}`), quotaNotice(state.quota)].filter(Boolean);
  return [
    notices.length > 0 && el('section', 'notices', notices),
    tokensSection(state),
    limitsSection(state.quota),
    footer(state),
  ];
}

/* Settings page */

const SCOPE = '只計算 Claude Code 和 Cowork 的紀錄，不含 claude.ai 和 Claude App 裡的一般對話。';
const TRAY_TEXTS = [
  ['tokens', '今日 tokens'],
  ['cost', '今日等值 API 價'],
  ['weekly', '每週額度已用 %'],
  ['none', '只顯示圖示'],
];
const LOUDNESSES = [
  ['off', '關閉'],
  ['low', '小聲'],
  ['medium', '適中'],
  ['high', '大聲'],
];
const WEEK_STARTS = [
  [1, '星期一'],
  [0, '星期日'],
];

function choice(id, label, options, current) {
  const onchange = (event) => window.app.send('changeSettings', { [id]: options[event.target.selectedIndex][0] });
  const choices = options.map(([value, text]) => el('option', { selected: value === current }, text));
  return row('setting', el('label', { for: id }, label), el('select', { id, onchange }, choices));
}

function toggle(id, label, isOn, send) {
  const onchange = (event) => send(event.target.checked);
  return row('setting', el('label', { for: id }, label), el('input', { id, type: 'checkbox', checked: isOn, onchange }));
}

const setEffects = (effects) => window.app.send('changeSettings', { effects });
const setOpenAtLogin = (isOn) => window.app.send('openAtLogin', isOn);

const chooseFolder = () => window.app.send('chooseSyncFolder');
const stopSync = () => window.app.send('changeSettings', { syncFolder: null });

const syncOff = () => [
  el(
    'p',
    'soft',
    '選一個放在 iCloud、Google Drive、OneDrive 或 Dropbox 裡的資料夾，每台電腦都選同一個，用量就會加在一起。',
  ),
  el(
    'p',
    'soft',
    '只會同步用量紀錄（時間、模型、effort、token 數、計價標記和防重複代碼）和電腦資料（名稱、作業系統），不含對話內容、檔名和專案名稱。',
  ),
  el('div', 'buttons', button('choose', '選擇資料夾…', chooseFolder)),
];

const syncOn = ({ folder, devices }) => [
  el('p', 'soft path', folder),
  devices.map(({ id, name, updatedAt }) =>
    id ? row('setting', name, el('span', 'soft', `${ago(updatedAt)}更新`)) : row('setting', `${name}（這台）`),
  ),
  devices.length === 1 && el('p', 'soft', '其他電腦裝好並選同一個資料夾後，會出現在這裡。'),
  el('div', 'buttons', button('choose', '換資料夾…', chooseFolder), button('stop', '停止同步', stopSync)),
  el('p', 'soft', '停止後只計算這台電腦，雲端資料夾裡的檔案會保留。'),
];

function settingsPage() {
  const { settings, state, isMac, openAtLogin, version } = view;
  // Without numbers, for example when a file in the sync folder stops the app from counting, sync can still be turned off.
  const sync = state?.sync ?? (settings.syncFolder && { folder: settings.syncFolder, devices: [] });
  return [
    el(
      'section',
      null,
      isMac && choice('trayText', '選單列文字', TRAY_TEXTS, settings.trayText),
      choice('weekStart', '每週開始於', WEEK_STARTS, settings.weekStart),
      toggle('effects', '動畫特效', settings.effects, setEffects),
      choice('sound', '音效', LOUDNESSES, settings.sound),
      openAtLogin !== null && toggle('openAtLogin', '登入電腦時自動開啟', openAtLogin, setOpenAtLogin),
      settings.spot && row('setting', '面板位置', button('bring-back', '移回圖示旁', () => window.app.send('bringBack'))),
    ),
    sync &&
      el(
        'section',
        null,
        el('h2', null, '雲端同步'),
        sync.problem && notice(syncProblem(sync.problem)),
        sync.folder ? syncOn(sync) : syncOff(),
      ),
    el(
      'section',
      null,
      row('setting', el('span', 'soft', `靈火錄 Lingfire ${version}`), button('quit', '結束', () => window.app.send('quit'))),
      el('p', 'soft', SCOPE),
      row('setting', '圖片和音效素材', button('credits', '來源與授權', () => show('credits'))),
    ),
  ];
}

/* Whose models, materials and recordings the pictures and sounds were made with */

const creditList = (credits) => credits.map(([title, author, where]) => el('p', 'credit', title, el('span', 'soft', `${author}・${where}`)));
const creditsPage = () => [
  el(
    'section',
    null,
    el('p', 'soft', '首頁和遊戲的圖是用 Blender 做的。模型和材質來自公開的素材庫，都改過姿勢、材質和光線。首頁的靈火是另外寫程式模擬出來的。音效來自公開的樂器錄音和程式合成。'),
    row('setting', '每件素材的網址和授權', button('credits-page', '在瀏覽器看', () => window.app.send('openCredits'))),
  ),
  el('section', null, el('h2', null, 'CC BY 4.0（標示作者）'), creditList(CREDITS.by)),
  el('section', null, el('h2', null, 'CC0（不限用途）'), creditList(CREDITS.free)),
];

/* Drawing */

const headers = {
  usage: () => [
    el('h1', 'brand', '靈火錄'),
    pinButton(),
    iconButton('refresh', '重新整理', () => window.app.send('refresh'), view.state?.quota.asking),
    iconButton('settings', '設定', () => show('settings')),
  ],
  settings: () => [iconButton('back', '返回', () => show('usage')), el('h1', null, '設定'), pinButton()],
  credits: () => [iconButton('back', '返回', () => show('settings')), el('h1', null, '圖片和音效素材'), pinButton()],
};
const pages = { usage: usagePage, settings: settingsPage, credits: creditsPage };

// Draws the menu bar icon again when it would look different.
function renderTray(now, effect) {
  const looks = JSON.stringify([now.used, now.tier, now.level, view.tray]);
  if (looks === trayDrawn) return;
  trayDrawn = looks;
  window.app.send('tray', trayFrames(now, view.tray, effect));
}

// Updates the hero in place, so that its motion goes on. When a step was crossed, the icon plays the
// effect at once and the hero as soon as the window is open.
function renderHero() {
  const isStill = !view.settings.effects || prefersStill.matches;
  document.body.classList.toggle('still', isStill || !view.isOpen);
  hero.node.hidden = page !== 'usage' || !view.state;
  if (!view.state) return;
  const now = status(view.state);
  const effect = shown && effectBetween(shown, now);
  shown = { ...now, tier: now.tier ?? shown?.tier ?? null };
  waiting = effect ?? waiting;
  renderTray(now, isStill ? null : effect);
  hero.update(now, view);
  if (view.isOpen && !isStill && (waiting || !wasOpen)) hero.play(waiting ?? 'open');
  if (view.isOpen && !isStill && waiting && page === 'usage') sound.play(waiting);
  if (view.isOpen) waiting = null;
  wasOpen = view.isOpen;
}

// Replaces only the parts that changed, so that an update does not disturb a click, an open menu or
// the scroll position.
function patch(parent, children) {
  children.forEach((child, i) => {
    const old = parent.children[i];
    if (!old) parent.append(child);
    else if (!old.isEqualNode(child)) old.replaceWith(child);
  });
  while (parent.children.length > children.length) parent.lastElementChild.remove();
  // A switch that was clicked keeps its own state, also when the change was refused.
  for (const box of parent.querySelectorAll('input')) box.checked = box.defaultChecked;
}

// A new loudness can be heard at once.
function renderSound() {
  sound.set(view.settings.sound, view.isOpen);
  if (loudness && loudness !== view.settings.sound) sound.play('stone-3');
  loudness = view.settings.sound;
}

function render() {
  const focused = document.activeElement?.id;
  renderSound();
  renderHero();
  const isGame = page === 'game';
  for (const part of ['header', 'main']) document.querySelector(part).hidden = isGame;
  game.node.hidden = !isGame;
  game.update(view, !view.settings.effects || prefersStill.matches);
  game.setOpen(isGame && view.isOpen);
  if (!isGame) {
    patch(document.querySelector('header'), headers[page]().filter(Boolean));
    patch(document.querySelector('main'), pages[page]().filter(Boolean));
  }
  if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
  window.app.send('resize', document.body.offsetHeight);
}

document.getElementById('hero').append(hero.node);
// The sky goes on behind the header until something scrolls below it.
document.addEventListener('scroll', () => document.body.classList.toggle('scrolled', window.scrollY > 4));
document.body.append(game.node);
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (page !== 'usage') show('usage');
  else window.app.send('hide');
});
window.app.onView((next) => {
  view = next;
  render();
});
window.app.onLive((live) => game.live(live));
window.app.send('ready');
