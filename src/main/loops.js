// The moving pictures of the page. The page asks for one by its name and gets the bytes; nothing else can be read this way.
import fs from 'node:fs';
import path from 'node:path';

const FOLDERS = ['game/art', 'game/stones', 'fire'];

export function loopReader(ui) {
  const files = new Map(); // every loop that is there when the app starts
  for (const folder of FOLDERS) {
    let names = [];
    try {
      names = fs.readdirSync(path.join(ui, folder));
    } catch {
      // Without its folder, the page paints the same things by itself.
    }
    for (const file of names) if (path.extname(file) === '.avif') files.set(path.basename(file, '.avif'), path.join(ui, folder, file));
  }
  return async (name) => (files.has(name) ? fs.promises.readFile(files.get(name)).catch(() => null) : null);
}
