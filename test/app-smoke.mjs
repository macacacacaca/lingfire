// Starts the real app with an empty home folder and uses it like a person would: npm run test:app
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app, BrowserWindow, dialog, screen, session, Tray } from 'electron';
import { ensureDevice } from '../src/core/device.js';
import { openStore } from '../src/core/store.js';
import { sync } from '../src/core/sync.js';
import { line, record } from './helpers.js';
import { dragMouse } from './mouse.js';

const TIME_LIMIT_MS = 120_000; // a slow test machine takes longer than a desk
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'lingfire-app-'));
const cloud = path.join(sandbox, 'cloud');
const transcripts = path.join(sandbox, '.claude', 'projects', 'project');

function finish(error) {
  console.log(error ? `FAILED: ${error.stack ?? error}` : 'The app works.');
  app.exit(error ? 1 : 0);
}
app.on('quit', () => {
  try {
    fs.rmSync(sandbox, { recursive: true, force: true });
  } catch {
    // Windows still holds a lock file at this point. The folder is in the system's temporary folder.
  }
});
process.on('uncaughtException', finish);
process.on('unhandledRejection', finish);
setTimeout(() => finish('took too long'), TIME_LIMIT_MS);

// Everything the app reads or writes goes to the sandbox. Set before the app's modules load.
const folders = { HOME: '', USERPROFILE: '', APPDATA: 'Roaming', LOCALAPPDATA: 'Local', CLAUDE_CONFIG_DIR: '.claude' };
for (const [name, folder] of Object.entries(folders)) process.env[name] = path.join(sandbox, folder);
process.env.PATH = process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32') : '/usr/bin:/bin'; // no Claude Code
app.setPath('userData', path.join(sandbox, 'app'));
app.commandLine.appendSwitch('force-prefers-no-reduced-motion'); // the test expects the effects, whatever this computer is set to
app.commandLine.appendSwitch('mute-audio'); // it counts the sounds, nobody has to hear them

fs.mkdirSync(transcripts, { recursive: true });
fs.writeFileSync(path.join(transcripts, 'a.jsonl'), `${line({ at: new Date().toISOString() })}\n`);

// Another computer has already synced one request.
fs.mkdirSync(cloud);
const otherStore = openStore(path.join(sandbox, 'other.db'));
otherStore.add(record({ id: 'fromTheOtherOne_', ts: Date.now(), input: 1_000_000 }));
sync(otherStore, cloud, { ...ensureDevice(otherStore, 'other hardware'), name: 'Other computer' });
otherStore.close();
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [cloud] });

let tray;
const icons = [];
const { on, setImage } = Tray.prototype;
Tray.prototype.on = function (...args) {
  tray = this;
  return on.apply(this, args);
};
Tray.prototype.setImage = function (image) {
  icons.push(image);
  return setImage.call(this, image);
};

async function eventually(what, test) {
  for (let i = 0; i < 100; i += 1) {
    if (await test()) return;
    await new Promise((done) => setTimeout(done, 100));
  }
  assert.fail(`expected: ${what}`);
}
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

// The app must work without the internet: it only reads files, and Claude Code itself looks up the plan limits.
const requested = [];
app.whenReady().then(() =>
  session.defaultSession.webRequest.onBeforeRequest(({ url }, decide) => {
    if (!url.startsWith('file:') && !url.startsWith('devtools:')) requested.push(url);
    decide({});
  }),
);

async function run() {
  await eventually('a window', () => BrowserWindow.getAllWindows().length === 1);
  const [window] = BrowserWindow.getAllWindows();
  const page = (code) => window.webContents.executeJavaScript(code);
  const text = () => page('document.body.innerText');
  const click = (id) => page(`document.getElementById('${id}').click()`);
  const clickTray = () => tray.emit('click', {}, tray.getBounds());

  // Another program may take the focus at any moment. Only the test itself clicks elsewhere.
  const { emit } = window;
  window.emit = (name, ...args) => name !== 'blur' && emit.call(window, name, ...args);
  const clickElsewhere = () => emit.call(window, 'blur');

  // Shows the last view again, with other plan limits than the real ones.
  let lastView;
  const { send } = window.webContents;
  window.webContents.send = (channel, view) => {
    lastView = view;
    send.call(window.webContents, channel, view);
  };
  const showLimit = (percent, minutesLeft) => {
    const limit = { kind: 'weekly_all', group: 'weekly', percent, severity: 'normal', resetsAt: Date.now() + minutesLeft * 60_000 };
    const quota = { ...lastView.state.quota, limits: [{ ...limit, model: null, surface: null, used: null }], problem: null };
    window.webContents.send('view', { ...lastView, state: { ...lastView.state, quota } });
  };

  await eventually('the window opens by itself when a person starts the app', () => window.isVisible());
  await eventually('totals', () => page(`document.querySelector('#period-today')?.innerText.includes('4,330')`));
  await eventually('a drawn icon', () => icons.length > 0);
  assert.ok(icons.at(-1).getSize().width >= 16 && icons.at(-1).toBitmap().some((byte) => byte > 0), 'the icon is not empty');
  await click('period-today');
  await eventually('details per model', async () => (await text()).includes('Opus 5.6'));

  showLimit(40, 60);
  await eventually('the plan limit', async () => (await text()).includes('已用 40%'));
  await page(`window.tokens = document.querySelector('#period-today')`);
  icons.length = 0;
  showLimit(60, 60);
  await eventually('the icon plays an effect at a new step', () => icons.length > 10);
  assert.ok(await page(`window.tokens.isConnected`), 'an update leaves the parts alone that did not change');
  showLimit(60, -1);
  await eventually('no old percentage after a reset', async () => /已重置/.test(await text()) && !/60%/.test(await text()));
  await eventually('a window as tall as its content, or as the screen allows', async () => {
    const room = screen.getDisplayMatching(window.getBounds()).workArea.height - 12;
    return window.getBounds().height === Math.min(await page('document.body.offsetHeight'), room);
  });

  clickElsewhere();
  await eventually('clicking elsewhere closes the window', () => !window.isVisible());
  clickTray();
  assert.equal(window.isVisible(), false, 'a click on the icon that already closed the window must not open it again');
  await pause(400);
  clickTray();
  await eventually('clicking the icon opens the window', () => window.isVisible());
  clickTray();
  await eventually('clicking the icon again closes the window', () => !window.isVisible());
  window.close();
  assert.equal(window.isDestroyed(), false, 'closing only hides the window');

  // The top row moves the window. It stays where it was put, open and also for the next time.
  const settingsFile = path.join(sandbox, 'app', 'data', 'settings.json');
  const settings = () => (fs.existsSync(settingsFile) ? JSON.parse(fs.readFileSync(settingsFile, 'utf8')) : {});
  await pause(400);
  clickTray();
  await eventually('an open window', () => window.isVisible());
  const home = window.getBounds();
  const { workArea } = screen.getDisplayMatching(home);
  const below = workArea.y + workArea.height - home.y - home.height; // a panel that fills a small screen cannot go down
  const [dx, dy] = [-220, home.y > 200 ? -90 : Math.min(90, below)];
  const isAt = (x, y, reach = 0) => Math.abs(window.getBounds().x - x) <= reach && Math.abs(window.getBounds().y - y) <= reach;
  const drag = async (x, y) => {
    const { x: left, y: top } = window.getBounds();
    if (process.env.CI) {
      let isDragged = false;
      window.once('will-move', () => (isDragged = true));
      await dragMouse({ x: left + 150, y: top + 20 }, { x: left + 150 + x, y: top + 20 + y });
      if (isDragged) return;
      assert.notEqual(process.platform, 'win32', 'the mouse can drag the window');
      console.log('This Mac lets no program use its mouse.');
    }
    // At a desk the real mouse belongs to a person, so the test only reports what a drag would.
    window.emit('will-move', {}, {});
    window.setPosition(left + x, top + y);
    window.emit('moved');
  };
  const region = (selector) => page(`getComputedStyle(document.querySelector('${selector}')).webkitAppRegion`);
  assert.deepEqual([await region('header'), await region('#button-settings'), await region('.game-top'), await region('#pin-game')], ['drag', 'no-drag', 'drag', 'no-drag']);
  await drag(dx, dy);
  await eventually('a window that was dragged', () => settings().spot && isAt(home.x + dx, home.y + dy, 60)); // a slow computer lets the mouse go ahead at first
  const { spot } = settings();
  await eventually('a pinned window', () => page(`Boolean(document.getElementById('button-pin'))`));
  clickElsewhere();
  await click('button-settings');
  await eventually('the settings page', async () => (await text()).includes('移回圖示旁'));
  await pause(300);
  assert.ok(window.isVisible() && isAt(spot.x, spot.y), 'a window that was put somewhere stays there, open and with another height');
  clickTray();
  await pause(400);
  clickTray();
  await eventually('the same place the next time', () => window.isVisible() && isAt(spot.x, spot.y));
  assert.equal(await page(`Boolean(document.getElementById('button-pin'))`), false, 'opened again, it closes like always');
  await click('bring-back');
  await eventually('the window next to the icon again', () => settings().spot === null && isAt(home.x, window.getBounds().y) && !isAt(spot.x, spot.y, 40));
  await click('button-back');
  await eventually('the first place', () => isAt(home.x, home.y));
  window.emit('will-move', {}, {});
  window.setPosition(home.x + dx, home.y + dy);
  await click('button-settings');
  await pause(100);
  assert.ok(isAt(home.x + dx, home.y + dy), 'another page does not pull the window out of the hand');
  window.emit('moved');
  await eventually('its new height as soon as it rests', () => settings().spot && window.getBounds().height !== home.height && isAt(home.x + dx, home.y + dy));
  await click('bring-back');
  await click('button-back');
  await eventually('the first place again', () => settings().spot === null && isAt(home.x, home.y));
  await drag(9, 7);
  await pause(500);
  assert.ok(settings().spot === null && isAt(home.x, home.y), 'a small slip of the mouse moves nothing');
  clickElsewhere();
  await eventually('a closed window', () => !window.isVisible());

  await click('open-sync');
  await click('choose');
  await eventually('the other computer', async () => (await text()).includes('Other computer'));
  await click('button-back');
  await eventually('usage from both computers', () => page(`document.querySelector('#period-today').innerText.includes('100.4 萬')`));
  await click('open-sync');
  window.webContents.send('view', { ...lastView, state: null, problem: 'a broken file' });
  await eventually('a way to turn sync off, also without numbers', () => page(`Boolean(document.getElementById('stop'))`));
  await click('stop');
  await click('button-back');
  await eventually('only this computer again', () => page(`document.querySelector('#period-today').innerText.includes('4,330')`));
  assert.equal(settings().syncFolder, null);

  await click('button-settings');
  await page(`{ const s = document.getElementById('weekStart'); s.selectedIndex = 1; s.dispatchEvent(new Event('change')); }`);
  await eventually('a saved setting', () => settings().weekStart === 0);
  await click('button-back');
  if (!window.isVisible()) clickTray();

  // The game: tokens that are used now arrive in it, a beaten boss is remembered, and a closed game rests.
  await page(`window.sounds = 0; { const { start } = AudioBufferSourceNode.prototype; AudioBufferSourceNode.prototype.start = function (...args) { window.sounds += 1; return start.apply(this, args); }; } 0`);
  const sounds = () => page('window.sounds');
  const game = (selector) => page(`document.querySelector('#game ${selector}').innerText`);
  await click('open-game');
  await eventually('the sound of a drawn sword', async () => {
    await pause(300);
    if ((await sounds()) > 0) return true;
    await click('close-game'); // a slow computer has the sounds ready too late for the first time
    return click('open-game');
  });
  await eventually('an introduction', async () => (await game('.game-card')).includes('不會多用 token'));
  await page(`document.querySelector('.game-buttons button').click()`);
  await eventually('the usage so far, worth six times its tokens', async () => (await game('.game-count')).includes('25,980'));
  assert.equal(window.getBounds().height, 548, 'the game is not taller than the usual panel');
  fs.appendFileSync(path.join(transcripts, 'a.jsonl'), `${line({ id: 'msg_game', at: new Date().toISOString(), model: 'claude-fable-5-2', effort: 'max', usage: { input_tokens: 5_000_000, output_tokens: 0 } })}\n`);
  await eventually('new usage arrives while someone watches', async () => /80,\d{3},\d{3}/.test(await game('.game-count')));
  assert.match(await game('.game-stone'), /極品靈石・16 倍\s*Fable 5\.2・max/);
  await eventually('a full realm', async () => (await game('.game-act')).includes('築基'));
  await click('game-act');
  const press = () => ['keyDown', 'keyUp'].forEach((type) => window.webContents.sendInputEvent({ type, keyCode: 'Space' }));
  await eventually('a boss', async () => (await game('.game-boss')) !== '');
  const calm = await sounds();
  for (let i = 0; i < 90 && settings().game.realm === 0; i += 1) {
    press();
    if (!(await page(`document.getElementById('game-act').disabled`))) await click('game-act');
    await pause(200);
  }
  await eventually('the next realm', async () => settings().game.realm === 1 && (await game('.game-realm')).includes('築基'));
  const heard = (await sounds()) - calm;
  assert.ok(heard > 10, `a fight can be heard, not only ${heard} sounds`);
  await click('sound-game');
  await eventually('a game without sounds', () => settings().sound === 'off');
  await pause(300);
  const before = await sounds();
  for (let i = 0; i < 5; i += 1) await pause(120).then(press);
  assert.equal(await sounds(), before, 'it is silent when it is turned off');
  await click('sound-game');
  await eventually('the same loudness as before, and a sound that shows it', async () => settings().sound === 'medium' && (await sounds()) > before);
  await click('pin-game');
  clickElsewhere();
  await pause(300);
  assert.ok(window.isVisible(), 'a pinned game stays open');
  await click('pin-game');
  await pause(100);
  clickElsewhere();
  await eventually('a closed game', () => !window.isVisible());
  const drawn = () => page(`new Promise((done) => { let n = 0; const { drawImage } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.drawImage = function (...args) { n += 1; return drawImage.apply(this, args); };
    setTimeout(() => { CanvasRenderingContext2D.prototype.drawImage = drawImage; done(n); }, 500); })`);
  const atTheEnd = await sounds();
  assert.equal(await drawn(), 0, 'a closed game draws nothing');
  assert.equal(await sounds(), atTheEnd, 'and it is silent');
  assert.deepEqual(requested, [], 'nothing goes to the internet');
  if (process.platform === 'win32') assert.deepEqual(session.defaultSession.getSpellCheckerLanguages(), [], 'no spelling dictionary is fetched');
}

await import('../src/main/main.js');
app.whenReady().then(run).then(() => finish(), finish); // not awaited: the app gets ready only after this file has loaded
