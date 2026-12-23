// Drags something with the real mouse of this computer, from one place of the screen to another.
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';

const STEPS = 20;

const windowsMouse = (from, to) => `
Add-Type -Namespace Test -Name Mouse -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y); [DllImport("user32.dll")] public static extern void mouse_event(uint what, int x, int y, uint data, System.UIntPtr extra);'
[Test.Mouse]::SetCursorPos(${from.x}, ${from.y}); Start-Sleep -Milliseconds 200
[Test.Mouse]::mouse_event(2, 0, 0, 0, [System.UIntPtr]::Zero); Start-Sleep -Milliseconds 200
foreach ($i in 1..${STEPS}) { [Test.Mouse]::SetCursorPos(${from.x} + (${to.x - from.x}) * $i / ${STEPS}, ${from.y} + (${to.y - from.y}) * $i / ${STEPS}); Start-Sleep -Milliseconds 20 }
Start-Sleep -Milliseconds 200; [Test.Mouse]::mouse_event(4, 0, 0, 0, [System.UIntPtr]::Zero)`;

const macMouse = (from, to) => `
ObjC.import('CoreGraphics');
const post = (type, x, y) => $.CGEventPost(0, $.CGEventCreateMouseEvent($(), type, { x, y }, 0));
post(5, ${from.x}, ${from.y}); delay(0.2); post(1, ${from.x}, ${from.y}); delay(0.2);
for (let i = 1; i <= ${STEPS}; i += 1) { post(6, ${from.x} + (${to.x - from.x}) * i / ${STEPS}, ${from.y} + (${to.y - from.y}) * i / ${STEPS}); delay(0.02); }
delay(0.2); post(2, ${to.x}, ${to.y});`;

const run = promisify(execFile);

// Windows PowerShell cannot use the modules of PowerShell 7, which a test that was started from there inherits.
const withoutModules = () => Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toUpperCase() !== 'PSMODULEPATH'));

export async function dragMouse(from, to) {
  if (process.platform === 'win32') {
    const powershell = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const script = Buffer.from(windowsMouse(from, to), 'utf16le').toString('base64');
    await run(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', script], { env: withoutModules(), windowsHide: true });
  } else {
    await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', macMouse(from, to)]);
  }
}
