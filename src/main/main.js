import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, nativeTheme, screen, shell, Tray, utilityProcess } from 'electron';
import { cloudFolders } from '../core/paths.js';
import { loopReader } from './loops.js';
import { loadSettings, saveSettings } from './settings.js';
import { trayTitle, trayTooltip } from './tray-text.js';

const WIDTH = 380;
const GAP = 6; // between the window and the edges of the screen
const REOPEN_GUARD_MS = 300;
const HOME_REACH = 24; // px; a window that is let go this close to its place at the icon goes back there
const LET_GO_MS = 200; // a Mac does not tell when a person lets go of a window: it is when it rests this long
const WORKER_RESTART_MS = 5000;
const TRAY_SETTLES_MS = 500; // a new menu bar icon moves for a moment before it finds its place
const STARTED_AT_LOGIN = '--started-at-login';
const TRAY_FRAME_MS = 1000 / 12;
const CREDITS_PAGE = 'https://github.com/macacacacaca/lingfire/blob/main/CREDITS.md';

const isMac = process.platform === 'darwin';
const here = import.meta.dirname;
const dataDir = path.join(app.getPath('userData'), 'data');
const settingsFile = path.join(dataDir, 'settings.json');

let settings;
let tray;
let iconBounds; // where the tray icon was when the window opened
let window;
let worker;
let state = null; // latest numbers from the worker
let problem = null;
let hiddenAt = 0;
let trayAnimation;
let quitting = false;
let isPinned = false; // the panel stays open while other windows are used
let pageHeight = 600; // what the page needs
let placed = null; // where the program put the window last
let isDragged = false; // by a person, since it was opened
let isMoving = false; // and it may still be in their hand
let isLate = false; // it has to be placed as soon as they let go
let settling;
let isWatching = false; // the game is open and shows new usage at once

const loginItem = { args: [STARTED_AT_LOGIN] };

// Sizes in pixels. A Mac picks between a normal and a sharp picture; Windows uses one of exactly the right size.
function trayLook() {
  const sizes = isMac ? [18, 36] : [Math.round(16 * screen.getPrimaryDisplay().scaleFactor)];
  return { sizes, dark: nativeTheme.shouldUseDarkColorsForSystemIntegratedUI };
}

function sendView() {
  if (window.isDestroyed()) return; // the app is quitting
  window.webContents.send('view', {
    settings,
    state,
    problem,
    isMac,
    isOpen: window.isVisible(),
    isPinned,
    tray: trayLook(),
    version: app.getVersion(),
    openAtLogin: app.isPackaged ? app.getLoginItemSettings(loginItem).openAtLogin : null,
  });
}

// Shows the pictures that the page drew: the frames of an effect, if there is one, and then the icon at rest.
function showTrayFrames(frames) {
  const images = frames.map((pictures) => {
    const image = nativeImage.createEmpty();
    pictures.forEach((dataURL, i) => image.addRepresentation({ scaleFactor: i + 1, dataURL }));
    return image;
  });
  clearInterval(trayAnimation);
  const next = () => {
    if (!tray.isDestroyed()) tray.setImage(images.shift());
    if (tray.isDestroyed() || !images.length) clearInterval(trayAnimation);
  };
  trayAnimation = setInterval(next, TRAY_FRAME_MS);
  next();
}

function update() {
  if (window.isDestroyed()) return;
  tray.setToolTip(trayTooltip(state));
  if (isMac) tray.setTitle(trayTitle(state, settings.trayText), { fontType: 'monospacedDigit' });
  sendView();
}

// Kept for the next start. If that fails, for example on a full disk, it counts until the app ends.
function remember(changes) {
  try {
    settings = saveSettings(settingsFile, settings, changes);
  } catch {
    settings = { ...settings, ...changes };
  }
}

function changeSettings(changes) {
  settings = saveSettings(settingsFile, settings, changes);
  worker.postMessage({ type: 'settings', settings });
  update();
}

// While the game is open, new records are read every second.
function watch(isOn) {
  isWatching = isOn === true;
  worker.postMessage({ type: 'watch', isOn: isWatching });
}

function startWorker() {
  worker = utilityProcess.fork(path.join(here, 'worker.js'), [dataDir, JSON.stringify(settings)], {
    serviceName: 'Lingfire Worker',
  });
  worker.on('message', ({ type, value }) => {
    if (type === 'live') {
      if (!window.isDestroyed()) window.webContents.send('live', value);
      return;
    }
    if (type === 'state') state = value;
    problem = type === 'problem' ? value : null;
    update();
  });
  worker.on('exit', () => {
    if (quitting) return;
    problem = '計算程式意外停止，正在重新啟動';
    update();
    setTimeout(startWorker, WORKER_RESTART_MS);
  });
  if (isWatching) watch(true);
}

const within = (value, from, to) => Math.max(Math.min(value, to), from);

// Next to the tray icon: below it on a Mac, above it with a taskbar at the bottom.
function besideIcon() {
  const icon = iconBounds ?? tray.getBounds();
  const center = { x: Math.round(icon.x + icon.width / 2), y: Math.round(icon.y + icon.height / 2) };
  const { bounds, workArea } = screen.getDisplayNearestPoint(center);
  const height = Math.min(pageHeight, workArea.height - 2 * GAP);
  const isTop = center.y < bounds.y + bounds.height / 2;
  return {
    x: within(center.x - Math.round(WIDTH / 2), workArea.x + GAP, workArea.x + workArea.width - WIDTH - GAP),
    y: isTop ? workArea.y + GAP : workArea.y + workArea.height - height - GAP,
    width: WIDTH,
    height,
  };
}

// Where a person dragged the window to, as far as the screens that are there now allow it.
function atSpot({ x, y }) {
  const { workArea } = screen.getDisplayNearestPoint({ x: x + WIDTH / 2, y });
  const height = Math.min(pageHeight, workArea.height - 2 * GAP);
  return {
    x: within(x, workArea.x, workArea.x + workArea.width - WIDTH),
    y: within(y, workArea.y, workArea.y + workArea.height - height),
    width: WIDTH,
    height,
  };
}

function place() {
  if (isMoving) {
    isLate = true;
    return;
  }
  isLate = false;
  placed = settings.spot ? atSpot(settings.spot) : besideIcon();
  window.setBounds(placed);
}

// Next to the icon it is like every panel there again: a click elsewhere closes it.
function bringBack() {
  if (settings.spot) isPinned = false;
  remember({ spot: null });
  isMoving = false;
  place();
  sendView();
}

// A person has let go of the window. It opens there from now on, and it stays open now, like a panel that
// was torn off on a Mac.
function settle() {
  isMoving = false;
  if (window.isDestroyed()) return;
  const { x, y } = window.getBounds();
  const isNear = (spot, reach) => Math.abs(spot.x - x) <= reach && Math.abs(spot.y - y) <= reach;
  if (isNear(placed, 2)) {
    if (isLate) place();
  } else if (isNear(besideIcon(), HOME_REACH)) {
    bringBack();
  } else {
    remember({ spot: { x, y } });
    [placed, isPinned] = [{ x, y }, true];
    if (isLate) place();
    sendView();
  }
}

function moved() {
  isMoving = true;
  clearTimeout(settling);
  settling = setTimeout(settle, LET_GO_MS);
}

function show(bounds = tray.getBounds()) {
  iconBounds = bounds;
  place();
  window.show();
  window.focus();
  sendView();
  worker.postMessage({ type: 'refresh' });
}

function hide() {
  hiddenAt = Date.now();
  isPinned = false;
  const hadFocus = window.isFocused();
  window.hide();
  if (isMac && hadFocus) app.hide(); // gives the keyboard back to the app that was used before
  sendView();
}

// Clicking the icon while the window is open takes the focus away first, which already hides it.
function toggle(_event, bounds) {
  if (window.isVisible()) hide();
  else if (Date.now() - hiddenAt > REOPEN_GUARD_MS) show(bounds);
}

// Where choosing a folder starts. Windows reports an error when its Documents folder is gone, for example
// because it was moved to a drive that is not there now.
function startFolder() {
  try {
    return settings.syncFolder ?? cloudFolders()[0]?.path ?? app.getPath('documents');
  } catch {
    return undefined;
  }
}

async function chooseSyncFolder() {
  app.focus({ steal: true });
  const { canceled, filePaths } = await dialog.showOpenDialog({
    title: '選擇同步資料夾',
    message: '選一個會同步到雲端的資料夾，每台電腦都選同一個',
    buttonLabel: '用這個資料夾',
    defaultPath: startFolder(),
    properties: ['openDirectory', 'createDirectory'],
  });
  if (!canceled) changeSettings({ syncFolder: filePaths[0] });
  show();
}

// What the window may ask for.
const actions = {
  ready: sendView,
  // Only a new height moves the window: an update must not pull it out of the hand that is dragging it.
  resize(height) {
    if (!Number.isFinite(height) || Math.ceil(height) === pageHeight) return;
    pageHeight = Math.ceil(height);
    place();
  },
  hide,
  tray: showTrayFrames,
  refresh: () => worker.postMessage({ type: 'refresh' }),
  watch,
  pin(isOn) {
    isPinned = isOn === true;
    sendView();
  },
  bringBack,
  chooseSyncFolder,
  saveGame: (game) => remember({ game }), // every few seconds
  changeSettings: (changes) => changeSettings({ ...changes }),
  openAtLogin: (openAtLogin) => {
    app.setLoginItemSettings({ ...loginItem, openAtLogin: openAtLogin === true });
    sendView();
  },
  openCredits: () => shell.openExternal(CREDITS_PAGE),
  quit: () => app.quit(),
};

function createWindow() {
  window = new BrowserWindow({
    width: WIDTH,
    height: 600,
    show: false,
    frame: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    title: '靈火錄 Lingfire',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#191919' : '#ffffff',
    webPreferences: { preload: path.join(here, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  // On Windows, Chromium would otherwise fetch a spelling dictionary from a Google server. Nothing here is typed.
  window.webContents.session.setSpellCheckerLanguages([]);
  if (isMac) {
    window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  }
  window.on('blur', () => isPinned || hide());
  // Only a person causes 'will-move'. 'moved' follows when they let go, on a Mac with every step. Windows
  // moves a window that is still held once more at the end, so nothing may place it before that.
  window.on('will-move', () => {
    clearTimeout(settling);
    [isDragged, isMoving] = [true, true];
    if (isMac) moved();
  });
  window.on('moved', () => isDragged && moved());
  window.on('hide', () => {
    clearTimeout(settling);
    [isDragged, isMoving] = [false, false];
  });
  window.on('system-context-menu', (event) => event.preventDefault()); // Windows: a right click on the top row
  window.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    hide();
  });
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('render-process-gone', () => {
    if (quitting) return;
    watch(false);
    window.reload();
  });
  window.loadFile(path.join(here, '../ui/index.html'));
}

function createTray() {
  tray = new Tray(path.join(here, '../../assets', isMac ? 'tray-mac.png' : 'tray-win.png'));
  const menu = Menu.buildFromTemplate([
    { label: '開啟靈火錄', click: () => show() },
    { label: '重新整理', click: actions.refresh },
    { type: 'separator' },
    { label: '結束', click: actions.quit },
  ]);
  tray.on('click', toggle);
  tray.on('right-click', () => tray.popUpContextMenu(menu));
}

function start() {
  app.dock?.hide();
  Menu.setApplicationMenu(isMac ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }]) : null);
  fs.mkdirSync(dataDir, { recursive: true });
  settings = loadSettings(settingsFile);
  createWindow();
  createTray();
  startWorker();
  ipcMain.on('action', (_event, name, value) => {
    if (Object.hasOwn(actions, name) && !window.isDestroyed()) actions[name](value);
  });
  const readLoop = loopReader(path.join(here, '../ui'));
  ipcMain.handle('loop', (_event, name) => readLoop(name));
  const atLogin = process.argv.includes(STARTED_AT_LOGIN) || (isMac && app.getLoginItemSettings().wasOpenedAtLogin);
  if (!atLogin) window.once('ready-to-show', () => setTimeout(show, TRAY_SETTLES_MS));
  nativeTheme.on('updated', sendView);
  screen.on('display-metrics-changed', () => {
    place();
    sendView();
  });
  app.on('second-instance', () => show());
  app.on('activate', () => show()); // opened again on a Mac, for example because the icon is hidden behind the notch
}

app.setName('Lingfire');
app.on('before-quit', () => (quitting = true));
if (app.requestSingleInstanceLock()) app.whenReady().then(start);
else app.quit();
