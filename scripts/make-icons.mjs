// Writes the files of the menu bar icon: npm run icons
// The app draws this icon itself; the files are only shown for the first moment after the start.
import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow } from 'electron';

const root = path.join(import.meta.dirname, '..');
const TRAY_FILES = { 'tray-mac.png': 18, 'tray-mac@2x.png': 36, 'tray-win.png': 16, 'tray-win@1.25x.png': 20, 'tray-win@1.5x.png': 24, 'tray-win@2x.png': 32 };

function save(file, dataURL) {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), Buffer.from(dataURL.split(',')[1], 'base64'));
  console.log(file);
}

async function run() {
  const window = new BrowserWindow({ show: false });
  await window.loadFile(path.join(import.meta.dirname, 'icons.html'));
  const page = (code) => window.webContents.executeJavaScript(code);
  const pictures = await page(`drawTray(${JSON.stringify(Object.values(TRAY_FILES))})`);
  Object.keys(TRAY_FILES).forEach((name, i) => save(`assets/${name}`, pictures[i]));
}

app.dock?.hide();
app.whenReady().then(run).then(() => app.exit(0), (error) => {
  console.error(error);
  app.exit(1);
});
