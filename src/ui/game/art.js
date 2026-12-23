// The pictures made in Blender (see CREDITS.md). A realm's pictures are loaded when it is near, and here
// they are only copied, faded into each other and moved. While one is missing, the game paints the same thing by itself.
import { closeLoop, loadLoop } from '../loops.js';
import { ART } from './art-list.js';
import { clamp, easeInOut, easeOut, glow, layer, wave } from './paint.js';

export async function sheetOf(url) {
  const image = new Image();
  image.src = url;
  await image.decode();
  return createImageBitmap(image);
}

// By kind of picture: where the game's 0,0 lies in it, in px of the panel, and how many seconds its loop takes.
const KINDS = {
  figure: { middle: [90, 160], seconds: 5 },
  monster: { middle: [75, 75], seconds: 3 },
  boss: { middle: [190, 150], seconds: 5 },
};
const LAYERS = ['sky', 'far', 'mid', 'ground', 'near'];
const KEEP = 160 * 2 ** 20; // bytes: two realms, a boss and some monsters

const pictures = new Map(); // name -> a picture or a loop, the last used at the end
const loading = new Map();
const mixers = new Map(); // name -> the layer on which a loop is put together
const bytesOf = ({ width, height, count = 1 }) => width * height * count * 4;
const close = (picture) => (picture.frames ? closeLoop(picture) : picture.close());
function load(name) {
  if (!ART[name]) return null;
  if (!loading.has(name)) {
    const still = !ART[name].size;
    const promise = (still ? sheetOf(new URL(`./art/${name}.webp`, import.meta.url)) : loadLoop(name)).then((picture) => {
      if (loading.get(name) !== promise) { // the game was closed meanwhile
        close(picture);
        return;
      }
      pictures.set(name, picture);
      let bytes = 0;
      for (const one of pictures.values()) bytes += bytesOf(one);
      for (const [old, one] of pictures) {
        if (bytes <= KEEP) break;
        bytes -= bytesOf(one);
        if (one.frames) closeLoop(one); // a still picture may be in use as part of a place
        pictures.delete(old);
        mixers.delete(old);
        loading.delete(old);
      }
    }, () => loading.get(name) === promise && loading.delete(name));
    loading.set(name, promise);
  }
  return loading.get(name);
}
export const loadRealm = (realm) => Promise.all(['swords', ...LAYERS.map((part) => `place-${realm}-${part}`), `figure-${realm}`, `monster-${realm}`].map(load));
export const loadMonster = (index) => load(`monster-${index}`);
export const loadBoss = (realm) => load(`boss-${realm}`);
export function hasArt(name) {
  const picture = pictures.get(name);
  if (!picture) return false;
  pictures.delete(name);
  pictures.set(name, picture);
  return true;
}

// Gives the memory back when the game has been closed for a while.
export function releaseArt() {
  for (const picture of pictures.values()) close(picture);
  pictures.clear();
  loading.clear();
  mixers.clear();
}

// One layer of a place, as scene.js knows it. The picture reaches past the panel on both sides.
export function artLayer(realm, part) {
  const name = `place-${realm}-${part}`;
  return hasArt(name) && { canvas: pictures.get(name), left: -14, top: 0, width: 408, height: 548 };
}

// Two neighboring pictures of a loop are mixed on a layer of their own, so that edges do not flicker.
function mixed(name, kind, time) {
  const { width, height, count, frames } = pictures.get(name);
  // The layer has the size of the pictures themselves, so that they are made larger only once.
  if (!mixers.has(name)) mixers.set(name, layer(width, height, 1));
  const { canvas, ctx } = mixers.get(name);
  const at = (((time / KINDS[kind].seconds) % 1) + 1) % 1 * count;
  const first = Math.floor(at) % count;
  const part = at % 1;
  const pick = (i, opacity) => {
    ctx.globalAlpha = opacity;
    ctx.drawImage(frames[i], 0, 0);
  };
  ctx.globalCompositeOperation = 'copy';
  pick(first, 1 - part);
  ctx.globalCompositeOperation = 'lighter';
  if (part > 0.02) pick((first + 1) % count, part);
  return canvas;
}
// light 0..1: lit up as a whole, for example when it is hit
export function drawArt(ctx, name, time, light = 0) {
  const kind = name.split('-')[0];
  const { size: [w, h], from } = ART[name];
  const { middle } = KINDS[kind];
  const canvas = mixed(name, kind, time);
  const show = () => ctx.drawImage(canvas, from[0] - middle[0], from[1] - middle[1], w, h);
  show();
  if (light < 0.02) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha *= clamp(light);
  show();
  ctx.restore();
}

// One flying sword around 0,0, its tip up. All ten lie side by side in one file, 200 x 520 px each.
export function drawSwordArt(ctx, realm) {
  ctx.imageSmoothingQuality = 'medium'; // they are much larger than they are shown, for the great sword of the special attack
  ctx.drawImage(pictures.get('swords'), realm * 200, 0, 200, 520, -10, -27, 20, 52);
}

// Uses the picture of an enemy, and `painted` when there is none. While the picture is on its way, there is nothing to see.
export function withPicture(type, index, painted) {
  const name = `${type}-${index}`;
  return {
    ...painted,
    get cores() { return (hasArt(name) && ART[name].cores) || painted.cores; },
    draw(ctx, state) {
      if (hasArt(name)) (type === 'boss' ? drawBoss : drawMonster)(ctx, name, index, state);
      else if (!loading.has(name)) painted.draw(ctx, state);
    },
  };
}
function drawMonster(ctx, name, index, { time, hurt = 0 }) {
  hurt = clamp(hurt);
  ctx.save();
  ctx.translate(0, wave(time, 4.6, index * 0.13) * 2.6 - hurt * 13);
  ctx.scale(1 + hurt * 0.13, 1 - hurt * 0.2);
  drawArt(ctx, name, time, hurt * 0.8);
  ctx.restore();
}
// It sways, draws back before a strike and lunges; its eyes burn brighter the closer the strike and the greater the rage.
function drawBoss(ctx, name, index, { time, hurt = 0, windup = 0, rage = 0, colors }) {
  [hurt, windup, rage] = [hurt, windup, rage].map((v) => clamp(v));
  const sway = (seconds, phase) => wave(time, seconds, phase) * (1 - rage) + wave(time, seconds * 0.45, phase) * rage;
  const back = easeInOut(windup / 0.8);
  const lunge = easeOut((windup - 0.8) / 0.2);
  ctx.save();
  ctx.translate(Math.sin(time * 47) * 3.5 * hurt, 3 * sway(5.2, 0.2) - 7 * back + 17 * lunge - 6 * hurt);
  const size = 1 + 0.008 * sway(4.4, 0) - 0.06 * back + 0.12 * lunge - 0.03 * hurt;
  ctx.scale(size, size);
  drawArt(ctx, name, time * (1 + rage * 0.6), hurt * 0.7 + rage * 0.08 * (1 + wave(time, 0.9)));
  const burn = clamp(0.25 + rage * 0.35 + back * 0.6 + hurt * 0.3);
  ctx.globalCompositeOperation = 'lighter';
  for (const [x, y, radius] of ART[name].eyes ?? []) glow(ctx, x, y, radius * (2.2 + burn * 2.4), colors.enemy, burn);
  ctx.restore();
}
