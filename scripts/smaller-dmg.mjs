// Packs the finished disk images again with the strongest compression that macOS knows (LZMA, macOS 10.15 or later).
// electron-builder cannot do it by itself. It makes the download about a quarter smaller.
import { execFile } from 'node:child_process';
import { rename, rm } from 'node:fs/promises';
import { promisify } from 'node:util';

const run = promisify(execFile);

export default async function smallerDmg({ artifactPaths }) {
  await Promise.all(artifactPaths.filter((file) => file.endsWith('.dmg')).map(async (file) => {
    const small = file.replace(/\.dmg$/, '-small.dmg');
    await rm(small, { force: true });
    await run('hdiutil', ['convert', file, '-format', 'ULMO', '-o', small, '-quiet']);
    await rename(small, file);
  }));
  return [];
}
