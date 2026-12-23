// The moving pictures and the sounds of the page. The page asks for one by its name and gets the bytes; nothing else can be read this way.
import fs from 'node:fs';
import path from 'node:path';

const FOLDERS = ['game/art', 'game/stones', 'fire', 'sounds'];

export function loopReader(ui) {
  const files = new Map(); // everything that is there when the app starts: a picture by its name, a sound as sounds/name
  for (const folder of FOLDERS) {
    let names = [];
    try {
      names = fs.readdirSync(path.join(ui, folder));
    } catch {
      // Without its folder, the page paints the same things by itself, or is silent.
    }
    for (const file of names) {
      const { name, ext } = path.parse(file);
      if (ext === '.avif') files.set(name, path.join(ui, folder, file));
      if (ext === '.ogg') files.set(`sounds/${name}`, path.join(ui, folder, file));
    }
  }
  return async (name) => (files.has(name) ? fs.promises.readFile(files.get(name)).catch(() => null) : null);
}
