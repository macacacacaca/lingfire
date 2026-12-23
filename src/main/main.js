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

// Puts the window next to the tray icon: below it on a Mac, above it with a taskbar at the bottom.
function place(height = window.getBounds().height) {
  const icon = iconBounds ?? tray.getBounds();
  const center = { x: Math.round(icon.x + icon.width / 2), y: Math.round(icon.y + icon.height / 2) };
  const { bounds, workArea } = screen.getDisplayNearestPoint(center);
  const fitted = Math.min(height, workArea.height - 2 * GAP);
  const left = workArea.x + GAP;
  const right = workArea.x + workArea.width - WIDTH - GAP;
  const isTop = center.y < bounds.y + bounds.height / 2;
  window.setBounds({
    x: Math.min(Math.max(center.x - Math.round(WIDTH / 2), left), right),
    y: isTop ? workArea.y + GAP : workArea.y + workArea.height - fitted - GAP,
    width: WIDTH,
    height: fitted,
  });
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
  resize: (height) => Number.isFinite(height) && place(Math.ceil(height)),
  hide,
  tray: showTrayFrames,
  refresh: () => worker.postMessage({ type: 'refresh' }),
  watch,
  pin: (isOn) => (isPinned = isOn === true),
  chooseSyncFolder,
  // The game saves itself every few seconds. If that fails, for example on a full disk, the next time may work.
  saveGame(game) {
    try {
      settings = saveSettings(settingsFile, settings, { game });
    } catch {
      settings = { ...settings, game };
    }
  },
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
  screen.on('display-metrics-changed', sendView);
  app.on('second-instance', () => show());
  app.on('activate', () => show()); // opened again on a Mac, for example because the icon is hidden behind the notch
}

app.setName('Lingfire');
app.on('before-quit', () => (quitting = true));
if (app.requestSingleInstanceLock()) app.whenReady().then(start);
else app.quit();
