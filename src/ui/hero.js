// The big picture at the top of the panel: a flame in a vessel. The flame is what is left of the plan, the vessel is today's level.
// The vessels and the scene come from Blender, the flames from a gas simulation of our own. The scene and every vessel exist twice: in the light of the night, and lit by nothing but
// the fire, in white. That second one gets the color of the tier and flickers. The flames are gray and get their colors here too:
// every flame is made of shapes one inside the other, and from the cool veil outside to the white heart the hue changes with them.
import { FLAMES, VESSELS } from './fire/list.js';
import { fullCount, limitName, resetText, shortCount, usd } from './format.js';
import { sheetOf } from './game/art.js';
import { loadLoop } from './loops.js';
import { LEVELS, TIERS } from './tiers.js';

const [WIDTH, HEIGHT] = [380, 250];
const SHARP = 2; // pixels per point
const FOOT = [298, 222]; // where the vessels stand
const VESSEL = { width: 180, height: 210, foot: [90, 200] };
const IDLE_FRAME_MS = 40; // the flame moves at 25 frames a second, and at full speed during an effect
const KEEP_MS = 60_000; // how long the flames stay in memory after the window was closed
const PATIENCE_MS = 1500; // how long an effect waits for its pictures
// The colors of the fire for every tier: veil, outer shape, body, inner shape, heart. The last one is smoke.
const FIRE = [
  ['#3a22c9', '#2b55ff', '#25a5ff', '#8fe9ff', '#fbffff'],
  ['#0b4fa0', '#0a9aa8', '#1fdcae', '#a4fbd6', '#fbfff8'],
  ['#a3261a', '#e8620f', '#ffae22', '#ffe68a', '#fffdf2'],
  ['#8a1042', '#dd3522', '#ff8226', '#ffcb74', '#fffaf0'],
  ['#5d1173', '#c01a5a', '#fb4a45', '#ffa585', '#fff6f0'],
  ['#44444a', '#77777e', '#99999f', '#bbbbc0', '#dddde0'],
];
const DEAD = 5; // the tier in which the fire is out
const SPIRITS = [0, 0, 0, 1, 1, 2, 2, 3]; // how many small flames circle around the large one at every level

// In px. The last flame stays large enough to be seen.
const LAST = 0.04;
const flameHeight = (left) => (left < LAST ? 53 * (Math.max(0, left) / LAST) ** 0.45 : 49 + 104 * left);
const brightness = (left) => (left > 0 ? 0.45 + 0.55 * Math.min(1, left) ** 0.6 : 0);

/* Effects: how long they last, and how the height of the flame moves. Each step is [part of the time, height]. */

const NO_LIMIT = { none: '目前沒有方案額度可以顯示', asking: '正在查詢方案用量…', unknown: '還沒有方案用量' };

const LEVEL_MS = [800, 900, 900, 900, 1000, 1500, 1500, 2500];
const DURATIONS = { change: 700, open: 600, tier: 900, empty: 1500, refill: 2000 };
const HEIGHTS = {
  change: (from, to) => [[0, from], [1, to]],
  open: (_, to) => [[0, to * 0.45], [0.55, to * 1.07], [1, to]],
  tier: (from, to) => [[0, from], [0.2, from * 1.03], [0.75, to * 0.93], [1, to]],
  level: (_, to) => [[0, to], [0.24, to * 0.2], [0.34, to * 0.2], [0.58, to * 1.14], [0.76, to * 0.96], [1, to]],
  empty: (from) => [[0, from], [0.2, 0.025], [0.32, 0.055], [0.44, 0.015], [0.54, 0.035], [0.66, 0], [1, 0]],
  refill: (_, to) => [[0, 0], [0.32, 0], [0.36, 0.03], [0.54, to * 1.06], [0.7, to * 0.94], [0.84, to * 1.02], [1, to]],
};
// When the new color takes over, as parts of the effect.
const COLOR_CHANGES = { change: [0, 1], tier: [0.05, 0.8], empty: [0.5, 0.95], refill: [0.28, 0.34] };
const SWAP = 0.32; // when the new vessel takes the place of the old one
// How a new vessel springs up: [part of the time, width, height].
const RISE = [[0, 1.1, 0.6], [0.45, 0.96, 1.1], [0.72, 1.02, 0.98], [1, 1, 1]];

const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
const smooth = (t) => clamp(t) ** 2 * (3 - 2 * clamp(t));
const easeOut = (t) => 1 - (1 - clamp(t)) ** 3;
const between = (low, high) => low + Math.random() * (high - low);

// The value at a time between 0 and 1. Steps are [time, value, ...more values].
function along(steps, time, value = 1) {
  const next = Math.max(1, steps.findIndex(([at]) => at >= time));
  const [a, b] = time >= 1 ? [steps.at(-1), steps.at(-1)] : steps.slice(next - 1, next + 1);
  return a[value] + (b[value] - a[value]) * smooth((time - a[0]) / (b[0] - a[0] || 1));
}

const isStill = () => document.body.classList.contains('still');
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function box(parent, className, content = '') {
  const node = parent.appendChild(document.createElement('div'));
  node.className = className;
  node.textContent = content;
  return node;
}

function sheet(width, height, options) {
  const canvas = new OffscreenCanvas(width, height);
  return { canvas, ctx: canvas.getContext('2d', options) };
}

/* Colors on gray pictures */

// The color for each of the 256 grays, from the edge of the flame to its core.
function rampOf(colors) {
  const { ctx } = sheet(256, 1);
  const gradient = ctx.createLinearGradient(0, 0, 256, 0);
  colors.forEach((color, i) => gradient.addColorStop(i / (colors.length - 1), color));
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 256, 1);
  return ctx.getImageData(0, 0, 256, 1).data;
}

// A gray loop in the colors of a ramp, and how much light each of its pictures gives: 1 on average.
async function colored({ frames }, ramp) {
  const { canvas, ctx } = sheet(frames[0].width, frames[0].height, { willReadFrequently: true });
  const [pictures, lights] = [[], []];
  let began = performance.now();
  for (const frame of frames) {
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(frame, 0, 0);
    frame.close();
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const { data } = image;
    let light = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (!data[i + 3]) continue;
      const gray = data[i] * 4;
      light += (80 + data[i]) * data[i + 3];
      [data[i], data[i + 1], data[i + 2]] = [ramp[gray], ramp[gray + 1], ramp[gray + 2]];
    }
    pictures.push(await createImageBitmap(image));
    lights.push(light);
    if (performance.now() - began > 8) { // the page goes on moving
      await pause(0);
      began = performance.now();
    }
  }
  const usual = lights.reduce((sum, light) => sum + light, 0) / lights.length || 1;
  return { pictures, lights: lights.map((light) => light / usual) };
}

// A white light in another color, or the outline of a vessel filled with it.
function tinted(picture, color, mode = 'multiply') {
  const { canvas, ctx } = sheet(picture.width, picture.height);
  if (mode === 'multiply') ctx.drawImage(picture, 0, 0);
  ctx.globalCompositeOperation = mode === 'multiply' ? 'multiply' : 'source-over';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(picture, 0, 0);
  return canvas;
}

// Remembers what was made for a key. `limit`: how many stay, the last used ones.
function memory(make, limit, free = () => {}) {
  const known = new Map();
  const get = (...key) => {
    const id = key.join();
    const value = known.has(id) ? known.get(id) : make(...key);
    known.delete(id);
    known.set(id, value);
    if (known.size > limit) {
      const [oldest, old] = known.entries().next().value;
      known.delete(oldest);
      free(old);
    }
    return value;
  };
  const clear = () => {
    known.forEach(free);
    known.clear();
  };
  return { get, clear };
}

export function createHero() {
  const node = document.createElement('div');
  node.className = 'hero';
  const canvas = node.appendChild(document.createElement('canvas'));
  [canvas.width, canvas.height] = [WIDTH * SHARP, HEIGHT * SHARP];
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.scale(SHARP, SHARP);

  const plan = box(node, 'plan');
  const limitLabel = box(plan, 'label');
  const left = box(plan, 'left');
  box(left, 'word', '剩');
  const digits = box(left, 'digits');
  box(left, 'word', '%');
  const facts = box(plan, 'facts');
  const [tierName, resetIn] = [box(facts, 'tier-name'), box(facts, 'reset')];
  const [resetAt, recorded] = [box(plan, 'label'), box(plan, 'label')];
  const plaque = box(node, 'plaque');
  const levelName = box(plaque, 'level-name');
  const pips = LEVELS.slice(1).map(() => box(plaque, 'pip'));

  let current = { left: 0, tier: 0, level: 0, digits: '' }; // what the numbers say
  let seen = null; // what was last shown with motion, where the next effect starts
  let before = null;
  let drawn = 0; // the height on screen, 0 to 1
  let move = null; // { effect, start, duration, steps, from }: what is moving now
  let isRunning = false;
  let playing = []; // of the texts
  let sparks = [];
  let releaseTimer = null;

  /* Pictures. Each one is loaded when it is needed for the first time, and drawn as soon as it is there. */

  const arrived = () => { if (isStill() || !isRunning) paint(0); };
  function later(load) {
    const slot = { value: null };
    slot.done = load.then((value) => { slot.value = value; arrived(); }, () => {});
    return slot;
  }
  const still = memory((name) => later(sheetOf(new URL(`./fire/${name}.webp`, import.meta.url))), 14);
  const palettes = memory((tier) => ({ colors: FIRE[tier], ramp: rampOf(FIRE[tier]) }), 6);
  const flames = memory(
    (name, tier) => later(loadLoop(name).then((loop) => colored(loop, palettes.get(tier).ramp))),
    4,
    ({ value }) => value?.pictures.forEach((picture) => picture.close()),
  );
  const lights = memory((name, tier) => {
    const picture = still.get(name).value;
    return picture && tinted(picture, palettes.get(tier).colors[2]);
  }, 8);
  const outlines = memory((name, tier) => {
    const picture = still.get(name).value;
    return picture && tinted(picture, palettes.get(tier).colors[3], 'fill');
  }, 3);
  // Nothing half done is remembered.
  const lightOf = (name, tier) => still.get(name).value && lights.get(name, tier);

  // What a look needs. An effect begins when all of it is there.
  function ready({ tier, level }) {
    const slots = ['scene-base', 'scene-light', `vessel-${level}-base`, `vessel-${level}-light`].map((name) => still.get(name));
    slots.push(flames.get(tier === DEAD ? 'smoke' : `flame-${tier}`, tier));
    if ((VESSELS[level].candles || SPIRITS[level]) && tier !== DEAD) slots.push(flames.get('wisp', tier));
    return Promise.all(slots.map(({ done }) => done));
  }

  // Where a loop is at a time: two neighbors, and how far it is from the first to the second.
  function moment(name, tier, time) {
    const loop = flames.get(name, tier).value;
    if (!loop) return null;
    const { pictures, lights } = loop;
    const at = (time / FLAMES[name].seconds) * pictures.length;
    const first = ((Math.floor(at) % pictures.length) + pictures.length) % pictures.length;
    const next = (first + 1) % pictures.length;
    const part = at - Math.floor(at);
    return { from: pictures[first], to: pictures[next], part, light: lights[first] * (1 - part) + lights[next] * part };
  }
  const lightAt = (name, tier, time) => moment(name, tier, time)?.light ?? 1;

  // That moment on a layer of its own.
  const largest = [0, 1].map((side) => Math.max(...Object.values(FLAMES).map(({ size }) => size[side])));
  const mixer = sheet(largest[0] * SHARP, largest[1] * SHARP);
  function mixed(name, tier, time) {
    const now = moment(name, tier, time);
    if (!now) return null;
    const { ctx: layer } = mixer;
    const [width, height] = FLAMES[name].size.map((side) => side * SHARP);
    layer.globalCompositeOperation = 'copy';
    layer.globalAlpha = 1 - now.part;
    layer.drawImage(now.from, 0, 0, width, height);
    layer.globalCompositeOperation = 'lighter';
    layer.globalAlpha = now.part;
    layer.drawImage(now.to, 0, 0, width, height);
    return mixer.canvas;
  }

  // The light around a flame is the flame itself, made very small and laid on again: [size, how strong].
  const hazes = [[1 / 14, 0.2], [1 / 40, 0.5]].map(([size, strength]) => ({ size, strength, ...sheet(Math.ceil(largest[0] * SHARP * size) + 8, Math.ceil(largest[1] * SHARP * size) + 8) }));
  function haze(picture, [width, height], x, y, opacity) {
    ctx.globalCompositeOperation = 'screen';
    ctx.imageSmoothingQuality = 'high';
    for (const { size, strength, canvas: small, ctx: layer } of hazes) {
      layer.globalCompositeOperation = 'copy';
      layer.imageSmoothingQuality = 'high';
      layer.drawImage(picture, 0, 0, width * SHARP, height * SHARP, 4, 4, width * SHARP * size, height * SHARP * size);
      const back = 1 / (SHARP * size);
      ctx.globalAlpha = strength * opacity;
      ctx.drawImage(small, x - 4 * back, y - 4 * back, small.width * back, small.height * back);
    }
  }

  // A flame with its root at x, y.
  function flame(name, tier, time, x, y, height, opacity = 1, turn = 0) {
    const picture = height >= 1 && opacity > 0 && mixed(name, tier, time);
    if (!picture) return;
    const { size: [width, high], root, tall } = FLAMES[name];
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(turn);
    ctx.scale(height / tall, height / tall);
    ctx.globalAlpha = opacity;
    ctx.drawImage(picture, 0, 0, width * SHARP, high * SHARP, -root[0], -root[1], width, high);
    if (height > 14) haze(picture, [width, high], -root[0], -root[1], opacity);
    ctx.restore();
  }

  /* The scene, from back to front */

  function lay(picture, x, y, width, height, opacity = 1, mode = 'source-over') {
    if (!picture || opacity <= 0) return;
    ctx.globalCompositeOperation = mode;
    for (let rest = opacity; rest > 0.004; rest -= 1) { // more than full: laid on again
      ctx.globalAlpha = Math.min(1, rest);
      ctx.drawImage(picture, x, y, width, height);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  // The vessel while it is swapped: which one, how hot, and how it is stretched.
  function vesselAt(part) {
    if (move?.effect !== 'level') return { level: current.level, heat: 0, wide: 1, high: 1 };
    if (part < SWAP) return { level: Math.min(before.level, current.level - 1), heat: (part / SWAP) ** 2, wide: 1, high: 1 };
    const t = clamp((part - SWAP) / (0.8 - SWAP));
    return { level: current.level, heat: (1 - smooth(t * 0.85)) ** 1.5, wide: along(RISE, t, 1), high: along(RISE, t, 2) };
  }

  function glow(x, y, radius, color, opacity) {
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, 'transparent');
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = opacity;
    ctx.fillStyle = gradient;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  // Small flames that circle around the large one, some of the time behind it.
  function drawSpirits(time, tier, root, isBehind, opacity) {
    const count = SPIRITS[current.level];
    for (let i = 0; i < count; i += 1) {
      const angle = time * 0.55 + (i / count) * Math.PI * 2;
      const depth = Math.sin(angle); // 1: nearest
      if (depth < 0 !== isBehind) continue;
      const size = 1 + 0.22 * depth;
      const [x, y] = [Math.cos(angle) * 62, root - 44 - i * 9 + depth * 11 + 4 * Math.sin(time * 1.3 + i * 2)];
      flame('wisp', tier, time * 1.1 + i * 0.9, FOOT[0] + x, FOOT[1] + y, 24 * size, opacity * (0.72 + 0.28 * depth), Math.sin(angle) * 0.38);
    }
  }

  function drawSparks(now) {
    sparks = sparks.filter((spark) => now < spark.start + spark.life);
    for (const { start, life, size, color, path } of sparks) {
      const t = (now - start) / life;
      if (t < 0) continue;
      const [x, y, scale = 1, opacity = 1] = path(t);
      glow(FOOT[0] + x, FOOT[1] + y, size * scale * 3.2, color, opacity * 0.5);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = opacity;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(FOOT[0] + x, FOOT[1] + y, size * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  function paint(now) {
    const part = move ? clamp((now - move.start) / move.duration) : 1;
    const { level, heat, wide, high } = vesselAt(part);
    const { rim, opening, candles = [] } = VESSELS[level];
    const time = now / 1000;
    const [from, to] = COLOR_CHANGES[move?.effect] ?? [0, 0];
    const change = move && move.from !== current.tier ? smooth((part - from) / (to - from || 1)) : 1;
    // One or two colors: what they are and how much of them one sees.
    const tones = [[move?.from ?? current.tier, 1 - change], [current.tier, change]].filter(([, share]) => share > 0.004);
    const tall = flameHeight(drawn);
    const root = -rim * high;

    // Everything around the fire flickers with it.
    const [main] = change < 0.5 ? tones[0] : tones.at(-1);
    const burns = tall && main !== DEAD;
    const flicker = burns ? clamp(lightAt(`flame-${main}`, main, time), 0.75, 1.3) : 1;
    const shine = brightness(drawn) * (0.35 + 0.65 * flicker);

    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#0a0f1f';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    lay(still.get('scene-base').value, 0, 0, WIDTH, HEIGHT);
    for (const [tier, share] of tones) lay(lightOf('scene-light', tier), 0, 0, WIDTH, HEIGHT, shine * share, 'lighter');
    drawRipples(now);

    const name = `vessel-${level}`;
    ctx.save();
    ctx.translate(...FOOT);
    ctx.scale(wide, high);
    const place = [-VESSEL.foot[0], -VESSEL.foot[1], VESSEL.width, VESSEL.height];
    lay(still.get(`${name}-base`).value, ...place);
    for (const [tier, share] of tones) lay(lightOf(`${name}-light`, tier), ...place, (shine + heat * 2.4) * share, 'lighter');
    if (heat > 0.01 && still.get(`${name}-base`).value) lay(outlines.get(`${name}-base`, current.tier), ...place, heat * 0.92);
    ctx.restore();

    for (const [i, [x, y, size]] of candles.entries()) {
      const lit = move?.effect === 'level' ? smooth((part - 0.62 - Math.abs(i - (candles.length - 1) / 2) * 0.05) / 0.12) : 1;
      if (burns) flame('wisp', main, time * 0.8 + i * 0.37, FOOT[0] + x, FOOT[1] + y, size * lit * (0.75 + 0.25 * drawn));
    }

    // The flame stands in the bowl: the front edge of the opening hides its root.
    const circling = burns && current.tier === main ? smooth((drawn - 0.02) / 0.06) * (move?.effect === 'level' ? smooth((part - 0.7) / 0.3) : 1) : 0;
    if (circling) drawSpirits(time, main, root, true, circling);
    ctx.save();
    ctx.beginPath();
    const [ox, oy, rx, ry] = opening;
    ctx.rect(0, 0, WIDTH, FOOT[1] + oy * high);
    ctx.ellipse(FOOT[0] + ox, FOOT[1] + oy * high, rx * wide, ry * high, 0, 0, Math.PI);
    ctx.clip();
    if (drawn < 0.12) glow(FOOT[0] + ox, FOOT[1] + oy * high + ry * 0.2, rx * 0.6, '#ff5a30', (0.26 + 0.1 * Math.sin(time * 1.7)) * (1 - drawn / 0.12)); // what still glows in the ashes
    for (const [tier, share] of tones) {
      const old = tier !== current.tier ? 1 - share : 0; // the old color rises and is gone
      if (tier !== DEAD) flame(`flame-${tier}`, tier, time, FOOT[0], FOOT[1] + root - old * 16, tall * (1 - old * 0.2), share);
    }
    ctx.restore();
    if (circling) drawSpirits(time, main, root, false, circling);
    const smoke = current.tier === DEAD ? smooth((part - 0.45) / 0.5) : 0;
    if (smoke > 0) {
      const { size: [width, height], root: [x, y] } = FLAMES.smoke;
      ctx.globalAlpha = smoke * 0.7;
      const picture = mixed('smoke', DEAD, time);
      if (picture) ctx.drawImage(picture, 0, 0, width * SHARP, height * SHARP, FOOT[0] - x, FOOT[1] + root - y, width, height);
      ctx.globalAlpha = 1;
    }
    if (move?.effect === 'refill' && now >= move.start) drawSeed(now - move.start, root);
    drawSparks(now);
  }

  function frame(now) {
    isRunning = !isStill() && !node.hidden;
    if (!isRunning) return;
    if (move) requestAnimationFrame(frame);
    else setTimeout(requestAnimationFrame, IDLE_FRAME_MS - 8, frame); // the display may be asking 120 times a second
    const part = move ? clamp((now - move.start) / move.duration) : 1;
    drawn = part < 1 ? along(move.steps, part) : current.left;
    if (move?.effect === 'refill') digits.textContent = part < 0.54 ? Math.round(Math.min(drawn, current.left) * 100) : current.digits;
    if (part >= 1) move = null;
    if (!move && current.tier < 4 && Math.random() < 0.05) mote(now);
    paint(now);
  }

  // It stays at the beginning until `start` is known.
  function moveFlame(effect, duration, start = performance.now()) {
    const steps = HEIGHTS[effect](effect === 'change' ? drawn : before.left, current.left);
    move = { effect, start, duration, steps, from: before.tier };
    return move;
  }

  /* Small things that fly */

  const colorAt = (index) => palettes.get(Math.min(current.tier, 4)).colors[index];
  const rimNow = () => -VESSELS[current.level].rim;
  let ripples = [];

  // Floats up while the fire burns.
  function mote(now) {
    const [x, reach, sway] = [between(-20, 20), between(60, 105), between(-9, 14)];
    const y = rimNow() - 8;
    const path = (t) => [x + sway * Math.sin(t * 5), y - reach * t, 1 - 0.6 * t, Math.min(1, t * 6) * (1 - t) ** 0.8];
    sparks.push({ start: now, life: between(2600, 4200), size: between(0.6, 1.1), color: colorAt(2), path });
  }

  function embers(count, y, reach, delay, life, color) {
    const now = performance.now();
    for (let i = 0; i < count; i += 1) {
      const x = between(-1, 1);
      const top = reach * between(0.45, 1) * (1 - 0.4 * x * x);
      const fall = between(12, 36);
      const path = (t) => [x * (16 + (reach - 16) * easeOut(t * 0.9)), y - top * easeOut(t / 0.5) + fall * clamp((t - 0.45) / 0.55) ** 2, 1 - 0.7 * clamp((t - 0.45) / 0.55), 1 - clamp((t - 0.55) / 0.45)];
      sparks.push({ start: now + delay + life * between(0, 0.08), life: life * between(0.6, 0.92), size: between(0.9, 1.8), color: color ?? colorAt(2 + (i % 2)), path });
    }
  }

  function ripple(delay, life = 750) {
    ripples.push({ start: performance.now() + delay, life, color: colorAt(2) });
  }
  function drawRipples(now) {
    ripples = ripples.filter(({ start, life }) => now < start + life);
    for (const { start, life, color } of ripples) {
      const t = (now - start) / life;
      if (t < 0) continue;
      const size = 0.25 + easeOut(t);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.7 * (1 - t);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.4 * (1 - t) + 0.4;
      ctx.beginPath();
      ctx.ellipse(...FOOT, 118 * size, 17 * size, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  // The new flame that falls from the sky.
  function drawSeed(ms, root) {
    const t = ms / 640;
    if (t >= 1) return;
    const fall = t ** 1.8;
    const [x, y] = [FOOT[0] + 64 * (1 - fall), FOOT[1] - 200 + (200 + root) * fall];
    glow(x, y, 34, colorAt(1), 0.75 * Math.min(1, t * 5));
    flame('flame-3', current.tier, ms / 500, x, y + 5, 26, Math.min(1, t * 5), 0.42);
  }

  /* Texts */

  function act(part, keyframes, duration, options) {
    playing.push(part.animate(keyframes, { duration, fill: 'backwards', easing: 'ease-out', ...options }));
  }
  // What waits for its moment stays away until then.
  const nudge = (part, from, delay = 0) =>
    act(part, [{ transform: from, opacity: delay ? 0 : 0.3 }, { transform: 'none', opacity: 1 }], 380, { delay });

  const effects = {
    open() {
      for (const [i, part] of [left, facts, plaque].entries()) nudge(part, 'translateY(6px)', i * 50);
    },
    tier() {
      nudge(left, 'translateY(-6px)');
      nudge(facts, 'translateY(-6px)', 80);
    },
    // The old vessel heats up until it is only light, and the new one rises out of it.
    level(duration) {
      const swap = duration * SWAP;
      embers(10 + current.level * 3, rimNow(), 66 + current.level * 6, swap, Math.min(1100, duration * 0.7));
      ripple(swap, Math.min(750, duration * 0.6));
      if (current.level > 4) ripple(swap + 160, 900);
      if (current.level === 7) embers(22, -165, 46, duration * 0.66, 800, '#ffd768');
      nudge(plaque, 'translateY(5px)', swap);
      act(pips[current.level - 1], [{ scale: 2.4 }, { scale: 1 }], 500, { delay: duration * 0.5, fill: 'none' });
    },
    // The last ember hops out of the bowl.
    empty() {
      const y = rimNow();
      const path = (t) => (t < 0.8 ? [-58 * (t / 0.8), y - 4 - 27 * Math.sin(Math.min(1, t / 0.4) * 1.57) + (31 - y) * clamp((t - 0.4) / 0.4) ** 2 * (t > 0.4)] : [-58 - 8 * ((t - 0.8) / 0.2), 0, 1, 1 - (t - 0.8) / 0.2]);
      sparks.push({ start: performance.now() + 560, life: 850, size: 2.2, color: '#ff7a45', path });
      nudge(facts, 'translateY(-6px)', 500);
    },
    refill() {
      embers(30, rimNow(), 96, 680, 1150);
      ripple(660);
      ripple(860);
      nudge(facts, 'translateY(4px)', 700);
      act(left, [{ transform: 'scale(1)' }, { transform: 'scale(1.07)', offset: 0.4 }, { transform: 'none' }], 600, { delay: 800 });
    },
  };

  function stop() {
    for (const animation of playing) animation.cancel();
    [playing, sparks, ripples, move] = [[], [], [], null];
  }

  // Gives the memory of the flames back when the window has been closed for a while.
  function release() {
    if (!isStill()) return;
    flames.clear();
    lights.clear();
    outlines.clear();
  }

  return {
    node,
    // Shows the numbers. Runs at least every 30 seconds while the window is open.
    update({ limit, used, tier, level }, { state, isOpen }) {
      const { plan: planName, limits, asking, problem } = state.quota;
      const [inText, atText = ''] = limit ? resetText(limit.resetsAt).split('・') : [''];
      limitLabel.textContent = [planName, limit ? limitName(limit) : '方案用量'].filter(Boolean).join('・');
      node.classList.toggle('unknown', !limit);
      digits.textContent = limit ? 100 - used : '';
      tierName.textContent = limit ? TIERS[tier] : NO_LIMIT[limits ? 'none' : asking && !problem ? 'asking' : 'unknown'];
      resetIn.textContent = inText;
      resetAt.textContent = atText && `已用 ${used}%・${atText}`;
      recorded.textContent = limit?.used ? `這期 ${shortCount(limit.used.tokens)} tokens・${usd(limit.used.usd, limit.used.usd < 100 ? 2 : 0)}` : '';
      recorded.title = limit?.used ? `這段期間記錄到 ${fullCount(limit.used.tokens)} tokens，等值 API 價 ${usd(limit.used.usd)}` : '';
      levelName.textContent = LEVELS[level];
      pips.forEach((pip, i) => pip.classList.toggle('on', i < level));
      node.dataset.level = level;
      // The two texts have the tier themselves too: Chromium keeps inherited colors in a part that starts an animation.
      for (const part of [document.body, left, facts]) part.dataset.tier = tier ?? 'unknown';

      current = { left: limit ? (100 - limit.percent) / 100 : 0, tier: tier ?? DEAD, level, digits: digits.textContent };
      clearTimeout(releaseTimer);
      if (!isOpen) releaseTimer = setTimeout(release, KEEP_MS);
      if (isStill()) {
        stop();
        drawn = current.left;
        paint(0);
        return;
      }
      before = seen ?? current;
      seen = current;
      if (!move && (Math.abs(drawn - current.left) > 0.001 || before.tier !== current.tier)) moveFlame('change', DURATIONS.change);
      if (!isRunning) requestAnimationFrame(frame);
      isRunning = true;
    },
    // effect: 'open', 'tier', 'level', 'refill' or 'empty'. Runs right after the update that it belongs to.
    play(effect) {
      stop();
      const duration = effect === 'level' ? LEVEL_MS[current.level] : DURATIONS[effect];
      const mine = moveFlame(effect, duration, Infinity);
      const texts = () => effects[effect](duration);
      if (effect === 'open') texts();
      Promise.race([Promise.all([before, current].map(ready)), pause(PATIENCE_MS)]).then(() => {
        if (move !== mine) return;
        mine.start = performance.now();
        if (effect !== 'open') texts();
      });
    },
  };
}
