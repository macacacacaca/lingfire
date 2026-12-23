// 靈石, four grades: a pebble with quartz inside, a tablet of jade, a crown of violet crystals, and a golden crystal
// inside the turning bands of an old star instrument (渾天儀). Their pictures were made in Blender (see CREDITS.md):
// a full turn of every stone, and how it breaks open. Here they are only copied, moved and faded.
import { closeLoop, loadLoop } from '../loops.js';
import { TAU, alpha, at, blend, clamp, easeIn, easeInOut, easeOut, glow, layer, mix, seeded, wave } from './paint.js';

export const STONES = [
  { name: '下品', light: '#f1f5f8', qi: '#b9c8d4', qiDeep: '#5d6f7d' },
  { name: '中品', light: '#d9ffe9', qi: '#3fe09a', qiDeep: '#0b7f55' },
  { name: '上品', light: '#f0e0ff', qi: '#ac78ff', qiDeep: '#5a22d6' },
  { name: '極品', light: '#fff5cc', qi: '#ffc63c', qiDeep: '#d9730a' },
];
const [WHITE, INK, NIGHT] = ['#ffffff', '#05060c', '#140c40'];
const TONES = STONES.map(({ light, qi, qiDeep }) => ({ light, qi, deep: qiDeep, dark: blend(qiDeep, INK, 0.55), ink: blend(qiDeep, INK, 0.84) }));

const step = (t, from, to) => clamp((t - from) / (to - from));
const hump = (t) => Math.sin(clamp(t) * Math.PI);

// ---- Painting tools ----

function shape(points, path = new Path2D()) {
  points.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)));
  path.closePath();
  return path;
}
// colors: evenly spread, or [place, color]
function fade(c, [x0, y0], [x1, y1], ...colors) {
  const fill = c.createLinearGradient(x0, y0, x1, y1);
  colors.forEach((color, i) => (Array.isArray(color) ? fill.addColorStop(...color) : fill.addColorStop(i / (colors.length - 1), color)));
  return fill;
}
function line(c, points, color, width) {
  c.strokeStyle = color;
  c.lineWidth = width;
  c.beginPath();
  points.forEach((point) => c.lineTo(...point));
  c.stroke();
}
// Light inside a stone: round, or long when `tall` is more than 1.
function pool(c, x, y, radius, tall, ...stops) {
  c.save();
  c.translate(x, y);
  c.scale(1, tall);
  const fill = c.createRadialGradient(0, 0, 0, 0, 0, radius);
  stops.forEach((stop) => fill.addColorStop(...stop));
  c.fillStyle = fill;
  c.fillRect(-radius, -radius, radius * 2, radius * 2);
  c.restore();
}

// ---- The pictures made in Blender ----

// How wide a picture is in the panel, in px. The files are 2.5 and 2.2 times as fine.
const [TURN, BREAK] = [64, 128];
const loops = [[], []]; // turning and breaking, by grade
let loading;
// Call it when the game opens. Until the pictures are there, a stone is only a light.
export function releaseStones() {
  for (const loop of loops.flat()) if (loop) closeLoop(loop);
  for (const move of loops) move.length = 0;
  loading = undefined;
}
export function loadStones() {
  if (loading) return loading;
  const mine = Promise.all(['turn', 'open'].flatMap((move, i) => STONES.map(async (_, grade) => {
    const loop = await loadLoop(`${move}-${grade}`).catch(() => null);
    if (loading === mine) loops[i][grade] = loop;
    else if (loop) closeLoop(loop); // the game was closed meanwhile
  })));
  loading = mine;
  return mine;
}
function show(ctx, wide, loop, share) {
  if (loop) ctx.drawImage(loop.frames[Math.min(Math.floor(share * loop.count), loop.count - 1)], -wide / 2, -wide / 2, wide, wide);
}
const showTurn = (ctx, grade, turns) => show(ctx, TURN, loops[0][grade], ((turns % 1) + 1) % 1);
const showBreak = (ctx, grade, share) => show(ctx, BREAK, loops[1][grade], share);

// ---- What is painted around them ----

const HEART = [[0, 0], [0, 0], [0, 2], [0, 0]]; // where the light breaks out
function square(size) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [size, size];
  return canvas.getContext('2d', { willReadFrequently: true });
}
// Paints around 0,0 and keeps only the part with something on it: every empty point would cost time again and again.
function picture(draw, half = 26, sharp = 4) {
  const wide = half * 2;
  const c = square(wide * sharp);
  c.setTransform(sharp, 0, 0, sharp, half * sharp, half * sharp);
  c.lineJoin = 'round';
  draw(c);
  const rough = square(wide); // a small copy is enough to find that part
  rough.imageSmoothingQuality = 'medium';
  rough.drawImage(c.canvas, 0, 0, wide, wide);
  const dots = rough.getImageData(0, 0, wide, wide).data;
  let [left, top, right, bottom] = [wide, wide, 1, 1];
  for (let y = 0; y < wide; y += 1) for (let x = 0; x < wide; x += 1) {
    if (dots[(y * wide + x) * 4 + 3] < 3) continue;
    [left, right] = [Math.min(left, x), Math.max(right, x + 1)];
    [top, bottom] = [Math.min(top, y), y + 1];
  }
  const small = layer(right - left, bottom - top, sharp);
  small.ctx.drawImage(c.canvas, -left, -top, wide, wide);
  return { canvas: small.canvas, box: [left - half, top - half, right - left, bottom - top] };
}
const put = (ctx, { canvas, box }) => ctx.drawImage(canvas, ...box);

const made = new Map();
function once(key, make) {
  if (!made.has(key)) made.set(key, make());
  return made.get(key);
}
// The light around a stone, on a dark ground, so that it also stands out in bright places.
const halo = (grade) => once(`halo ${grade}`, () => picture((c) => {
  const { qi, ink } = TONES[grade];
  pool(c, 0, 0, 25, 1, [0, alpha(ink, 0.6)], [0.4, alpha(ink, 0.4)], [0.7, alpha(ink, 0.1)], [1, alpha(ink, 0)]);
  for (const [radius, strength] of [[24, 0.7]]) pool(c, 0, 0, radius, 1, ...[[0, 1], [0.35, 0.67], [0.6, 0.2], [0.8, 0.03], [1, 0]].map(([place, share]) => [place, alpha(qi, strength * share)]));
}));

// A light in the color of the stone. It is painted and not added, so it keeps its color in a bright place as well.
function shineAt(ctx, grade, [x, y], radius, opacity) {
  if (opacity <= 0.01) return;
  const { light, qi } = STONES[grade];
  const { canvas } = once(`light ${grade}`, () => picture((c) => {
    pool(c, 0, 0, 20, 1, [0, WHITE], [0.13, WHITE], [0.2, light], [0.36, alpha(qi, 0.75)], [0.6, alpha(qi, 0.25)], [1, alpha(qi, 0)]);
  }));
  const before = ctx.globalAlpha;
  ctx.globalAlpha = before * clamp(opacity);
  ctx.drawImage(canvas, x - radius, y - radius, radius * 2, radius * 2);
  ctx.globalAlpha = before;
}

// ---- A stone that floats ----

// The star chart that the best stone throws into the air when it opens. rich: with the eight signs (先天八卦)
const CHART = 43;
const RADIUS = 18.8; // of the bands around the best stone, from which the chart grows
const chart = (rich) => once(`chart ${rich}`, () => picture((c) => {
  const { light, qi, ink } = TONES[3];
  const [strong, thin, star, outside, inside] = Array.from({ length: 5 }, () => new Path2D());
  const spot = (i, radius) => [Math.sin(i * TAU) * radius, -Math.cos(i * TAU) * radius];
  for (const [path, radius] of [[strong, CHART], [thin, CHART - 3.4], [outside, CHART + 1.3], [inside, CHART - 1.3]]) path.arc(0, 0, radius, 0, TAU);
  for (let i = 0; i < 64; i += 1) {
    const [path, long] = i % 8 === 4 ? [strong, 6] : [thin, 3.4];
    path.moveTo(...spot(i / 64, CHART));
    path.lineTo(...spot(i / 64, CHART - long));
  }
  if (rich) [7, 3, 2, 1, 0, 4, 5, 6].forEach((sign, i) => {
    const lines = new Path2D();
    for (const row of [0, 1, 2]) for (const [from, to] of (sign >> row) & 1 ? [[-3.4, 3.4]] : [[-3.4, -0.7], [0.7, 3.4]]) {
      lines.moveTo(from, 2 - row * 2);
      lines.lineTo(to, 2 - row * 2);
    }
    strong.addPath(lines, new DOMMatrix().rotate(i * 45).translate(0, 9.4 - CHART));
    star.moveTo(...spot(i / 8, 31));
    star.lineTo(...spot((i + 3) / 8, 31));
  });
  // A piece of night behind it, so that the gold also shows in front of bright clouds.
  pool(c, 0, 0, CHART + 1, 1, [0, alpha(NIGHT, 0.6)], [0.6, alpha(NIGHT, 0.5)], [0.97, alpha(NIGHT, 0.66)], [1, alpha(NIGHT, 0)]);
  const layers = [
    [strong, alpha(ink, 0.4), 2.4], [star, alpha(qi, 0.55), 0.5], [thin, qi, 0.6],
    [outside, alpha('#ff9ec4', 0.7), 0.6], [inside, alpha('#8fe8ff', 0.6), 0.6], [strong, blend(qi, light, 0.45), 1.5],
  ];
  for (const [path, color, width] of layers) {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke(path);
  }
}, CHART + 2, 2));

const GLINT = [[-8, -5], [-7, -10], [-3.4, -8.6], [-5, -5]];
function glint(ctx, [x, y], size) {
  ctx.fillStyle = WHITE;
  ctx.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const reach = size * (i % 2 ? 0.12 : i % 4 ? 0.6 : 1);
    ctx.lineTo(x + Math.sin((i / 8) * TAU) * reach, y - Math.cos((i / 8) * TAU) * reach);
  }
  ctx.fill();
}

// turns: how far it has turned   charge 0..1: just before it opens
function floating(ctx, { grade, shine, turns, charge = 0 }) {
  at(ctx, 0, 0, () => put(ctx, halo(grade)), { opacity: 0.55 + shine * 0.45 });
  if (grade === 3) put(ctx, once('night', () => picture((c) => pool(c, 0, 0, 22.5, 1, [0, alpha(NIGHT, 0.8)], [0.8, alpha(NIGHT, 0.66)], [0.9, alpha(NIGHT, 0.4)], [1, alpha(NIGHT, 0)]))));
  showTurn(ctx, grade, turns);
  const extra = shine * 0.3 + charge * 0.7; // a high effort lights it up from inside
  if (extra > 0.02) {
    ctx.globalCompositeOperation = 'lighter';
    at(ctx, 0, 0, () => showTurn(ctx, grade, turns), { opacity: extra });
    ctx.globalCompositeOperation = 'source-over';
  }
  if (charge > 0) shineAt(ctx, grade, HEART[grade], 8 + charge * (8 + grade * 2), charge * [0.55, 0.75, 0.95, 1][grade]);
  if (shine > 0.6) glint(ctx, GLINT[grade], 1.5 + grade * 0.6 + shine * 2);
}
// A stone around 0,0. shine 0..1: how high the effort was   time: seconds
export function drawStone(ctx, { grade, shine = 0.5, time = 0 }) {
  ctx.save();
  floating(ctx, { grade, shine, turns: time / 3.6 });
  ctx.restore();
}

// ---- The way of a stone into the cultivator ----

export const OPEN = 0.5;
// part 0..1: it flies from `from` to `via`, opens there in the middle of the time, and its energy flows into `to`.
//   size 0..1: how much energy
export function drawStoneAbsorb(ctx, { part, from, via, to, grade, shine = 0.5, size = 0.5, seed = 1, rings = true }) {
  if (part <= 0 || part >= 1) return;
  const above = Math.abs(via[0] - to[0]) < 20; // from there the energy comes down on both sides of the head
  const side = above ? (seeded(seed)() < 0.5 ? -1 : 1) : Math.sign(via[0] - to[0]);
  const all = { from, via, to, side, above, grade, shine, size, seed, rings };
  ctx.save();
  if (part < OPEN) arriving(ctx, part, all);
  else opening(ctx, step(part, OPEN, 1), all);
  arrived(ctx, step(part, 0.76, 1), all);
  ctx.restore();
}

function arriving(ctx, part, { from, via, side, grade, shine }) {
  const { light, qi } = STONES[grade];
  const [dx, dy] = [via[0] - from[0], via[1] - from[1]];
  const flight = (p) => {
    const t = easeOut(p / 0.42);
    const bow = hump(t) * 0.1 * side;
    return [from[0] + dx * t - dy * bow, from[1] + dy * t + dx * bow];
  };
  const [x, y] = flight(part);
  const speed = 1 - step(part, 0.2, 0.36);
  if (speed > 0) {
    const tail = Array.from({ length: 8 }, (_, i) => flight(Math.max(part - 0.1 * (1 - i / 7), 0)));
    ctx.fillStyle = fade(ctx, tail[0], [x + 0.1, y], alpha(qi, 0), alpha(qi, 0.35 * speed), alpha(qi, 0.9 * speed));
    ctx.fill(band(tail, 8 + grade * 2, (s) => s));
    ctx.fillStyle = fade(ctx, tail[0], [x + 0.1, y], alpha(light, 0), alpha(light, 0.9 * speed));
    ctx.fill(band(tail, 3, (s) => s * s));
  }
  const charge = step(part, 0.34, OPEN) ** 2;
  const come = easeOut(part / 0.4);
  at(ctx, x, y, () => floating(ctx, { grade, shine, turns: (part - OPEN) * side, charge }), { turn: side * (1 - come) * 0.9, scale: mix(0.7, 1, come) * (1 - charge * 0.08) });
}

function arrived(ctx, t, { to, grade, size }) {
  if (t <= 0) return;
  shineAt(ctx, grade, to, 13 + grade * 3 + size * 5, hump(t) * 0.95);
  ctx.beginPath();
  ctx.ellipse(...to, mix(5, 18 + grade * 6, easeOut(t)), mix(2, 6 + grade * 2, easeOut(t)), 0, 0, TAU);
  ctx.strokeStyle = alpha(STONES[grade].qi, hump(t) * 0.8);
  ctx.lineWidth = 0.3 + 1.4 * (1 - t);
  ctx.stroke();
}

// A band along the points. taper(0..1): its share of the width
function band(points, width, taper, path = new Path2D()) {
  const last = points.length - 1;
  const sides = points.map(([x, y], i) => {
    const [[ax, ay], [bx, by]] = [points[Math.max(i - 1, 0)], points[Math.min(i + 1, last)]];
    const half = (width / 2) * taper(i / last) / (Math.hypot(bx - ax, by - ay) || 1);
    return [x, y, (ay - by) * half, (bx - ax) * half];
  });
  return shape([...sides.map(([x, y, dx, dy]) => [x + dx, y + dy]), ...sides.reverse().map(([x, y, dx, dy]) => [x - dx, y - dy])], path);
}

// The way of the energy: around the shoulder and from below into the belly, so that head and back stay free.
//   angle, far: how it first swirls out of the stone      low: how wide the last bend is, 0..1
function wayTo([x, y], to, side, above, angle = 0, far = 0, low = 0.6) {
  const out = above ? [side * mix(70, 88, low), Math.sin(angle) * 10] : [side * 16 + Math.cos(angle) * far, Math.sin(angle) * far * 0.9];
  const p = [[x, y], [x + out[0], y + out[1] + (to[1] - y) * 0.25 + 10], [to[0] + side * mix(38, 66, low), to[1] + mix(12, 34, low)], to];
  return (t) => [0, 1].map((k) => (1 - t) ** 3 * p[0][k] + 3 * (1 - t) ** 2 * t * p[1][k] + 3 * (1 - t) * t * t * p[2][k] + t ** 3 * p[3][k]);
}

const FLOW = [ // by grade
  { strands: 2, width: 2, swirl: 26 },
  { strands: 3, width: 2.4, swirl: 32 },
  { strands: 5, width: 2.6, swirl: 46 },
  { strands: 5, width: 3.8, swirl: 50 },
];
function river(ctx, t, { via, to, side, above, grade, size, seed }) {
  const { light, qi, qiDeep } = STONES[grade];
  const { strands, width, swirl } = FLOW[grade];
  const random = seeded(seed + 3);
  const count = strands + Math.round(size * grade * 0.7);
  const [edge, body, core] = [new Path2D(), new Path2D(), new Path2D()];
  const fronts = [];
  for (let k = 0; k < count; k += 1) {
    const [r0, r1, r2, r3] = [random(), random(), random(), random()];
    const own = step(t, k ? 0.02 + r0 * 0.14 : 0, 1);
    const [head, tail] = [easeInOut(own / 0.62), easeInOut(step(own, 0.26, 1))];
    if (head - tail < 0.01) continue;
    const swirling = k ? [(k / count) * TAU + r1 * 0.6, swirl * mix(0.75, 1.15, r2), r3] : [];
    const way = wayTo(via, to, above && k % 2 ? -side : side, above, ...swirling);
    const points = Array.from({ length: 12 }, (_, i) => way(mix(tail, head, i / 11)));
    const strong = k ? (k % 3 ? mix(0.5, 0.85, r0) : 0.25) : 1.6;
    const thick = width * mix(0.75, 1.3, size) * strong * Math.min(1, (head - tail) * 3);
    const taper = (s) => Math.sin(Math.PI * s ** 2.6);
    band(points, thick, taper, body);
    if (k === 0) band(points, thick * 1.25 + 0.9, taper, edge);
    if (k < 3) band(points, thick * 0.45, (s) => Math.sin(Math.PI * s ** 3.4), core);
    fronts.push([way(head), k ? 4 + grade * 1.2 : 9 + grade * 3, Math.min(1, own * 8) * (1 - step(own, 0.56, 0.68))]);
  }
  ctx.fillStyle = alpha(TONES[grade].ink, 0.45); // a thin dark edge for bright places
  ctx.fill(edge);
  ctx.fillStyle = fade(ctx, via, to, blend(qi, qiDeep, 0.45), qi, qi, blend(qi, light, 0.4));
  ctx.fill(body);
  ctx.fillStyle = light;
  ctx.fill(core);
  for (const front of fronts.slice(1)) shineAt(ctx, grade, ...front); // a spark leads every strand
  return fronts[0]; // the heart of the stone flies ahead, in front of the pieces
}

function opening(ctx, t, all) {
  const { via, to, side, above, grade, shine, seed, rings } = all;
  const { light, qi } = STONES[grade];
  const best = grade === 3;
  const way = wayTo(via, to, side, above);
  const [x, y] = [via[0] + HEART[grade][0], via[1] + HEART[grade][1]];
  const hang = best ? 0.12 : 0; // the best stone holds its breath before it flows
  const start = Math.min(1, 0.4 + t * 18); // it needs two frames, so that it bursts and does not jump
  const flash = start * (1 - step(t, 0, 0.4 + hang)) ** 2 * [0.45, 0.7, 0.9, 1][grade];

  if (flash > 0.03) glow(ctx, x, y, 22 + grade * 4, qi, flash * 0.8);
  if (grade > 1 && flash > 0.08) rays(ctx, [x, y], easeOut(t / 0.16) * (best ? 60 : 46), flash * (best ? 2 : 1.6), light);
  const wide = step(t, 0, best ? 0.56 : 0.4);
  if (best && rings && wide < 1) { // both bands have become one circle, and it opens into the star chart
    const radius = mix(RADIUS, above ? 35 : CHART, easeOut(wide * 1.2));
    const opacity = Math.min(0.75 + t * 12, 1, (1 - wide) * 2.4);
    at(ctx, x, y, () => put(ctx, chart(shine > 0.6)), { scale: radius / CHART, turn: side * easeOut(wide) * 0.5, opacity });
  } else if (grade && rings && wide < 1) { // a ring of light
    ctx.strokeStyle = alpha(qi, Math.min(1, (1 - wide) * 3));
    ctx.lineWidth = (1 - wide) * 1.7;
    ctx.beginPath();
    ctx.arc(x, y, 14 + easeOut(wide * 1.2) * (12 + grade * 5), 0, TAU);
    ctx.stroke();
  }
  const heart = t > hang * 0.7 && river(ctx, step(t, hang * 0.7, 1), all);

  // The pieces fly out, hang in the air and are drawn into the river.
  const out = step(t, 0, 0.62 + hang);
  const pull = step(t, 0.12 + hang, 0.62 + hang) ** 2.2;
  if (out < 1) {
    const [px, py] = way(pull * 0.7);
    at(ctx, px - HEART[grade][0], py - HEART[grade][1], () => {
      showBreak(ctx, grade, out);
      if (flash < 0.1) return;
      ctx.globalCompositeOperation = 'lighter'; // lit from inside while the light breaks out
      ctx.globalAlpha *= flash;
      showBreak(ctx, grade, out);
    }, { scale: 1 - pull * 0.7, opacity: 1 - pull ** 3 });
  }
  shineAt(ctx, grade, [x, y], (16 + grade * 2) * (1 + easeOut(t / 0.12) * 0.12 * grade) * flash ** 0.4, flash * 4);
  if (heart) shineAt(ctx, grade, ...heart);
  if (grade > 1) splinters(ctx, t, { way, hang, count: best ? 9 : 6, reach: best ? 42 : 30, seed, colors: STONES[grade] });
}

// They get thinner and not paler: pale gold would turn grey in front of a blue sky.
function rays(ctx, [x, y], reach, root, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const [c, s] = [Math.cos((i / 8) * TAU + 0.2), Math.sin((i / 8) * TAU + 0.2)];
    const long = reach * [1, 0.4, 0.63, 0.4][i % 4];
    ctx.moveTo(x - s * root, y + c * root);
    ctx.lineTo(x + c * long, y + s * long);
    ctx.lineTo(x + s * root, y - c * root);
  }
  ctx.fill();
}

function splinters(ctx, t, { way, hang, count, reach, seed, colors: { light, qi, qiDeep } }) {
  const random = seeded(seed + 100);
  const [whole, lit] = [new Path2D(), new Path2D()];
  for (let i = 0; i < count; i += 1) {
    const angle = ((i + random() * 0.7) / count) * TAU;
    const far = mix(16, reach, random()) * easeOut(t / 0.26);
    const gone = easeIn(step(t, 0.2 + hang + random() * 0.15, 0.95));
    const [px, py] = way(gone);
    const [x, y] = [px + Math.cos(angle) * far * (1 - gone), py + Math.sin(angle) * far * (1 - gone)];
    const long = mix(2.5, 6, random()) * (1 - gone) * Math.min(1, t * 12);
    const [ux, uy] = [Math.cos(angle + t * 2) * long, Math.sin(angle + t * 2) * long];
    shape([[x + ux, y + uy], [x - uy * 0.28, y + ux * 0.28], [x - ux, y - uy], [x + uy * 0.28, y - ux * 0.28]], whole);
    shape([[x + ux, y + uy], [x + uy * 0.28, y - ux * 0.28], [x - ux * 0.6, y - uy * 0.6]], lit);
  }
  ctx.fillStyle = blend(qi, qiDeep, 0.3);
  ctx.fill(whole);
  ctx.fillStyle = light;
  ctx.fill(lit);
}
