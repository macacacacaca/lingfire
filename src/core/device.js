import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function hardwareId() {
  const run = (file, args, pattern) =>
    pattern.exec(execFileSync(file, args, { encoding: 'utf8', timeout: 5000, windowsHide: true }))?.[1];
  try {
    if (process.platform === 'darwin') {
      return run('/usr/sbin/ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice'], /"IOPlatformUUID" = "([^"]+)"/);
    }
    if (process.platform === 'win32') {
      const reg = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'reg.exe');
      return run(reg, ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'], /REG_SZ\s+(\S+)/);
    }
    return fs.readFileSync('/etc/machine-id', 'utf8').trim();
  } catch {
    return undefined;
  }
}

// This computer's sync ID. A database that was copied to another computer gets a new ID there,
// so the two never write to the same sync folder.
export function ensureDevice(store, hardware = hardwareId() ?? os.hostname()) {
  const machine = crypto.hash('sha256', hardware, 'base64url').slice(0, 16);
  if (store.meta('machine') !== machine) {
    store.transaction(() => {
      store.setMeta('machine', machine);
      store.setMeta('deviceId', crypto.randomUUID());
    });
  }
  return {
    id: store.meta('deviceId'),
    name: os.hostname().replace(/\.(local|lan|home)$/i, ''),
    platform: process.platform,
  };
}
