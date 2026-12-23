// The ten places. Everything that does not move is painted once into layers; a frame only copies them and adds
// mist, motes and the small living things of that place. Coordinates are those of the panel, 380 x 548.
import { artLayer } from './art.js';
import { TAU, alpha, at, blend, clamp, easeInOut, figure, glow, layer, mix, ribbon, seeded, wave } from './paint.js';
import { PLACES } from './places.js';

const [W, H, SIDE] = [380, 548, 14]; // SIDE: how far layers reach past the panel, so that they can drift
const LIGHT = [190, 178];
const SEAT = [190, 446];
const BLACK = '#000000';
const WHITE = '#ffffff';
const between = (random, low, high) => mix(low, high, random());
const times = (count, make) => Array.from({ length: count }, (_, i) => make(i));

// ---------- tools for painting layers ----------

function plate(top, bottom, paint, { left = -SIDE, right = W + SIDE, scale = 2, } = {}) {
  const { canvas, ctx } = layer(right - left, bottom - top, scale);
  ctx.translate(-left, -top);
  paint(ctx);
  return { canvas, left, top, width: right - left, height: bottom - top };
}
const put = (ctx, { canvas, left, top, width, height }, dx = 0, dy = 0) => ctx.drawImage(canvas, left + dx, top + dy, width, height);

// Smooth noise along a line, 0..1.
function noise(seed, octaves = 4) {
  const random = seeded(seed);
  const values = times(256, random);
  const single = (x) => {
    const i = Math.floor(x);
    const t = x - i;
    return mix(values[i & 255], values[(i + 1) & 255], t * t * (3 - 2 * t));
  };
  return (x) => {
    let [sum, size, total] = [0, 1, 0];
    for (let i = 0; i < octaves; i += 1, size /= 2) { sum += single(x * 2 ** i + i * 37) * size; total += size; }
    return sum / total;
  };
}

function vertical(ctx, top, bottom, stops) {
  const fill = ctx.createLinearGradient(0, top, 0, bottom);
  stops.forEach(([place, color]) => fill.addColorStop(place, color));
  return fill;
}
function radial(ctx, x, y, radius, stops) {
  const fill = ctx.createRadialGradient(x, y, 0, x, y, radius);
  stops.forEach(([place, color]) => fill.addColorStop(place, color));
  return fill;
}
function polygon(points) {
  const path = new Path2D();
  points.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)));
  path.closePath();
  return path;
}
function line(ctx, points, color, width = 1) {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

// Mountains: crest(x) gives the height. Dark at the top, lost in the mist at the foot, brush strokes run down the slopes,
// and the crest is lit where it is near the light.
function land(ctx, crest, { color, foot, bottom, rim, strength = 0.6, strokes = 160, seed = 1, reach = 230 }) {
  const points = [];
  for (let x = -SIDE; x <= W + SIDE; x += 1) points.push([x, crest(x)]);
  const top = Math.min(...points.map(([, y]) => y));
  const path = polygon([...points, [W + SIDE, bottom], [-SIDE, bottom]]);
  ctx.save();
  ctx.fillStyle = vertical(ctx, top, bottom, [[0, color], [0.45, blend(color, foot, 0.25)], [1, foot]]);
  ctx.fill(path);
  ctx.clip(path);
  const random = seeded(seed + 90);
  for (let i = 0; i < strokes; i += 1) {
    const x = between(random, -SIDE, W + SIDE);
    const slope = clamp((crest(x + 5) - crest(x - 5)) / 10, -2.5, 2.5);
    const y = crest(x) + between(random, -2, 34) * random();
    const length = between(random, 10, 46);
    const lean = (slope > 0 ? 1 : -1) * between(random, 0.1, 0.5);
    const lit = (x < LIGHT[0]) === (slope < 0) ? 0 : 1; // the side that looks at the light
    ctx.fillStyle = lit ? alpha(rim, between(random, 0.02, 0.09) * strength) : alpha(BLACK, between(random, 0.05, 0.2));
    const bend = between(random, -3, 3);
    ctx.fill(ribbon([[x, y], [x + lean * length * 0.5 + bend, y + length * 0.5], [x + lean * length, y + length]], between(random, 1, 5), 0));
  }
  const light = radial(ctx, LIGHT[0], LIGHT[1] + 40, reach, [[0, alpha(rim, 1)], [0.45, alpha(rim, 0.55)], [1, alpha(rim, 0.06)]]);
  for (const [width, opacity] of [[14, 0.07], [5, 0.14], [1.5, 0.75]]) {
    ctx.globalAlpha = opacity * strength;
    line(ctx, points, light, width);
  }
  ctx.restore();
}
// Mountains that leave the middle open for the light. open: how much lower they are there.
function peaks(seed, base, high, wide, open = 0.75, sharp = 1.5) {
  const line = noise(seed, 6);
  return (x) => {
    const side = Math.abs(x - LIGHT[0]) / LIGHT[0];
    const ridge = (1 - Math.abs(2 * line(x / wide + 7) - 1)) ** sharp;
    return base - high * ridge * mix(1 - open, 1, clamp(side) ** 1.2);
  };
}
// Steep pillars like the ones in ink paintings. list: [x, half width, height]
function pillars(seed, base, list) {
  const rough = noise(seed, 5);
  return (x) => {
    let top = 6 * rough(x / 9);
    for (const [px, half, height] of list) {
      const away = Math.abs(x - px + 9 * (rough(x / 14 + px) - 0.5)) / half;
      if (away < 1.5) top = Math.max(top, height * (1 - clamp(away / 1.5) ** 3.2) * mix(0.86, 1.06, rough(x / 7 + px)));
    }
    return base - top;
  };
}

// A ball of cloud, lit from above; hundreds of them make a bank.
const puffs = new Map();
function puff(lit, shade) {
  const key = lit + shade;
  if (!puffs.has(key)) {
    const { canvas, ctx } = layer(96, 96, 1);
    ctx.fillStyle = vertical(ctx, 6, 80, [[0, lit], [0.32, blend(lit, shade, 0.6)], [1, shade]]);
    ctx.fillRect(0, 0, 96, 96);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = radial(ctx, 48, 48, 48, [[0, alpha(BLACK, 1)], [0.66, alpha(BLACK, 0.95)], [0.84, alpha(BLACK, 0.45)], [1, alpha(BLACK, 0)]]);
    ctx.fillRect(0, 0, 96, 96);
    puffs.set(key, canvas);
  }
  return puffs.get(key);
}
// crest(x): upper edge of the bank. Rows go from the back to the front and get darker and bigger.
function clouds(ctx, crest, { lit, shade, seed, rows = 3, size = 20, step = 15, left = -30, right = W + 30, squash = 0.72 }) {
  const random = seeded(seed);
  for (let row = 0; row < rows; row += 1) {
    const near = row / Math.max(rows - 1, 1);
    const image = puff(blend(lit, shade, near * 0.55), blend(shade, BLACK, near * 0.25));
    for (let x = left; x < right; x += between(random, 0.5, 1) * step * (1 + near * 0.5)) {
      const big = size * between(random, 0.7, 1.35) * (1 + near * 0.7);
      const y = crest(x) + row * step * 1.1 + between(random, -3, 5);
      for (let i = 0; i < 5; i += 1) {
        const turn = -Math.PI * between(random, 0.05, 0.95);
        const small = big * between(random, 0.35, 0.65);
        ctx.drawImage(image, x + Math.cos(turn) * big * 0.95 - small, y + Math.sin(turn) * big * 0.6 - small * squash, small * 2, small * 2 * squash);
      }
      ctx.drawImage(image, x - big, y - big * squash, big * 2, big * 2 * squash);
    }
  }
}

// Lets whatever is painted already sink into the dark, where text covers the picture.
function sink(ctx, p) {
  ctx.globalCompositeOperation = 'source-atop';
  calm(ctx, p, 446, 0.72);
}

// ---------- buildings, plants, stones ----------

// A roof with raised corners. 0,0 is the middle of its lower edge.
function roof(ctx, half, height, fill, rim, strength = 1) {
  const path = new Path2D();
  path.moveTo(-half, -height * 0.42);
  path.quadraticCurveTo(-half * 0.8, -height * 0.02, -half * 0.45, 0);
  path.lineTo(half * 0.45, 0);
  path.quadraticCurveTo(half * 0.8, -height * 0.02, half, -height * 0.42);
  path.quadraticCurveTo(half * 0.55, -height * 0.4, half * 0.36, -height);
  path.lineTo(-half * 0.36, -height);
  path.quadraticCurveTo(-half * 0.55, -height * 0.4, -half, -height * 0.42);
  figure(ctx, path, { fill, rim, box: [-half, -height, half, height * 0.3], width: 0.9, strength });
  ctx.lineCap = 'round';
  const ribs = Math.max(5, Math.round(half / 5));
  for (let i = 0; i <= ribs; i += 1) { // rows of tiles
    const k = (i / ribs) * 2 - 1;
    ctx.beginPath();
    ctx.moveTo(k * half * 0.34, -height * 0.94);
    ctx.quadraticCurveTo(k * half * 0.48, -height * 0.42, k * half * 0.86, -height * 0.02 - height * 0.26 * Math.abs(k) ** 5);
    ctx.strokeStyle = alpha(rim, 0.13 * strength);
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }
}
function pagoda(ctx, x, y, size, tiers, { fill, rim, lamp }) {
  at(ctx, x, y, () => {
    let base = 0;
    for (let i = 0; i < tiers; i += 1) {
      const half = 15 * 0.87 ** i;
      const high = 13 * 0.94 ** i;
      ctx.fillStyle = fill;
      ctx.fillRect(-half, base - high, half * 2, high);
      for (let k = -1; k <= 1; k += 1) {
        ctx.fillStyle = alpha(lamp, k ? 0.5 : 0.95);
        ctx.fillRect(k * half * 0.56 - half * 0.13, base - high * 0.62, half * 0.26, high * 0.5);
      }
      at(ctx, 0, base - high + 2, () => roof(ctx, half * 1.75, 9 * 0.94 ** i, fill, rim));
      base -= high + 5;
    }
    ctx.fillStyle = fill;
    ctx.fill(new Path2D(`M-2.4 ${base + 2} L0 ${base - 24} L2.4 ${base + 2} Z`));
    for (let k = 0; k < 4; k += 1) ctx.fillRect(-4 + k * 0.8, base - 3 - k * 4, 8 - k * 1.6, 1.3);
    line(ctx, [[0.8, base], [0, base - 24]], alpha(rim, 0.8), 0.6);
  }, { scale: size });
}
// A wide hall with two roofs, seen from the front.
function hall(ctx, x, y, size, { fill, rim, lamp }) {
  at(ctx, x, y, () => {
    ctx.fillStyle = fill;
    ctx.fillRect(-58, -5, 116, 6);
    ctx.fillRect(-52, -34, 104, 34);
    for (let k = 0; k < 7; k += 1) {
      ctx.fillStyle = vertical(ctx, -28, -5, [[0, alpha(lamp, 0.15)], [1, alpha(lamp, 0.85)]]);
      ctx.fillRect(-46 + k * 13.6, -27, 10, 22);
      ctx.fillStyle = fill;
      ctx.fillRect(-41.4 + k * 13.6, -27, 0.9, 22);
    }
    at(ctx, 0, -28, () => roof(ctx, 74, 20, fill, rim));
    ctx.fillRect(-32, -58, 64, 14);
    at(ctx, 0, -54, () => roof(ctx, 56, 24, fill, rim));
    ctx.fill(new Path2D('M-22 -77 L-25 -86 L-18 -80 L18 -80 L25 -86 L22 -77 Z'));
    line(ctx, [[-18, -80], [18, -80]], alpha(rim, 0.9), 0.8);
  }, { scale: size });
}
// A free standing gate: four posts, beams, three roofs.
function archway(ctx, x, y, size, { fill, rim, lamp }) {
  at(ctx, x, y, () => {
    for (const [px, top, half] of [[-62, -66, 4], [-27, -96, 5], [27, -96, 5], [62, -66, 4]]) {
      const post = polygon([[px - half, top], [px + half, top], [px + half, -8], [px + half + 4, -7], [px + half + 4, 0], [px - half - 4, 0], [px - half - 4, -7], [px - half, -8]]);
      figure(ctx, post, { fill, rim, box: [px - half, top, px + half, 0], from: [px < 0 ? 1 : -1, 0], width: 0.7, strength: 0.8 });
      line(ctx, [[px, top + 8], [px, -14]], alpha(lamp, 0.55), 0.7);
    }
    ctx.fillStyle = fill;
    for (const [left, top, wide] of [[-66, -62, 39], [27, -62, 39], [-32, -92, 64], [-32, -76, 64], [-66, -50, 39], [27, -50, 39]]) {
      ctx.fillRect(left, top, wide, 7);
      line(ctx, [[left + 4, top + 3.5], [left + wide - 4, top + 3.5]], alpha(lamp, 0.6), 0.6);
    }
    ctx.fillRect(-9, -90, 18, 16);
    ctx.strokeStyle = alpha(lamp, 0.9);
    ctx.lineWidth = 0.7;
    ctx.strokeRect(-7, -88, 14, 12);
    for (const [px, py, half, high] of [[-49, -62, 27, 14], [49, -62, 27, 14], [0, -92, 46, 20]]) at(ctx, px, py, () => roof(ctx, half, high, fill, rim));
  }, { scale: size });
}

const LEAF = new Path2D('M0 0 C 7 -3.2 17 -3 30 0 C 18 2.2 8 2.6 0 0 Z');
function sprig(ctx, x, y, size, turn, fill, seed, count = 5) {
  const random = seeded(seed);
  ctx.fillStyle = fill;
  for (let i = 0; i < count; i += 1) {
    at(ctx, x, y, () => ctx.fill(LEAF), { scale: size * between(random, 0.7, 1.15), turn: turn + mix(-0.85, 0.85, count > 1 ? i / (count - 1) : 0.5) + between(random, -0.12, 0.12) });
  }
}
// A bamboo stem with joints, from below the picture to above it.
function bamboo(ctx, x, width, lean, seed, { fill, rim, strength = 0.5, bottom = H, leaves = 4 }) {
  const random = seeded(seed);
  const place = (y) => x + lean * ((bottom - y) / bottom) ** 1.6;
  const side = x < LIGHT[0] ? 1 : -1;
  for (let y = bottom; y > -40;) {
    const next = y - width * between(random, 6.5, 9) - 8;
    const [a, b, half] = [place(y), place(next), width / 2];
    const joint = new Path2D(`M${a - half - 0.6} ${y} Q${(a + b) / 2 - half + width * 0.1} ${(y + next) / 2} ${b - half - 0.6} ${next + 1.4} L${b + half + 0.6} ${next + 1.4} Q${(a + b) / 2 + half - width * 0.1} ${(y + next) / 2} ${a + half + 0.6} ${y} Z`);
    ctx.fillStyle = fill;
    ctx.fill(joint);
    const near = clamp(1.15 - Math.abs((y + next) / 2 - LIGHT[1]) / 300) * strength;
    line(ctx, [[a + side * (half - 0.3), y - 1], [(a + b) / 2 + side * (half - width * 0.08 - 0.4), (y + next) / 2], [b + side * (half - 0.3), next + 2]], alpha(rim, near), Math.max(width * 0.11, 0.6));
    line(ctx, [[b - half - 0.6, next + 1.6], [b + half + 0.6, next + 1.6]], alpha(rim, near * 0.7), 0.6);
    if (leaves && y < 330 && random() < 0.6) {
      const out = random() < 0.65 ? side : -side;
      const length = between(random, 12, 30) * (0.5 + width / 12);
      const end = [b + out * length, next + between(random, -8, 6)];
      line(ctx, [[b, next], end], fill, Math.max(width * 0.1, 0.6));
      sprig(ctx, ...end, 0.5 + width / 14, out > 0 ? 0.75 : Math.PI - 0.75, fill, seed + y, leaves);
    }
    y = next;
  }
}
// A pine as in ink paintings: a bent trunk and flat clouds of needles.
function pine(ctx, x, y, size, flip, fill, rim) {
  at(ctx, x, y, () => {
    ctx.scale(flip, 1);
    ctx.fillStyle = fill;
    ctx.fill(ribbon([[0, 4], [-3, -10], [4, -22], [14, -31], [18, -44], [14, -54]], 6, 1.4));
    ctx.fill(ribbon([[5, -23], [-8, -30], [-17, -31]], 2.6, 0.8));
    ctx.fill(ribbon([[14, -32], [28, -34], [38, -31]], 2.6, 0.8));
    for (const [px, py, wide] of [[-18, -33, 15], [36, -34, 18], [23, -45, 13], [12, -56, 17], [2, -43, 9]]) {
      const crown = new Path2D();
      crown.moveTo(px - wide, py);
      for (let i = 0; i < 5; i += 1) crown.quadraticCurveTo(px - wide + (i + 0.5) * wide * 0.4, py - 7 - (i === 2 ? 3 : 0), px - wide + (i + 1) * wide * 0.4, py - (i < 4 ? 3 : 0));
      crown.quadraticCurveTo(px, py + 4, px - wide, py);
      figure(ctx, crown, { fill, rim, box: [px - wide, py - 9, px + wide, py + 4], width: 0.6, strength: 0.9 });
    }
  }, { scale: size });
}
function chain(ctx, [ax, ay], [bx, by], sag, size, fill, rim) {
  const place = (t) => [mix(ax, bx, t), mix(ay, by, t) + sag * 4 * t * (1 - t)];
  const count = Math.round(Math.hypot(bx - ax, by - ay) * 1.12 / (size * 1.55));
  for (let i = 0; i <= count; i += 1) {
    const [x, y] = place(i / count);
    const [nx, ny] = place((i + 0.5) / count);
    at(ctx, x, y, () => {
      ctx.beginPath();
      ctx.ellipse(0, 0, size, i % 2 ? size * 0.16 : size * 0.52, 0, 0, TAU);
      ctx.strokeStyle = fill;
      ctx.lineWidth = size * 0.42;
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(0, -size * 0.12, size, i % 2 ? size * 0.16 : size * 0.52, 0, Math.PI * 1.1, Math.PI * 1.9);
      ctx.strokeStyle = alpha(rim, 0.55);
      ctx.lineWidth = size * 0.1;
      ctx.stroke();
    }, { turn: Math.atan2(ny - y, nx - x) });
  }
}
// A rock that floats: flat top, torn underside.
function island(ctx, half, depth, seed, { fill, foot, rim, lamp }) {
  const random = seeded(seed);
  const points = [];
  for (let i = 0; i <= 14; i += 1) {
    const t = i / 14;
    points.push([mix(half, -half, t), depth * Math.sin(t * Math.PI) ** 1.6 * (i % 2 ? 1.05 : between(random, 0.6, 0.85)) + 2]);
  }
  const top = times(13, (i) => [mix(-half, half, i / 12), -Math.sin((i / 12) * Math.PI) * 4 - random() * 2.5]);
  const path = polygon([...points, ...top]);
  figure(ctx, path, { fill: vertical(ctx, -4, depth, [[0, fill], [1, foot]]), rim, box: [-half, -8, half, depth * 0.7], width: 0.9 });
  ctx.save();
  ctx.clip(path);
  for (let i = 0; i < 12; i += 1) {
    const x = between(random, -half, half);
    ctx.fillStyle = alpha(i % 3 ? BLACK : rim, i % 3 ? 0.22 : 0.08);
    ctx.fill(polygon([[x, 0], [x + half * 0.14, 2], [x * 0.5, depth * between(random, 0.4, 0.95)]]));
  }
  ctx.restore();
  line(ctx, times(4, (i) => [half * [-0.55, -0.2, 0.1, 0.05][i], depth * [0.16, 0.2, 0.36, 0.6][i]]), alpha(lamp, 0.7), 0.7);
}

// ---------- the light in the sky ----------

function halo(ctx, p, radius, strength = 1) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = radial(ctx, ...LIGHT, radius * 3.6, [[0, alpha(p.light, 0.5 * strength)], [0.27, alpha(p.light, 0.3 * strength)], [0.36, alpha(p.mist, 0.24 * strength)], [0.6, alpha(p.mist, 0.09 * strength)], [1, alpha(p.mist, 0)]]);
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}
function moon(ctx, p, radius, seed) {
  halo(ctx, p, radius);
  const [x, y] = LIGHT;
  const random = seeded(seed);
  ctx.save();
  const disc = new Path2D();
  disc.arc(x, y, radius, 0, TAU);
  ctx.fillStyle = radial(ctx, x, y, radius, [[0, p.light], [0.75, blend(p.light, p.mist, 0.12)], [1, blend(p.light, p.mist, 0.4)]]);
  ctx.fill(disc);
  ctx.clip(disc);
  const stain = blend(p.light, p.sky[2], 0.65);
  for (const [px, py, size] of [[-0.35, -0.35, 0.5], [0.12, -0.42, 0.36], [0.38, -0.12, 0.4], [-0.5, 0.12, 0.4], [-0.12, 0.05, 0.3], [0.3, 0.5, 0.3]]) {
    for (let i = 0; i < 9; i += 1) {
      const [sx, sy, r] = [x + (px + between(random, -0.2, 0.2)) * radius, y + (py + between(random, -0.16, 0.16)) * radius, size * radius * between(random, 0.35, 0.8)];
      ctx.fillStyle = radial(ctx, sx, sy, r, [[0, alpha(stain, 0.16)], [0.7, alpha(stain, 0.1)], [1, alpha(stain, 0)]]);
      ctx.fillRect(sx - r, sy - r, r * 2, r * 2);
    }
  }
  for (let i = 0; i < 26; i += 1) {
    const [turn, away, r] = [random() * TAU, Math.sqrt(random()) * radius, between(random, 0.8, 4.2)];
    ctx.beginPath();
    ctx.arc(x + Math.cos(turn) * away, y + Math.sin(turn) * away, r, 0.4, 3.6);
    ctx.strokeStyle = alpha(stain, 0.17);
    ctx.lineWidth = 0.7;
    ctx.stroke();
  }
  ctx.restore();
}
function sun(ctx, p, radius, bars) {
  halo(ctx, p, radius, 1.15);
  const [x, y] = LIGHT;
  ctx.fillStyle = vertical(ctx, y - radius, y + radius, [[0, p.light], [0.45, blend(p.light, p.qi, 0.35)], [1, blend(p.qi, p.sky[2], 0.55)]]);
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  ctx.fill();
  ctx.save();
  ctx.clip();
  for (const [py, high] of bars) { // streaks of haze in front of it
    ctx.fillStyle = vertical(ctx, y + py, y + py + high, [[0, alpha(p.sky[2], 0)], [0.5, alpha(p.sky[2], 0.75)], [1, alpha(p.sky[2], 0)]]);
    ctx.fillRect(x - radius, y + py, radius * 2, high);
  }
  ctx.restore();
}
function planet(ctx, p, radius) {
  halo(ctx, p, radius, 0.75);
  const rings = (from, to) => at(ctx, ...LIGHT, () => {
    for (const [size, width, opacity] of [[1.42, 5, 0.32], [1.55, 7, 0.55], [1.68, 3, 0.8], [1.8, 6, 0.3], [1.95, 1.2, 0.8], [2.04, 0.6, 0.5]]) {
      ctx.beginPath();
      ctx.ellipse(0, 0, radius * size, radius * size * 0.2, 0, from, to);
      ctx.strokeStyle = alpha(size > 1.9 ? p.trim : p.light, opacity);
      ctx.lineWidth = width * 0.62;
      ctx.stroke();
    }
  }, { turn: -0.33 });
  rings(Math.PI, TAU);
  at(ctx, ...LIGHT, () => {
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, TAU);
    ctx.fillStyle = p.light;
    ctx.fill();
    ctx.clip();
    const random = seeded(55);
    for (let y = -radius; y < radius;) {
      const high = between(random, 2, 13);
      ctx.fillStyle = alpha(random() < 0.5 ? p.mist : p.qi, between(random, 0.12, 0.5));
      ctx.beginPath();
      ctx.ellipse(0, y, radius * 1.3, high, 0, 0, TAU);
      ctx.fill();
      y += high;
    }
    ctx.fillStyle = radial(ctx, -radius * 0.25, -radius * 0.55, radius * 1.75, [[0, alpha(WHITE, 0.55)], [0.35, alpha(p.light, 0.1)], [0.62, alpha(p.qiDeep, 0.28)], [1, alpha(p.sky[0], 0.95)]]);
    ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
  }, { turn: -0.33 });
  rings(0, Math.PI);
}

function stars(ctx, p, count, seed, low = 300) {
  if (inPicture) return;
  const random = seeded(seed);
  for (let i = 0; i < count; i += 1) {
    const [x, y] = [random() * W, random() ** 1.2 * low];
    const size = random() ** 6 * 1.5 + 0.35;
    ctx.fillStyle = alpha(random() < 0.25 ? p.qi : p.light, between(random, 0.25, 0.9) * (1 - y / low) ** 0.5);
    ctx.beginPath();
    ctx.arc(x, y, size, 0, TAU);
    ctx.fill();
  }
}

let grain;
let inPicture = false; // the sky comes from Blender and has its own stars
function sky(p, more, picture) {
  const calm = 0.5;
  return plate(0, H, (ctx) => {
    ctx.fillStyle = vertical(ctx, 0, 345, [[0, p.sky[0]], [0.14, blend(p.sky[0], p.sky[1], 0.3)], [0.5, p.sky[1]], [0.8, blend(p.sky[1], p.sky[2], 0.55)], [1, p.sky[2]]]);
    ctx.fillRect(0, 0, W, H);
    if (picture) put(ctx, picture);
    inPicture = Boolean(picture);
    more(ctx);
    inPicture = false;
    ctx.fillStyle = vertical(ctx, 0, 78, [[0, alpha(blend(p.sky[0], BLACK, 0.4), calm)], [0.5, alpha(blend(p.sky[0], BLACK, 0.4), calm * 0.7)], [1, alpha(p.sky[0], 0)]]);
    ctx.fillRect(0, 0, W, 78);
    if (!grain) {
      grain = layer(128, 128, 1);
      const dots = grain.ctx.createImageData(128, 128);
      const random = seeded(4);
      for (let i = 0; i < dots.data.length; i += 4) {
        dots.data.fill(random() < 0.5 ? 0 : 255, i, i + 3);
        dots.data[i + 3] = random() * 9;
      }
      grain.ctx.putImageData(dots, 0, 0);
    }
    ctx.save();
    ctx.scale(0.5, 0.5);
    ctx.fillStyle = ctx.createPattern(grain.canvas, 'repeat');
    ctx.fillRect(0, 0, W * 2, H * 2);
    ctx.restore();
  }, { left: 0, right: W });
}

// ---------- the ground and the seat ----------

function calm(ctx, p, from = 456, strength = 0.9) {
  const dark = blend(p.ridges[2], BLACK, 0.55);
  ctx.fillStyle = vertical(ctx, from, H, [[0, alpha(dark, 0)], [0.3, alpha(dark, strength * 0.75)], [1, alpha(dark, strength)]]);
  ctx.fillRect(-SIDE, from, W + SIDE * 2, H - from);
}
function rock(ctx, p, seed, { spread = 34, tint = p.ridges[1] } = {}) {
  const [x, y] = SEAT;
  const random = seeded(seed);
  const body = blend(p.ridges[2], BLACK, 0.25);
  const edge = (side) => times(8, (i) => [x + side * (77 + spread * (i / 7) ** 1.5 + between(random, -4, 4) * (i ? 1 : 0)), y + i * 15]);
  const [left, right] = [edge(-1), edge(1)];
  const sides = polygon([...left, ...right.reverse()]);
  ctx.save();
  ctx.fillStyle = vertical(ctx, y, y + 70, [[0, blend(body, tint, 0.55)], [1, body]]);
  ctx.fill(sides);
  ctx.clip(sides);
  for (let i = 0; i < 46; i += 1) { // broken faces
    const px = x + between(random, -110, 110);
    const [wide, high] = [between(random, 4, 17), between(random, 18, 60)];
    ctx.fillStyle = random() < 0.35 ? alpha(p.mist, between(random, 0.04, 0.14)) : alpha(BLACK, between(random, 0.12, 0.35));
    const py = y + between(random, 4, 30);
    ctx.fill(polygon([[px, py], [px + wide, py + between(random, -4, 5)], [px + wide * 0.7, py + high], [px + wide * 0.1, py + high * 0.7]]));
  }
  ctx.restore();
  const rough = noise(seed, 3);
  const top = polygon(times(72, (i) => {
    const turn = (i / 72) * TAU;
    const grow = 1 + (rough(i / 5) - 0.5) * 0.07;
    return [x + Math.cos(turn) * 78 * grow, y + Math.sin(turn) * 11.5 * grow];
  }));
  surface(ctx, p, top, y, 12, tint);
}
// The flat top that the light touches from behind.
function surface(ctx, p, top, y, half, tint) {
  figure(ctx, top, { fill: vertical(ctx, y - half, y + half, [[0, blend(tint, p.mist, 0.32)], [0.5, tint], [1, blend(tint, p.ridges[2], 0.75)]]), rim: p.light, box: [SEAT[0] - 78, y - half, SEAT[0] + 78, y + half * 0.6], width: 0.9, strength: 0.85 });
}
// A platform of cut stone: two round steps with engraved lines.
function dais(ctx, p, tint = p.ridges[1], broken = false) {
  const [x, y] = SEAT;
  for (const [cy, half, tall, high] of [[y + 15, 104, 14, 13], [y, 78, 11.5, 11]]) {
    const side = new Path2D();
    side.moveTo(x - half, cy);
    side.lineTo(x - half, cy + high);
    side.ellipse(x, cy + high, half, tall, 0, Math.PI, 0, true);
    side.lineTo(x + half, cy);
    side.ellipse(x, cy, half, tall, 0, 0, Math.PI);
    ctx.fillStyle = vertical(ctx, cy, cy + high + tall, [[0, blend(tint, p.mist, 0.12)], [0.5, blend(tint, p.ridges[2], 0.7)], [1, blend(p.ridges[2], BLACK, 0.3)]]);
    ctx.fill(side);
    for (let i = 0; i <= 14; i += 1) { // joints between the stones
      const turn = ((i + 0.5) / 15) * Math.PI;
      const [px, py] = [x + Math.cos(turn) * half, cy + Math.sin(turn) * tall];
      line(ctx, [[px, py + 1], [px, py + high]], alpha(BLACK, 0.35), 0.7);
    }
    ctx.beginPath();
    ctx.ellipse(x, cy + high * 0.55, half, tall, 0, 0.1, Math.PI - 0.1);
    ctx.setLineDash([9, 3, 2, 3]);
    ctx.strokeStyle = alpha(p.qi, 0.35);
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.setLineDash([]);
    const top = new Path2D();
    top.ellipse(x, cy, half, tall, 0, 0, TAU);
    surface(ctx, p, top, cy, tall, tint);
    if (broken) for (const [px, wide, py] of [[-half * 0.92, 14, 3], [half * 0.62, 17, 9], [-half * 0.35, 9, 12]]) {
      ctx.fillStyle = blend(p.ridges[2], BLACK, 0.5);
      ctx.fill(polygon([[x + px - wide, cy + py - 2], [x + px - wide * 0.3, cy + py + 2], [x + px + wide * 0.3, cy + py - 1], [x + px + wide, cy + py + 3], [x + px + wide * 0.4, cy + 30], [x + px - wide * 0.7, cy + 28]]));
    }
  }
}
// The array in the stone: thin rings, marks like on a dial, eight trigrams.
function arrayLines(p) {
  return plate(SEAT[1] - 18, SEAT[1] + 18, (ctx) => {
    ctx.translate(...SEAT);
    ctx.scale(1, 0.148);
    ctx.strokeStyle = p.qi;
    const ring = (radius, width) => { ctx.beginPath(); ctx.arc(0, 0, radius, 0, TAU); ctx.lineWidth = width; ctx.stroke(); };
    ring(70, 1.6); ring(66, 0.8); ring(49, 1); ring(27, 1.2);
    for (let i = 0; i < 72; i += 1) at(ctx, 0, 0, () => line(ctx, [[70, 0], [i % 9 ? 72.5 : 76, 0]], p.qi, 0.9), { turn: (i / 72) * TAU });
    for (let i = 0; i < 8; i += 1) at(ctx, 0, 0, () => {
      for (let k = 0; k < 3; k += 1) {
        const x = 52 + k * 4.6;
        if ((i >> k) & 1) line(ctx, [[x, -8], [x, 8]], p.qi, 2);
        else { line(ctx, [[x, -8], [x, -2]], p.qi, 2); line(ctx, [[x, 2], [x, 8]], p.qi, 2); }
      }
      line(ctx, [[27, 0], [49, 0]], alpha(p.qi, 0.6), 0.8);
    }, { turn: ((i + 0.5) / 8) * TAU });
  }, { left: SEAT[0] - 82, right: SEAT[0] + 82 });
}

// ---------- things that move ----------

const MIST = 520; // the mist repeats after this many px
function mistBand(p, seed) {
  const random = seeded(seed);
  return plate(0, 80, (ctx) => {
    for (let i = 0; i < 70; i += 1) {
      const [x, y, half, tall] = [random() * MIST, 40 + between(random, -14, 14), between(random, 40, 120), between(random, 8, 24)];
      for (const px of [x - MIST, x, x + MIST]) at(ctx, px, y, () => {
        ctx.scale(half, tall);
        ctx.fillStyle = radial(ctx, 0, 0, 1, [[0, alpha(p.mist, 0.13)], [0.5, alpha(p.mist, 0.06)], [1, alpha(p.mist, 0)]]);
        ctx.fillRect(-1, -1, 2, 2);
      });
    }
  }, { left: 0, right: MIST + W, scale: 0.5 });
}
function drift(ctx, band, y, seconds, time, opacity, shift = 0) {
  const x = ((((time / seconds + shift) % 1) + 1) % 1) * MIST;
  ctx.save();
  ctx.globalAlpha *= opacity;
  ctx.drawImage(band.canvas, x / 2, 0, W / 2, 40, 0, y - 40, W, 80);
  ctx.restore();
}

// Sparks of energy that rise around the seat. More of them when tokens flow.
const MOTES = times(46, (i) => { const r = seeded(i + 300); return [r(), r(), r(), r()]; });
function motes(ctx, color, time, energy, from, to, area = [0, W, 250, 450]) {
  const shown = 9 + energy * 40;
  for (let i = from; i < Math.min(to, shown); i += 1) {
    const [a, b, c, d] = MOTES[i];
    const t = (time / mix(9, 17, b) + c) % 1;
    const x = mix(area[0], area[1], a) + Math.sin(t * TAU + d * TAU) * 12;
    const y = mix(area[3], area[2], t) - d * 40;
    const shine = Math.sin(t * Math.PI) * clamp(shown - i) * mix(0.55, 1, energy);
    glow(ctx, x, y, mix(3.5, 8, d * d), color, shine);
  }
}
// Things that fall and turn: leaves, snow, gold.
function falling(ctx, time, count, seconds, draw, { top = 40, bottom = 440, wind = 40 } = {}) {
  for (let i = 0; i < count; i += 1) {
    const [a, b, c, d] = MOTES[i % 46];
    const t = (time / (seconds * mix(0.8, 1.3, b)) + c + i * 0.137) % 1;
    const x = a * W + wind * (t - 0.5) + Math.sin(t * TAU * 2 + d * TAU) * 10;
    at(ctx, x, mix(top, bottom, t), () => draw(ctx, d), { turn: d * TAU + Math.sin(t * TAU * 3 + a * TAU) * 1.1, opacity: Math.sin(t * Math.PI) ** 0.6, scale: mix(0.6, 1.2, d) });
  }
}
function birds(ctx, time, color, y, seconds, count, size) {
  const t = (time / seconds) % 1;
  ctx.fillStyle = color;
  ctx.globalAlpha *= clamp(Math.sin(t * Math.PI) * 5);
  for (let i = 0; i < count; i += 1) {
    const row = Math.ceil(i / 2) * (i % 2 ? 1 : -1);
    const flap = wave(time, 1.5, i * 0.17) * (0.6 + 0.4 * wave(time, 7, i * 0.3)); // some gliding between the strokes
    at(ctx, mix(-60, W + 60, t) - Math.abs(row) * 13, y - t * 34 + row * 5 + wave(time, 5, i / 5) * 3, () => {
      ctx.fill(new Path2D(`M0 0 Q-3 ${-3 - flap * 3} -10 ${-flap * 6} Q-4 ${-1 - flap * 2} 0 1.6 Q4 ${-1 - flap * 2} 10 ${-flap * 6} Q3 ${-3 - flap * 3} 0 0 Z`));
    }, { scale: size });
  }
  ctx.globalAlpha = 1;
}
// Broken reflections of the light on water.
function shimmer(ctx, color, time, from, to, wide, energy) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = color;
  for (let i = 0; i < 30; i += 1) {
    const near = (i / 29) ** 1.35;
    const [a, b, c] = MOTES[i];
    const half = mix(wide, wide * 0.5, near) * (0.35 + 0.65 * Math.abs(wave(time, mix(5, 9, a), b)));
    ctx.globalAlpha = mix(0.5, 0.22, near) * (0.55 + 0.45 * wave(time, mix(3, 6, b), c)) * (0.8 + 0.4 * energy);
    ctx.beginPath();
    ctx.ellipse(LIGHT[0] + (c - 0.5) * wide * 0.9, mix(from, to, near), half * mix(0.5, 1, a), mix(0.5, 1.7, near), 0, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}
function shafts(ctx, plateOfRays, time, energy) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const [seconds, phase, flip] of [[14, 0, 1], [19, 0.4, -1]]) {
    ctx.save();
    ctx.globalAlpha = 0.5 + 0.22 * wave(time, seconds, phase) + energy * 0.2;
    ctx.translate(LIGHT[0], 0);
    ctx.scale(flip * (1 + 0.05 * wave(time, seconds * 2, phase)), 1);
    put(ctx, plateOfRays, -LIGHT[0]);
    ctx.restore();
  }
  ctx.restore();
}
const rays = (p, seed) => plate(150, 450, (ctx) => {
  const random = seeded(seed);
  const [x, y] = LIGHT;
  for (let i = 0; i < 8; i += 1) {
    const turn = mix(0.35, 2.8, (i + random() * 0.7) / 8);
    const wide = between(random, 0.02, 0.07);
    for (const [grow, opacity] of [[1.6, 0.07], [1, 0.08], [0.5, 0.07]]) {
      ctx.fillStyle = radial(ctx, x, y, 310, [[0.2, alpha(p.light, 0)], [0.36, alpha(p.light, opacity)], [1, alpha(p.mist, 0)]]);
      ctx.fill(polygon([[x, y], [x + Math.cos(turn - wide * grow) * 420, y + Math.sin(turn - wide * grow) * 420], [x + Math.cos(turn + wide * grow) * 420, y + Math.sin(turn + wide * grow) * 420]]));
    }
  }
}, { left: 0, right: W, scale: 1 });

const FALL = 160; // the falling water repeats after this many px
function waterfall(p, wide, high, seed) {
  const random = seeded(seed);
  const tile = plate(0, FALL * 2, (ctx) => {
    for (let i = 0; i < wide * 4; i += 1) {
      const x = wide / 2 + (random() + random() - 1) * wide * 0.46;
      const [y, long, thick, shine] = [random() * FALL, between(random, 20, 90), between(random, 0.5, 1.8), between(random, 0.25, 0.6)];
      for (const py of [y - FALL, y, y + FALL]) {
        ctx.fillStyle = vertical(ctx, py, py + long, [[0, alpha(p.light, 0)], [0.6, alpha(p.light, shine)], [1, alpha(p.light, 0)]]);
        ctx.fillRect(x, py, thick, long);
      }
    }
  }, { left: 0, right: wide });
  return { tile, wide, high, mask: vertical(tile.canvas.getContext('2d'), 0, high, [[0, alpha(BLACK, 0)], [0.12, alpha(BLACK, 0.9)], [0.8, BLACK], [1, alpha(BLACK, 0.2)]]), cut: layer(wide, high) };
}
function pour(ctx, { tile, wide, high, mask, cut }, x, y, seconds, time, opacity = 1) {
  const c = cut.ctx;
  c.globalCompositeOperation = 'copy';
  c.drawImage(tile.canvas, 0, ((time / seconds) % 1) * FALL - FALL, wide, FALL * 2);
  c.globalCompositeOperation = 'destination-in';
  c.fillStyle = mask;
  c.fillRect(0, 0, wide, high);
  ctx.save();
  ctx.globalAlpha *= opacity;
  ctx.drawImage(cut.canvas, x, y, wide, high);
  ctx.restore();
}

// ---------- the ten places ----------

// Every place gives its things from the back to the front. A plate drifts by `sway` px; a function draws live.
//   back: behind the figures, slow     live: over it, every frame     front: before them     sky: painted into the sky, once
// The drift goes in steps of one screen pixel, because then the picture is only copied and not computed anew.
const drifting = (image, sway) => Object.assign((ctx, { time }) => put(ctx, image, Math.round(wave(time, 47) * sway * 2) / 2, 0), { sway });
const corner = (p) => blend(p.ridges[2], BLACK, 0.55);
const drawn = (draw) => Object.assign(draw, { isDrawn: true }); // is in the pictures from Blender, if there are any

const PLAN = [
  // 0 bamboo grove, pale moon
  (p, band) => {
    const hills = pillars(3, 350, [[70, 34, 60], [128, 26, 34], [262, 28, 46], [322, 40, 84], [20, 40, 100]]);
    const far = plate(0, 450, (ctx) => {
      land(ctx, hills, { color: blend(p.ridges[0], p.mist, 0.16), foot: blend(p.sky[2], p.mist, 0.3), bottom: 450, rim: p.light, seed: 3, strength: 0.45 });
      for (const [x, w, lean] of [[52, 4, 14], [84, 3, -6], [105, 3.4, 9], [276, 3.2, -8], [304, 4, 5], [331, 3.2, -14], [24, 4.4, 6], [359, 4.4, -4]]) bamboo(ctx, x, w, lean, x, { fill: blend(p.ridges[0], p.mist, 0.12), rim: p.light, strength: 0.28, bottom: 450, leaves: 3 });
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = vertical(ctx, 230, 450, [[0, alpha(p.mist, 0)], [0.6, alpha(p.mist, 0.4)], [1, alpha(p.ridges[0], 0.5)]]);
      ctx.fillRect(-SIDE, 230, W + 2 * SIDE, 220);
    });
    const mid = plate(0, H, (ctx) => {
      for (const [x, w, lean] of [[36, 8, 18], [66, 6, 6], [346, 8.5, -20], [318, 6, -4]]) bamboo(ctx, x, w, lean, x + 9, { fill: p.ridges[1], rim: p.light, strength: 0.55, bottom: 470 });
      land(ctx, peaks(12, 436, 60, 90, 0.8, 1), { color: p.ridges[1], foot: p.ridges[2], bottom: H, rim: p.light, seed: 6, strength: 0.4 });
    });
    const ground = plate(330, H, (ctx) => { rock(ctx, p, 5); calm(ctx, p); }, { left: 0, right: W });
    const [nearLeft, nearRight] = [[4, 15, 10, -SIDE, 70], [374, 17, -14, 310, W + SIDE]].map(([x, w, lean, left, right]) => plate(0, H, (ctx) => bamboo(ctx, x, w, lean, x + 3, { fill: corner(p), rim: p.qi, strength: 0.4, leaves: 5 }), { left, right }));
    const twig = plate(0, 100, (ctx) => {
      line(ctx, [[0, 8], [26, 20], [58, 26], [86, 40]], corner(p), 1.8);
      for (const [x, y, turn] of [[26, 20, 1.2], [56, 26, 0.9], [86, 40, 0.7], [40, 22, 1.5], [70, 33, 1.3]]) sprig(ctx, x, y, 1.05, turn, corner(p), x, 4);
    }, { left: -10, right: 130 });
    return {
      back: [drifting(far, 5), (ctx, { time }) => drift(ctx, band, 318, 150, time, 0.95), drifting(mid, 2.5), (ctx, { time }) => drift(ctx, band, 404, 90, -time, 0.7, 0.4), drifting(ground, 0)],
      live: [(ctx, { time }) => { ctx.fillStyle = blend(p.mist, p.ridges[0], 0.35); falling(ctx, time, 7, 15, () => ctx.fill(LEAF), { wind: 90 }); }],
      front: [drifting(nearLeft, -5), drifting(nearRight, -5), (ctx, { time }) => {
        at(ctx, -8, 392, () => put(ctx, twig), { turn: 0.05 + 0.035 * wave(time, 6) });
        at(ctx, W + 8, 428, () => { ctx.scale(-1, 1); put(ctx, twig); }, { turn: 0.05 + 0.03 * wave(time, 7, 0.3) });
      }],
      sky: (ctx) => { stars(ctx, p, 40, 2, 200); moon(ctx, p, 78, 2); },
    };
  },

  // 1 cold pool, waterfall, the moon in the water
  (p, band) => {
    const cliffs = pillars(8, 336, [[8, 38, 240], [54, 20, 196], [82, 20, 158], [108, 14, 88], [280, 14, 74], [304, 15, 128], [326, 17, 176], [372, 38, 226]]);
    const far = plate(60, 336, (ctx) => land(ctx, cliffs, { color: p.ridges[0], foot: blend(p.sky[2], p.mist, 0.3), bottom: 336, rim: p.light, seed: 8, strokes: 260, strength: 0.8 }));
    const fall = waterfall(p, 26, 156, 4);
    const thin = waterfall(p, 9, 134, 5);
    const mid = plate(236, 352, (ctx) => land(ctx, pillars(14, 350, [[6, 40, 96], [40, 16, 46], [118, 12, 14], [268, 12, 18], [338, 22, 60], [378, 30, 104]]), { color: p.ridges[1], foot: p.ridges[2], bottom: 352, rim: p.light, seed: 9, strength: 0.7 }));
    const ground = plate(330, H, (ctx) => {
      ctx.fillStyle = vertical(ctx, 334, 470, [[0, blend(p.sky[2], p.mist, 0.15)], [0.12, p.ridges[0]], [0.6, p.ridges[1]], [1, p.ridges[2]]]);
      ctx.fillRect(0, 334, W, H);
      ctx.globalCompositeOperation = 'lighter';
      at(ctx, 190, 340, () => { ctx.scale(1, 1.7); ctx.fillStyle = radial(ctx, 0, 0, 92, [[0, alpha(p.light, 0.5)], [0.5, alpha(p.light, 0.16)], [1, alpha(p.light, 0)]]); ctx.fillRect(-92, 0, 184, 92); });
      ctx.globalCompositeOperation = 'source-over';
      const random = seeded(3);
      for (let i = 0; i < 90; i += 1) {
        const near = random() ** 1.5;
        ctx.fillStyle = random() < 0.4 ? alpha(p.light, 0.09) : alpha(p.sky[0], 0.3);
        ctx.beginPath();
        ctx.ellipse(random() * W, mix(337, 466, near), mix(8, 44, near) * between(random, 0.5, 1), mix(0.4, 1.8, near), 0, 0, TAU);
        ctx.fill();
      }
      rock(ctx, p, 21, { spread: 20 });
      calm(ctx, p);
    }, { left: 0, right: W });
    const near = plate(380, H, (ctx) => land(ctx, pillars(31, 560, [[2, 30, 130], [44, 20, 74], [340, 22, 84], [382, 30, 146]]), { color: corner(p), foot: corner(p), bottom: H, rim: p.qi, seed: 5, strength: 0.35, reach: 330 }));
    return {
      back: [drifting(far, 4), (ctx, { time }) => drift(ctx, band, 316, 160, time, 0.8), drifting(mid, 2), drifting(ground, 0)],
      live: [(ctx, { time, energy }) => {
        const dx = wave(time, 47) * 4;
        pour(ctx, fall, 68 + dx, 184, 2.6, time);
        pour(ctx, thin, 303 + dx, 206, 2.2, time, 0.8);
        glow(ctx, 81, 336, 46 + 3 * wave(time, 5), p.mist, 0.75);
        glow(ctx, 307, 336, 26, p.mist, 0.5);
        shimmer(ctx, p.light, time, 337, 432, 44, energy);
        for (let i = 0; i < 3; i += 1) { // rings around the rock
          const t = (time / 9 + i / 3) % 1;
          ctx.beginPath();
          ctx.ellipse(190, 456, 88 + t * 74, 13 + t * 13, 0, 0, TAU);
          ctx.strokeStyle = alpha(p.light, 0.22 * Math.sin(t * Math.PI));
          ctx.lineWidth = 0.9;
          ctx.stroke();
        }
      }],
      front: [drifting(near, -5)],
      sky: (ctx) => { stars(ctx, p, 90, 6, 280); moon(ctx, p, 84, 9); },
    };
  },

  // 2 golden summit over the clouds, pagoda, setting sun
  (p, band) => {
    const ink = { fill: blend(p.ridges[1], BLACK, 0.15), rim: p.light, lamp: p.qi };
    const far = plate(190, 420, (ctx) => {
      land(ctx, peaks(5, 352, 130, 85, 0.7), { color: p.ridges[0], foot: blend(p.sky[2], p.mist, 0.4), bottom: 420, rim: p.light, seed: 2, strength: 0.7 });
      clouds(ctx, (x) => 344 - 12 * Math.abs(wave(x, 210, 0.2)), { lit: blend(p.mist, p.light, 0.25), shade: blend(p.ridges[0], p.sky[2], 0.35), seed: 4, size: 15, step: 13, rows: 3 });
    });
    const rough = noise(7, 6);
    const flank = (away, flat, wide) => clamp(1 - Math.max(0, away + 26 * (rough(away / 22 + wide) - 0.5) * Math.min(1, away / 40) - flat) / wide) ** 1.35;
    const mount = (x) => 480 - 187 * flank(Math.abs(x - 322), 26, 78) - 134 * flank(Math.abs(x - 40), 13, 84) - 7 * rough(x / 9) * Math.min(1, Math.abs(x - 322) / 30);
    const mid = plate(130, H, (ctx) => {
      pagoda(ctx, 322, 294, 1.12, 7, ink);
      pine(ctx, 42, 345, 1, 1, ink.fill, p.light);
      land(ctx, mount, { color: ink.fill, foot: blend(p.ridges[1], p.ridges[0], 0.7), bottom: H, rim: p.light, seed: 12, strength: 0.75, reach: 270 });
      clouds(ctx, (x) => 414 - 16 * Math.abs(wave(x, 250, 0.33)), { lit: blend(p.ridges[0], p.mist, 0.62), shade: blend(p.ridges[1], p.ridges[0], 0.4), seed: 14, size: 19, step: 16, rows: 3 });
    });
    const ground = plate(330, H, (ctx) => { rock(ctx, p, 8, { spread: 40 }); calm(ctx, p, 448); }, { left: 0, right: W });
    const near = plate(410, H, (ctx) => {
      clouds(ctx, (x) => 560 - 86 * clamp(Math.abs(x - 190) / 190) ** 2.6, { lit: blend(p.ridges[1], p.ridges[0], 0.35), shade: corner(p), seed: 23, size: 22, step: 20, rows: 2 });
      sink(ctx, p);
    });
    return {
      back: [drifting(far, 5), (ctx, { time }) => drift(ctx, band, 338, 140, time, 0.8), drifting(mid, 2.5), (ctx, { time }) => drift(ctx, band, 420, 80, time, 0.75, 0.5), drifting(ground, 0)],
      live: [(ctx, { time }) => birds(ctx, time + 9, alpha(p.ridges[2], 0.9), 150, 44, 5, 0.62)],
      front: [drifting(near, -6)],
      sky: (ctx) => {
        stars(ctx, p, 40, 3, 130);
        sun(ctx, p, 80, [[18, 7], [34, 9], [50, 12], [66, 12]]);
        streaks(ctx, p, 7, 26);
      },
    };
  },

  // 3 sea of purple clouds, floating islands
  (p, band) => {
    const ink = { fill: p.ridges[1], foot: blend(p.ridges[0], p.sky[2], 0.55), rim: p.light, lamp: p.qi };
    const isles = [[72, 236, 48, 62, 1], [318, 270, 40, 54, 2], [300, 140, 21, 28, 3], [96, 126, 14, 20, 4]].map(([x, y, half, depth, seed]) => ({
      x, y, seed,
      image: plate(-84, depth + 8, (ctx) => {
        const own = seed > 2 ? { ...ink, fill: p.ridges[0] } : ink;
        if (seed === 1) { pine(ctx, -22, -4, 0.72, 1, own.fill, p.light); at(ctx, 18, -5, () => hall(ctx, 0, 0, 0.3, own)); }
        if (seed === 2) pagoda(ctx, 6, -5, 0.68, 5, own);
        if (seed === 3) pine(ctx, 0, -3, 0.42, -1, own.fill, p.light);
        island(ctx, half, depth, seed * 7, own);
      }, { left: -half - 24, right: half + 24 }),
    }));
    const thin = waterfall(p, 6, 92, 8);
    const far = plate(260, 440, (ctx) => {
      land(ctx, pillars(4, 390, [[30, 22, 90], [150, 15, 30], [232, 17, 42], [352, 26, 104]]), { color: p.ridges[0], foot: p.sky[2], bottom: 440, rim: p.light, seed: 3, strength: 0.6 });
      clouds(ctx, (x) => 344 - 16 * Math.abs(wave(x, 230, 0.05)), { lit: blend(p.mist, p.light, 0.42), shade: blend(p.ridges[0], p.sky[2], 0.55), seed: 6, size: 17, step: 14, rows: 3 });
    });
    const mid = plate(300, H, (ctx) => clouds(ctx, (x) => 432 - 54 * clamp(Math.abs(x - 190) / 190) ** 1.4 - 9 * wave(x, 120), { lit: blend(p.ridges[0], p.mist, 0.62), shade: blend(p.ridges[1], p.ridges[0], 0.4), seed: 16, size: 22, step: 17, rows: 4 }));
    const ground = plate(330, H, (ctx) => { rock(ctx, p, 14, { spread: -34 }); calm(ctx, p, 462, 0.95); }, { left: 0, right: W });
    const near = plate(400, H, (ctx) => { clouds(ctx, (x) => 556 - 92 * clamp(Math.abs(x - 190) / 190) ** 2.2, { lit: blend(p.ridges[1], p.ridges[0], 0.5), shade: corner(p), seed: 26, size: 24, step: 20, rows: 2 }); sink(ctx, p); });
    return {
      back: [drifting(far, 5), (ctx, { time }) => drift(ctx, band, 336, 150, time, 0.6),
        drifting(mid, 2), (ctx, { time }) => drift(ctx, band, 414, 85, -time, 0.65, 0.3), drifting(ground, 0)],
      live: [drawn((ctx, { time }) => {
        for (const { x, y, seed, image } of isles.toReversed()) at(ctx, x + wave(time, 47) * (seed > 2 ? 5 : 3.5), y + wave(time, 7 + seed * 1.3, seed * 0.3) * 3.5, () => {
          if (seed === 1) pour(ctx, thin, 26, -4, 3, time, 0.8);
          if (seed === 2) pour(ctx, thin, -28, -4, 3, time, 0.7);
          put(ctx, image);
        });
      })],
      front: [drifting(near, -6)],
      sky: (ctx) => { stars(ctx, p, 120, 12, 300); moon(ctx, p, 86, 17); streaks(ctx, p, 5, 9); },
    };
  },

  // 4 red canyon, chains, low sun
  (p, band) => {
    const wall = (seed, reach, lean, step = noise(seed, 4)) => (x) => { // height of a table mountain: steps instead of slopes
      const side = Math.abs(x - 190);
      const h = clamp((side - reach + 16 * (step(x / 11) - 0.5)) / lean);
      return Math.floor(h * 5 + 0.001) / 5 * 0.62 + h * 0.38;
    };
    const rough = noise(4, 4);
    const mesa = (seed, reach, lean, base, high, h = wall(seed, reach, lean)) => (x) => base - high * h(x) - (4 * rough(x / 8) + 2) * Math.min(1, h(x) * 20);
    const nearWall = wall(5, 118, 90);
    const strata = (ctx, crest, seed, top, bottom, color) => {
      const random = seeded(seed);
      const bend = noise(seed, 3);
      ctx.save();
      ctx.clip(polygon([...times(W + 30, (i) => [i - 15, crest(i - 15)]), [W + 15, bottom], [-15, bottom]]));
      for (let y = top; y < bottom; y += between(random, 5, 15)) line(ctx, times(60, (i) => [i * 7 - 15, y + 9 * bend(i / 6 + y / 60)]), alpha(random() < 0.4 ? color : BLACK, random() < 0.5 ? 0.1 : 0.2), between(random, 0.6, 3.5));
      ctx.restore();
    };
    const [a, cliff] = [mesa(3, 58, 80, 346, 170), mesa(9, 98, 54, 454, 330)];
    const b = (x) => Math.min(cliff(x), 456 - 74 * clamp((Math.abs(x - 190) - 62) / 62) ** 1.8 - 5 * rough(x / 6)); // with rubble at the foot
    const far = plate(90, 480, (ctx) => {
      land(ctx, peaks(21, 350, 60, 60, 0.6, 1), { color: blend(p.ridges[0], p.sky[2], 0.4), foot: blend(p.sky[2], p.mist, 0.4), bottom: 480, rim: p.light, seed: 1, strokes: 0, strength: 0.4 });
      land(ctx, a, { color: p.ridges[0], foot: blend(p.sky[2], p.ridges[0], 0.35), bottom: 480, rim: p.light, seed: 4, strokes: 0, strength: 0.7 });
      strata(ctx, a, 6, 160, 346, p.light);
      ctx.fillStyle = vertical(ctx, 350, 470, [[0, alpha(p.ridges[1], 0)], [1, p.ridges[1]]]);
      ctx.fillRect(-SIDE, 350, W + SIDE * 2, 130);
      const water = (side) => times(80, (i) => {
        const t = i / 79;
        const near = t ** 1.9;
        return [190 + 74 * Math.sin(t * 9.5 + 0.6) * (0.12 + near) + side * mix(2, 30, near), mix(347, 470, near)];
      });
      ctx.fillStyle = vertical(ctx, 346, 470, [[0, p.light], [0.35, p.qi], [1, alpha(p.qiDeep, 0.35)]]); // a river that holds the light
      ctx.fill(polygon([...water(-1), ...water(1).reverse()]));
    });
    // Swords of an old war, tall as towers, stuck in the valley floor. 0,0 is where the blade meets the ground.
    const relic = (ctx, x, y, size, turn, fill) => at(ctx, x, y, () => {
      const half = 'M0 14 L 11 6 L 11 -142 L 34 -146 L 38 -156 L 24 -154 L 7 -160 L 7 -204 L 11 -210 L 0 -222 Z';
      const sword = new Path2D(half);
      sword.addPath(new Path2D(half), new DOMMatrix([-1, 0, 0, 1, 0, 0]));
      figure(ctx, sword, { fill, rim: p.light, box: [-38, -222, 38, 14], width: 1.1, strength: 0.9 });
      line(ctx, [[0, -128], [0, -6]], alpha(p.trim, 0.5), 1);
      for (let i = 0; i < 6; i += 1) line(ctx, [[-4, -120 + i * 17], [4, -116 + i * 17]], alpha(p.trim, 0.7), 1.2);
      for (let i = 0; i < 5; i += 1) line(ctx, [[-7, -166 - i * 8], [7, -170 - i * 8]], alpha(p.light, 0.35), 0.9);
    }, { scale: size, turn });
    const relics = plate(90, 372, (ctx) => {
      relic(ctx, 158, 348, 0.3, 0.16, blend(p.ridges[0], p.sky[2], 0.35));
      relic(ctx, 226, 350, 0.36, -0.1, blend(p.ridges[0], p.sky[2], 0.3));
      relic(ctx, 274, 356, 0.74, 0.13, p.ridges[1]);
      relic(ctx, 112, 362, 1, -0.09, blend(p.ridges[1], p.ridges[2], 0.35));
      ctx.globalCompositeOperation = 'destination-out'; // their feet are lost in the haze
      ctx.fillStyle = vertical(ctx, 286, 356, [[0, alpha(BLACK, 0)], [1, BLACK]]);
      ctx.fillRect(-SIDE, 286, W + SIDE * 2, 90);
    });
    const bridge = plate(200, 352, (ctx) => {
      const deck = (x) => 306 + 26 * (1 - ((x - 190) / 130) ** 2);
      for (const [lift, width] of [[0, 2.4], [-15, 1]]) line(ctx, times(66, (i) => [60 + i * 4, deck(60 + i * 4) + lift]), p.ridges[2], width);
      for (let x = 62; x < 320; x += 5) line(ctx, [[x, deck(x) - 1], [x + 3, deck(x) + 2.4]], p.ridges[2], 2);
      for (let x = 66; x < 320; x += 15) line(ctx, [[x, deck(x)], [x, deck(x) - 15]], p.ridges[2], 0.9);
      line(ctx, times(66, (i) => [60 + i * 4, deck(60 + i * 4) - 1.6]), alpha(p.light, 0.65), 0.6);
    });
    const mid = plate(60, H, (ctx) => {
      land(ctx, b, { color: p.ridges[1], foot: p.ridges[2], bottom: H, rim: p.light, seed: 5, strokes: 300, strength: 0.8, reach: 250 });
      strata(ctx, b, 16, 110, 500, p.qi);
      const random = seeded(12);
      for (let i = 0; i < 26; i += 1) { // people live in the walls: rows of small lit windows
        const [x, y] = [i % 2 ? between(random, 6, 62) : between(random, 318, 374), 236 + Math.floor(random() * 9) * 16];
        if (b(x) > y - 14) continue;
        glow(ctx, x, y - 2, 9, p.trim, 0.35);
        ctx.fillStyle = alpha(blend(p.trim, p.light, 0.3), between(random, 0.55, 0.95));
        ctx.fillRect(x - 1.1, y - 4, 2.2, 4);
      }
      for (const [x, y, side] of [[62, 210, 1], [54, 292, 1], [320, 238, -1], [330, 322, -1]]) { // seals cut into the walls
        for (let k = 0; k < 5; k += 1) line(ctx, k % 2 ? [[x - 26 * side - 4, y + k * 6], [x - 26 * side + 4, y + k * 6]] : [[x - 26 * side, y + k * 6 - 3], [x - 26 * side, y + k * 6 + 4]], alpha(p.trim, 0.55), 1.1);
        ctx.beginPath();
        ctx.arc(x - 26 * side, y + 12, 8, 0, TAU);
        ctx.strokeStyle = alpha(p.trim, 0.4);
        ctx.lineWidth = 0.7;
        ctx.stroke();
      }
    });
    const chains = plate(70, 330, (ctx) => {
      chain(ctx, [-20, 112], [400, 86], 44, 6.4, p.ridges[2], p.light);
      chain(ctx, [-20, 214], [84, 312], 16, 4.2, p.ridges[2], p.light);
      chain(ctx, [400, 178], [297, 312], 20, 4.8, p.ridges[2], p.light);
    });
    const ground = plate(330, H, (ctx) => {
      land(ctx, (x) => 470 - 40 * clamp(Math.abs(x - 190) / 190) - 9 * rough(x / 14), { color: blend(p.ridges[1], p.ridges[2], 0.5), foot: p.ridges[2], bottom: H, rim: p.light, seed: 8, strength: 0.4 });
      rock(ctx, p, 31, { spread: 14 });
      calm(ctx, p);
    });
    const near = plate(380, H, (ctx) => {
      land(ctx, (x) => 556 - 120 * nearWall(x) - 8 * rough(x / 9), { color: corner(p), foot: corner(p), bottom: H, rim: p.qi, seed: 9, strength: 0.4, reach: 330 });
      chain(ctx, [-20, 420], [118, 566], 22, 9, blend(p.ridges[2], p.ridges[1], 0.35), p.light);
    });
    return {
      back: [drifting(far, 4), drifting(relics, 3.4), (ctx, { time }) => drift(ctx, band, 330, 130, time, 0.75), drawn((ctx, { time }) => {
        const { left, top, width, height, canvas } = bridge;
        ctx.drawImage(canvas, left + wave(time, 47) * 3, top, width, height * (1 + 0.012 * wave(time, 5)));
      }), drifting(mid, 2), drawn((ctx, { time }) => {
        const { left, top, width, height, canvas } = chains;
        ctx.drawImage(canvas, left + wave(time, 47), top, width, height * (1 + 0.01 * wave(time, 7, 0.3)));
      }), (ctx, { time }) => drift(ctx, band, 410, 80, time, 0.6, 0.2), drifting(ground, 0)],
      front: [drifting(near, -6)],
      sky: (ctx) => { stars(ctx, p, 30, 8, 140); sun(ctx, p, 92, [[-10, 6], [14, 8], [34, 10], [54, 13], [74, 12]]); streaks(ctx, p, 9, 5); },
    };
  },

  // 5 ruins between the stars, ringed planet, broken gate
  (p, band) => {
    const ink = { fill: p.ridges[1], rim: p.light, lamp: p.trim };
    const piece = (ctx, radius, thick, from, to) => { // a part of the broken ring gate
      const path = new Path2D();
      const random = seeded(Math.round(from * 90 + 700));
      path.arc(0, 0, radius, from, to);
      path.lineTo(Math.cos(to + 0.06) * (radius - thick * 0.4), Math.sin(to + 0.06) * (radius - thick * 0.4));
      path.arc(0, 0, radius - thick, to - 0.03, from + 0.05 * random(), true);
      path.closePath();
      figure(ctx, path, { fill: ink.fill, rim: p.light, box: [-radius, -radius, radius, radius], from: [0.7, -0.7], width: 0.9 });
      ctx.beginPath();
      ctx.arc(0, 0, radius - thick * 0.5, from + 0.05, to - 0.05);
      ctx.setLineDash([7, 2, 1.5, 2]);
      ctx.strokeStyle = alpha(p.trim, 0.85);
      ctx.lineWidth = 0.9;
      ctx.stroke();
      ctx.setLineDash([]);
    };
    const gate = plate(-84, 84, (ctx) => {
      piece(ctx, 74, 15, 0.75, 3.05); piece(ctx, 74, 15, 3.2, 4.45);
      at(ctx, 5, -6, () => piece(ctx, 74, 15, 4.62, 5.35));
      at(ctx, 12, -3, () => piece(ctx, 74, 15, 5.62, 6.35));
    }, { left: -84, right: 100 });
    const chunk = plate(-24, 24, (ctx) => island(ctx, 17, 17, 9, { fill: p.ridges[1], foot: p.ridges[0], rim: p.light, lamp: p.trim }), { left: -24, right: 24 });
    const far = plate(200, 460, (ctx) => {
      for (const [x, y, w, tall, tilt] of [[250, 392, 9, 90, 0.05], [276, 400, 12, 132, -0.03], [352, 400, 14, 176, 0.04], [120, 396, 8, 62, -0.06], [18, 400, 12, 110, 0]]) at(ctx, x, y, () => {
        const post = polygon([[-w / 2, 0], [-w / 2, -tall], [-w * 0.1, -tall + w * 0.7], [w * 0.15, -tall - w * 0.4], [w / 2, -tall + w * 0.3], [w / 2, 0]]);
        figure(ctx, post, { fill: vertical(ctx, -tall, 0, [[0, blend(p.ridges[0], p.ridges[1], 0.7)], [1, p.ridges[0]]]), rim: p.light, box: [-w / 2, -tall, w / 2, 0], width: 0.7 });
        line(ctx, [[0, -tall + w], [0, -tall * 0.55], [w * 0.25, -tall * 0.48], [w * 0.25, -10]], alpha(p.trim, 0.6), 0.7);
      }, { turn: tilt });
      at(ctx, 316, 262, () => { ctx.fillStyle = p.ridges[0]; figure(ctx, polygon([[-46, -6], [34, -7], [40, 0], [28, 6], [-40, 7]]), { fill: p.ridges[0], rim: p.light, box: [-46, -7, 40, 7], width: 0.8 }); }, { turn: -0.13 });
      land(ctx, peaks(33, 400, 46, 46, 0.55, 1), { color: p.ridges[0], foot: blend(p.sky[2], p.ridges[0], 0.35), bottom: 460, rim: p.light, seed: 7, strength: 0.7 });
    });
    const mid = plate(330, H, (ctx) => land(ctx, peaks(44, 452, 66, 60, 0.85, 1.1), { color: p.ridges[1], foot: p.ridges[2], bottom: H, rim: p.light, seed: 17, strength: 0.6 }));
    const ground = plate(330, H, (ctx) => { dais(ctx, p, p.ridges[1], true); calm(ctx, p); }, { left: 0, right: W });
    const near = plate(390, H, (ctx) => land(ctx, peaks(51, 566, 190, 40, 0.98, 1), { color: corner(p), foot: corner(p), bottom: H, rim: p.trim, seed: 27, strength: 0.35, reach: 330 }));
    return {
      back: [(ctx, { time }) => {
        for (let i = 0; i < 9; i += 1) { // some stars breathe
          const [a, b, c, d] = MOTES[i + 20];
          glow(ctx, i % 2 ? a * 90 : W - a * 90, 50 + b * 200, 4 + d * 5, c < 0.5 ? p.light : p.trim, 0.45 + 0.45 * wave(time, 3 + d * 4, c));
        }
      }, drifting(far, 4), drawn((ctx, { time }) => {
        at(ctx, 74 + wave(time, 47) * 3, 316 + 2.5 * wave(time, 9), () => put(ctx, gate), { turn: 0.035 * wave(time, 23) });
      }), (ctx, { time }) => drift(ctx, band, 372, 150, time, 0.75), drifting(mid, 1.5), drifting(ground, 0)],
      live: [drawn((ctx, { time }) => {
        const dx = wave(time, 47) * 3;
        for (const [x, y, size, turn, s] of [[136, 84, 0.42, 0.3, 9], [262, 118, 0.3, -0.5, 7], [344, 170, 0.8, -0.1, 11], [36, 176, 0.5, 0.4, 8], [306, 216, 0.36, 0.7, 10]]) at(ctx, x + dx * size * 2, y + 4 * wave(time, s, turn), () => put(ctx, chunk), { scale: size, turn: turn + 0.12 * wave(time, s * 2.3) });
      }), (ctx, { time }) => {
        const t = (time / 11) % 1; // one falling star every eleven seconds
        if (t < 0.11) {
          const [k, row] = [t / 0.11, Math.floor(time / 11) % 5];
          const [x, y] = [330 - row * 34 - k * 150, 62 + row * 12 + k * 74];
          ctx.fillStyle = alpha(p.light, 0.9 * Math.sin(k * Math.PI));
          ctx.fill(ribbon([[x, y], [x + 24, y - 12], [x + 54, y - 27]], 1.8, 0));
        }
      }],
      front: [drifting(near, -5)],
      sky: (ctx) => {
        const random = seeded(77);
        const nebula = plate(0, H, (soft) => { // painted small, because many thin layers show a weave at full size
          soft.globalCompositeOperation = 'lighter';
          for (let i = 0; i < 34; i += 1) {
            const t = random();
            const [x, y, r] = [mix(-30, 410, t), mix(330, 40, t) + (random() + random() - 1) * 90, between(random, 30, 85)];
            soft.fillStyle = radial(soft, x, y, r, [[0, alpha(random() < 0.25 ? p.enemy : p.qiDeep, 0.19)], [1, alpha(p.qiDeep, 0)]]);
            soft.fillRect(x - r, y - r, r * 2, r * 2);
          }
        }, { left: 0, right: W, scale: 0.25 });
        ctx.globalCompositeOperation = 'lighter';
        put(ctx, nebula);
        ctx.globalCompositeOperation = 'source-over';
        stars(ctx, p, 420, 5, 400);
        planet(ctx, p, 64);
      },
    };
  },

  // 6 snow plain under the aurora
  (p, band) => {
    const far = plate(230, 400, (ctx) => {
      land(ctx, peaks(61, 346, 128, 74, 0.66, 1.3), { color: p.ridges[0], foot: blend(p.sky[2], p.mist, 0.3), bottom: 400, rim: p.light, seed: 6, strokes: 260, strength: 1 });
    });
    const snow = (seed, base, high, wide, soft = noise(seed, 2)) => (x) => base - high * soft(x / wide) - high * 0.5 * clamp(Math.abs(x - 190) / 190) ** 2;
    const mid = plate(300, H, (ctx) => {
      for (const [seed, base, high, wide, tone] of [[2, 366, 20, 120, 0.5], [5, 398, 30, 160, 0.3], [9, 446, 40, 150, 0.1]]) {
        const crest = snow(seed, base, high, wide);
        land(ctx, crest, { color: blend(p.ridges[1], p.mist, tone), foot: blend(p.ridges[1], p.mist, tone * 0.12), bottom: H, rim: p.light, seed, strokes: 0, strength: 0.55 });
        for (let i = 0; i < 9; i += 1) { // ridges that the wind made
          const x = seeded(seed * 9 + i)() * W;
          line(ctx, times(12, (k) => [x + k * 6, crest(x + k * 6) + 7 + i * 1.5 + k * 0.5]), alpha(i % 2 ? p.light : p.ridges[2], 0.1), 1.2);
        }
      }
      at(ctx, 190, 352, () => { // moonlight on the snow
        ctx.scale(1, 0.5);
        ctx.globalCompositeOperation = 'source-atop';
        ctx.fillStyle = radial(ctx, 0, 40, 170, [[0, alpha(p.light, 0.42)], [0.5, alpha(p.light, 0.14)], [1, alpha(p.light, 0)]]);
        ctx.fillRect(-170, -60, 340, 270);
      });
      const random = seeded(8);
      for (const [x, y, size] of [[52, 428, 1.25], [332, 420, 1.45], [96, 404, 0.6], [292, 398, 0.5]]) for (let i = 0; i < 6; i += 1) { // crystals
        const [turn, long, wide] = [mix(-0.75, 0.75, i / 5) + between(random, -0.1, 0.1), between(random, 20, 58) * size, between(random, 4, 7.5) * size];
        at(ctx, x + turn * 13 * size, y + 6, () => {
          const shard = polygon([[-wide / 2, 0], [-wide / 2, -long * 0.78], [wide * 0.1, -long], [wide / 2, -long * 0.72], [wide / 2, 0]]);
          figure(ctx, shard, { fill: vertical(ctx, -long, 0, [[0, blend(p.ridges[0], p.mist, 0.35)], [1, p.ridges[1]]]), rim: p.light, box: [-wide, -long, wide, 0], width: 0.7 });
          ctx.fillStyle = alpha(p.light, 0.16);
          ctx.fill(polygon([[wide * 0.1, -long], [wide / 2, -long * 0.72], [wide / 2, 0], [wide * 0.1, 0]]));
          line(ctx, [[wide * 0.1, -long + 1], [wide * 0.1, -6]], alpha(p.light, 0.5), 0.5);
        }, { turn });
      }
    });
    const ground = plate(330, H, (ctx) => { rock(ctx, p, 44, { spread: 22, tint: blend(p.ridges[1], p.mist, 0.2) }); calm(ctx, p, 424); }, { left: 0, right: W });
    const near = plate(340, H, (ctx) => land(ctx, peaks(57, 566, 200, 48, 0.98, 1.1), { color: blend(p.ridges[2], BLACK, 0.3), foot: corner(p), bottom: H, rim: p.qi, seed: 7, strength: 0.45, reach: 330 }));
    // The curtains are drawn small and only then enlarged: soft by nature and cheap.
    const small = layer(190, 72, 1);
    const strips = [[p.qi, p.qiDeep], [p.qiDeep, p.qi], [p.trim, p.qi]].map(([low, high]) => {
      const strip = layer(1, 64, 1);
      strip.ctx.fillStyle = vertical(strip.ctx, 0, 64, [[0, alpha(high, 0)], [0.45, alpha(high, 0.28)], [0.84, alpha(low, 0.85)], [0.93, alpha(low, 0.6)], [1, alpha(low, 0)]]);
      strip.ctx.fillRect(0, 0, 1, 64);
      return strip.canvas;
    });
    const hole = radial(small.ctx, 95, 41, 44, [[0, BLACK], [0.66, BLACK], [0.76, alpha(BLACK, 0.5)], [1, alpha(BLACK, 0)]]);
    const aurora = (ctx, { time, energy }) => {
      const s = small.ctx;
      s.clearRect(0, 0, 190, 72);
      s.globalCompositeOperation = 'lighter';
      strips.forEach((strip, k) => {
        for (let x = 0; x < 190; x += 1) {
          const u = x / 190;
          const foot = [45, 60, 37][k] + 8 * Math.sin(u * 5 + time * 0.13 + k * 2) + 3.5 * Math.sin(u * 13 - time * 0.21 + k);
          const fold = 0.5 + 0.5 * Math.sin(u * 21 + 4 * Math.sin(u * 5 + time * 0.1 + k) + time * 0.17);
          const ray = 0.72 + 0.28 * Math.sin(x * 0.8 + Math.sin(x * 0.23) * 5 + time * 0.35);
          s.globalAlpha = clamp((0.34 + 0.6 * fold * fold) * ray * (0.72 + 0.28 * energy)) * [0.85, 0.7, 0.36][k];
          const tall = (22 + 11 * fold) * (k === 2 ? 0.7 : 1);
          s.drawImage(strip, x, foot - tall, 1, tall);
        }
      });
      s.globalAlpha = 1; // the moon stands before it
      s.globalCompositeOperation = 'destination-out';
      s.fillStyle = hole;
      s.fillRect(50, 0, 90, 72);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(small.canvas, 0, 14, W, 288);
      ctx.restore();
    };
    return {
      back: [aurora, drifting(far, 4), (ctx, { time }) => drift(ctx, band, 340, 140, time, 0.7), drifting(mid, 2), (ctx, { time }) => drift(ctx, band, 416, 60, time, 0.6, 0.4), drifting(ground, 0)],
      front: [drifting(near, -5), (ctx, { time }) => { ctx.fillStyle = alpha(p.light, 0.75); falling(ctx, time, 26, 13, (_, d) => ctx.fillRect(0, 0, 1 + d * 1.6, 1 + d * 1.6), { wind: 130 }); }],
      sky: (ctx) => { stars(ctx, p, 170, 41, 300); moon(ctx, p, 62, 13); },
    };
  },

  // 7 heavenly palace, gates, shafts of light
  (p, band) => {
    const ink = { fill: p.ridges[1], rim: p.light, lamp: p.qi };
    const pale = { fill: blend(p.ridges[0], p.sky[2], 0.3), rim: p.light, lamp: p.light };
    const far = plate(150, 420, (ctx) => {
      hall(ctx, 190, 330, 1.02, pale);
      pagoda(ctx, 100, 332, 1.0, 6, pale); pagoda(ctx, 280, 332, 1.0, 6, pale);
      clouds(ctx, (x) => 340 - 8 * Math.abs(wave(x, 160)), { lit: blend(p.mist, WHITE, 0.3), shade: blend(p.ridges[0], p.sky[2], 0.4), seed: 5, size: 14, step: 13, rows: 3 });
    });
    const mid = plate(150, H, (ctx) => {
      hall(ctx, 30, 392, 1.22, ink); hall(ctx, 350, 392, 1.22, ink);
      ctx.fillStyle = vertical(ctx, 384, 470, [[0, blend(p.ridges[1], p.mist, 0.15)], [1, p.ridges[2]]]);
      ctx.fillRect(-SIDE, 388, W + SIDE * 2, H);
      line(ctx, [[-SIDE, 388], [W + SIDE, 388]], alpha(p.light, 0.6), 0.9);
      for (let x = -8; x < W + 10; x += 13) if (Math.abs(x - 190) > 48) { // stone fence
        ctx.fillStyle = p.ridges[1];
        ctx.fillRect(x - 1.8, 374, 3.6, 15);
        line(ctx, [[x - 1.8, 374], [x + 1.8, 374]], alpha(p.light, 0.8), 0.8);
        if (Math.abs(x - 190) > 58) { ctx.fillRect(x - 13, 379, 13, 3); }
      }
      stairs(ctx, p, 372, 442, 40, 86);
      clouds(ctx, (x) => 446 - 26 * clamp((Math.abs(x - 190) - 60) / 130), { lit: blend(p.ridges[0], p.mist, 0.5), shade: p.ridges[1], seed: 15, size: 16, step: 14, rows: 3 });
    });
    const ground = plate(330, H, (ctx) => { dais(ctx, p); calm(ctx, p, 452); }, { left: 0, right: W });
    const near = plate(390, H, (ctx) => { clouds(ctx, (x) => 562 - 92 * clamp(Math.abs(x - 190) / 190) ** 2.3, { lit: blend(p.ridges[1], p.ridges[0], 0.35), shade: corner(p), seed: 25, size: 23, step: 19, rows: 2 }); sink(ctx, p); });
    const beams = rays(p, 6);
    return {
      back: [drifting(far, 4), (ctx, { time }) => drift(ctx, band, 334, 140, time, 0.7), drifting(mid, 1.5), (ctx, { time, energy }) => { shafts(ctx, beams, time, energy); drift(ctx, band, 410, 90, -time, 0.5, 0.3); }, drifting(ground, 0)],
      live: [(ctx, { time }) => { ctx.fillStyle = alpha(p.qi, 0.85); falling(ctx, time, 9, 17, () => ctx.fillRect(-1.6, -1, 3.2, 2), { wind: 60 }); }],
      front: [drifting(near, -6)],
      sky: (ctx) => { sun(ctx, p, 84, []); streaks(ctx, p, 8, 31); },
    };
  },

  // 8 thunder lake between storm clouds
  (p, band) => {
    const storm = plate(20, 345, (ctx) => {
      const own = { lit: blend(p.ridges[0], p.mist, 0.3), shade: blend(p.ridges[1], p.sky[0], 0.35) };
      clouds(ctx, (x) => 268 - 128 * clamp((Math.abs(x - 190) - 62) / 130) ** 0.8 + 100 * (Math.abs(x - 190) < 70 ? 1 : 0), { ...own, seed: 7, size: 22, step: 17, rows: 7 });
      ctx.globalCompositeOperation = 'destination-out'; // open towards the lake
      ctx.fillStyle = vertical(ctx, 285, 340, [[0, alpha(BLACK, 0)], [1, alpha(BLACK, 1)]]);
      ctx.fillRect(-SIDE, 285, W + SIDE * 2, 60);
    });
    const roofOfClouds = plate(0, 170, (ctx) => {
      ctx.translate(0, 168);
      ctx.scale(1, -1); // hanging clouds are standing clouds turned over
      clouds(ctx, (x) => 82 + 26 * (1 - clamp(Math.abs(x - 190) / 150) ** 2) + 9 * wave(x, 130), { lit: blend(p.ridges[1], p.mist, 0.22), shade: blend(p.sky[1], p.sky[0], 0.5), seed: 17, size: 19, step: 16, rows: 4 });
    });
    const bolts = [[62, 72, 338, 1], [322, 70, 338, 2], [98, 76, 338, 3], [290, 74, 338, 4]].map(([x, top, bottom, seed]) => ({ x, top, image: plate(top - 10, bottom + 4, (ctx) => {
      const random = seeded(seed * 13);
      const strike = (px, py, end, width) => {
        const points = [[px, py]];
        while (py < end) { px += between(random, -9, 9); py += between(random, 5, 14); points.push([px, Math.min(py, end)]); }
        for (const [grow, opacity] of [[9, 0.07], [4, 0.16], [1, 0.95]]) { ctx.fillStyle = alpha(grow > 1 ? p.qiDeep : p.light, opacity); ctx.fill(ribbon(points, width * grow, width * grow * 0.4)); }
        return points;
      };
      const main = strike(x, top, bottom, 1.7);
      for (const k of [0.3, 0.5, 0.66]) { const [px, py] = main[Math.floor(main.length * k)]; strike(px, py, py + between(random, 30, 60), 0.9); }
    }, { left: x - 70, right: x + 70 }) }));
    const far = plate(250, 345, (ctx) => land(ctx, peaks(71, 342, 66, 52, 0.7, 1.4), { color: p.ridges[0], foot: blend(p.sky[2], p.mist, 0.12), bottom: 345, rim: p.light, seed: 7, strength: 0.6 }));
    const ground = plate(180, H, (ctx) => {
      ctx.fillStyle = vertical(ctx, 338, 470, [[0, blend(p.sky[2], p.mist, 0.25)], [0.1, p.ridges[0]], [0.55, p.ridges[1]], [1, p.ridges[2]]]);
      ctx.fillRect(0, 338, W, H);
      const random = seeded(13);
      for (let i = 0; i < 110; i += 1) {
        const near = random() ** 1.5;
        ctx.fillStyle = random() < 0.4 ? alpha(p.light, 0.1) : alpha(p.sky[0], 0.35);
        ctx.beginPath();
        ctx.ellipse(random() * W, mix(340, 466, near), mix(6, 36, near) * between(random, 0.5, 1), mix(0.4, 2, near), 0, 0, TAU);
        ctx.fill();
      }
      for (const [x, y, tall, w] of [[24, 418, 206, 19], [74, 378, 132, 12], [110, 356, 74, 7], [356, 418, 222, 19], [308, 378, 138, 12], [270, 356, 78, 7]]) at(ctx, x, y, () => { // lightning steles
        const stele = polygon([[-w * 0.62, 0], [-w * 0.42, -tall * 0.82], [-w * 0.62, -tall * 0.84], [-w * 0.3, -tall * 0.9], [0, -tall * 1.08], [w * 0.3, -tall * 0.9], [w * 0.62, -tall * 0.84], [w * 0.42, -tall * 0.82], [w * 0.62, 0]]);
        const tone = blend(p.ridges[2], p.ridges[0], clamp((420 - y) / 90));
        figure(ctx, stele, { fill: tone, rim: p.light, box: [-w * 0.62, -tall, w * 0.62, 0], from: [x < 190 ? 0.8 : -0.8, -0.6], width: 0.9 });
        line(ctx, [[0, -tall * 0.98], [0, -tall * 0.72], [w * 0.2, -tall * 0.66], [w * 0.2, -tall * 0.3], [0, -tall * 0.25], [0, -8]], alpha(p.trim, 0.75), w * 0.055);
        for (let k = 0; k < 3; k += 1) line(ctx, [[-w * 0.26, -tall * (0.42 + k * 0.1)], [0, -tall * (0.42 + k * 0.1)]], alpha(p.trim, 0.6), w * 0.05);
        ctx.save();
        ctx.scale(1, -0.32); // its reflection
        ctx.globalAlpha = 0.45;
        ctx.fillStyle = vertical(ctx, -tall, 0, [[0, alpha(p.ridges[2], 0)], [1, p.ridges[2]]]);
        ctx.fill(stele);
        ctx.restore();
      });
      dais(ctx, p);
      calm(ctx, p);
    }, { left: 0, right: W });
    const near = plate(390, H, (ctx) => { clouds(ctx, (x) => 562 - 96 * clamp(Math.abs(x - 190) / 190) ** 2.2, { lit: blend(p.ridges[1], p.ridges[0], 0.4), shade: corner(p), seed: 35, size: 22, step: 18, rows: 2 }); sink(ctx, p); });
    // How bright bolt i is: it swells and fades, no flashing.
    const power = (time, i) => { const t = (((time / 13 + i * 0.27) % 1) + 1) % 1 * 13; return easeInOut(t / 0.45) * (1 - easeInOut((t - 0.5) / 1.9)); };
    const lightning = (ctx, { time }) => bolts.forEach(({ x, top, image }, i) => {
      const shine = power(time, i);
      if (shine < 0.01) return;
      glow(ctx, x, top + 6, 150, p.qiDeep, shine * 0.42);
      ctx.save();
      ctx.globalAlpha = shine * 0.85;
      put(ctx, image);
      ctx.restore();
      glow(ctx, x, 340, 50, p.qi, shine * 0.6);
    });
    return {
      back: [drifting(storm, 5), lightning, drifting(roofOfClouds, -4), drifting(far, 4), (ctx, { time }) => drift(ctx, band, 332, 110, time, 0.7), drifting(ground, 0), (ctx, { time }) => drift(ctx, band, 418, 70, -time, 0.55, 0.3)],
      live: [(ctx, { time, energy }) => shimmer(ctx, p.light, time, 342, 434, 38, energy)],
      front: [drifting(near, -6)],
      sky: (ctx) => { stars(ctx, p, 60, 9, 260); moon(ctx, p, 72, 23); },
    };
  },

  // 9 the gate of heaven
  (p, band) => {
    const stone = blend(p.ridges[1], p.ridges[2], 0.72);
    const pale = { fill: blend(p.ridges[0], p.ridges[1], 0.25), rim: p.light, lamp: p.light };
    const far = plate(200, 420, (ctx) => {
      archway(ctx, 190, 340, 0.6, pale);
      pagoda(ctx, 118, 338, 0.66, 5, pale); pagoda(ctx, 262, 338, 0.66, 5, pale);
      clouds(ctx, (x) => 344 - 20 * clamp((Math.abs(x - 190) - 30) / 90), { lit: WHITE, shade: blend(p.ridges[0], p.sky[2], 0.45), seed: 8, size: 16, step: 13, rows: 4 });
    });
    const gate = plate(36, 440, (ctx) => {
      for (const side of [-1, 1]) at(ctx, 190, 0, () => {
        ctx.scale(side, 1);
        const post = polygon([[118, 100], [152, 100], [152, 392], [160, 396], [160, 412], [110, 412], [110, 396], [118, 392]]);
        figure(ctx, post, { fill: vertical(ctx, 100, 412, [[0, stone], [0.6, stone], [1, blend(p.ridges[1], p.ridges[0], 0.4)]]), rim: p.light, box: [110, 100, 152, 412], from: [-1, 0], width: 1.3 });
        line(ctx, [[128, 122], [128, 190], [136, 200], [136, 300], [128, 310], [128, 384]], alpha(p.trim, 0.85), 1);
        line(ctx, [[142, 122], [142, 250], [136, 256]], alpha(p.trim, 0.5), 0.7);
        for (const y of [150, 236, 340]) { ctx.beginPath(); ctx.arc(y === 236 ? 136 : 128, y, 3.4, 0, TAU); ctx.fillStyle = stone; ctx.fill(); ctx.strokeStyle = p.trim; ctx.lineWidth = 0.9; ctx.stroke(); }
        ctx.fillStyle = stone;
        ctx.fillRect(152, 168, 60, 11); // side wing
        ctx.fillRect(152, 190, 60, 7);
        line(ctx, [[154, 173], [210, 173]], alpha(p.trim, 0.8), 0.8);
        at(ctx, 186, 168, () => roof(ctx, 48, 24, stone, p.light));
      });
      ctx.fillStyle = stone;
      ctx.fillRect(38, 106, 304, 10);
      ctx.fillRect(60, 122, 260, 6);
      for (let i = 0; i <= 26; i += 1) ctx.fillRect(52 + i * 10.4, 114, 4, 10);
      line(ctx, [[46, 111], [334, 111]], alpha(p.trim, 0.9), 0.9);
      line(ctx, [[72, 127.6], [308, 127.6]], alpha(p.light, 0.9), 1);
      at(ctx, 190, 107, () => roof(ctx, 184, 44, stone, p.light, 0.9));
      ctx.fillRect(142, 56, 96, 9);
      at(ctx, 190, 60, () => roof(ctx, 84, 17, stone, p.light, 0.9));
      ctx.fillRect(170, 94, 40, 26); // the name board
      ctx.strokeStyle = p.trim;
      ctx.strokeRect(173, 97, 34, 20);
      for (let i = 0; i < 3; i += 1) line(ctx, i === 1 ? [[181, 107], [188, 107]] : [[181, 102 + i * 5], [199, 102 + i * 5]], p.trim, 1.4);
      line(ctx, [[192, 107], [199, 107]], p.trim, 1.4);
    });
    const mid = plate(330, H, (ctx) => {
      stairs(ctx, p, 346, 440, 26, 84);
      clouds(ctx, (x) => 442 - 62 * clamp((Math.abs(x - 190) - 52) / 130) ** 0.8, { lit: blend(p.ridges[0], p.mist, 0.7), shade: blend(p.ridges[1], p.ridges[2], 0.3), seed: 18, size: 19, step: 15, rows: 5 });
    });
    const ground = plate(330, H, (ctx) => { dais(ctx, p, blend(p.ridges[1], p.ridges[0], 0.3)); calm(ctx, p, 448, 0.95); }, { left: 0, right: W });
    const near = plate(390, H, (ctx) => { clouds(ctx, (x) => 562 - 96 * clamp(Math.abs(x - 190) / 190) ** 2.3, { lit: blend(p.ridges[1], p.ridges[0], 0.35), shade: corner(p), seed: 28, size: 23, step: 19, rows: 2 }); sink(ctx, p); });
    const beams = rays({ ...p, mist: p.qi }, 16);
    return {
      back: [drifting(far, 4), (ctx, { time }) => drift(ctx, band, 330, 140, time, 0.7), drifting(gate, 1.5), (ctx, { time, energy }) => shafts(ctx, beams, time, energy),
        drifting(mid, 0.8), (ctx, { time }) => drift(ctx, band, 416, 90, -time, 0.6, 0.3), drifting(ground, 0)],
      live: [(ctx, { time, energy }) => {
        birds(ctx, time + 6, WHITE, 262, 38, 5, 0.6);
        for (const side of [-1, 1]) for (let i = 0; i < 2; i += 1) { // light climbs up in the posts
          const t = (time / 5 + i / 2) % 1;
          glow(ctx, 190 + side * 132 + wave(time, 47) * 1.5, 384 - t * 260, 11, p.trim, Math.sin(t * Math.PI) * (0.5 + energy * 0.5));
        }
      }],
      front: [drifting(near, -6)],
      sky: (ctx) => { stars(ctx, p, 60, 19, 150); sun(ctx, p, 88, []); },
    };
  },
];

// Long flat clouds that cross the sky near the light.
function streaks(ctx, p, count, seed) {
  const random = seeded(seed);
  for (let i = 0; i < count; i += 1) {
    const [x, y, half, tall] = [random() * W, between(random, 84, 300), between(random, 50, 130), between(random, 2, 6)];
    at(ctx, x, y, () => {
      ctx.scale(half, tall);
      ctx.fillStyle = radial(ctx, 0, 0, 1, [[0, alpha(p.ridges[0], 0.5)], [0.6, alpha(p.ridges[0], 0.25)], [1, alpha(p.ridges[0], 0)]]);
      ctx.fillRect(-1, -1, 2, 2);
      ctx.translate(0, 0.5);
      ctx.fillStyle = radial(ctx, 0, 0, 1, [[0, alpha(p.light, 0.3)], [1, alpha(p.light, 0)]]);
      ctx.scale(0.8, 0.35);
      ctx.fillRect(-1, -1, 2, 2);
    });
  }
}
function stairs(ctx, p, top, bottom, from, to) {
  const steps = 11;
  for (let i = 0; i < steps; i += 1) {
    const [a, b] = [(i / steps) ** 1.3, ((i + 1) / steps) ** 1.3];
    const [y, next, half] = [mix(top, bottom, a), mix(top, bottom, b), mix(from, to, b)];
    ctx.fillStyle = blend(blend(p.ridges[0], p.mist, 0.5), p.ridges[1], clamp(b * 1.1));
    ctx.fillRect(190 - half, y, half * 2, next - y + 0.5);
    ctx.fillStyle = alpha(BLACK, 0.22);
    ctx.fillRect(190 - half, y + (next - y) * 0.45, half * 2, (next - y) * 0.55);
    line(ctx, [[190 - half, y], [190 + half, y]], alpha(p.light, 0.75 - 0.45 * b), 0.8);
  }
}

// ---------- putting it together ----------

const KEEP = 3; // so many places stay in memory (about 20 MB each)
const built = new Map();
// Puts the pictures from Blender in the place of the painted layers. What moves by itself (fog, water, leaves, light) stays.
function withPictures(plan, realm) {
  const [far, mid, ground, near] = ['far', 'mid', 'ground', 'near'].map((part) => artLayer(realm, part));
  const isPainted = (draw) => draw.sway !== undefined;
  const moves = (draw) => !draw.isDrawn && !isPainted(draw);
  const last = plan.back.findLast(isPainted);
  let count = 0;
  const back = plan.back.flatMap((draw) => {
    if (draw.isDrawn) return [];
    if (!isPainted(draw)) return [draw];
    count += 1;
    if (draw === last) return [...(count < 3 && mid ? [drifting(mid, 2.5)] : []), drifting(ground, 0)];
    if (count === 1) return [drifting(far, 5)];
    return count === 2 && mid ? [drifting(mid, 2.5)] : [];
  });
  return { ...plan, back, live: plan.live?.filter(moves), front: [...(near ? [drifting(near, -5)] : []), ...plan.front.filter(moves)] };
}
function hasPictures(realm) {
  const [sky, far, ground] = ['sky', 'far', 'ground', 'mid', 'near'].map((part) => artLayer(realm, part));
  return Boolean(sky && far && ground);
}

function build(realm) {
  if (built.has(realm) && built.get(realm).inPictures !== hasPictures(realm)) built.delete(realm); // they have just arrived
  if (built.has(realm)) {
    const place = built.get(realm);
    built.delete(realm);
    built.set(realm, place);
    return place;
  }
  const p = PLACES[realm];
  const band = mistBand(p, realm + 40);
  const inPictures = hasPictures(realm);
  const plan = inPictures ? withPictures(PLAN[realm](p, band), realm) : PLAN[realm](p, band);
  const place = { p, band, inPictures, sky: sky(p, plan.sky, artLayer(realm, 'sky')), array: arrayLines(p), back: plan.back, live: plan.live ?? [], front: plan.front, edge: edge(p), still: plate(0, H, () => {}, { left: 0, right: W }), step: null };
  built.set(realm, place);
  if (built.size > KEEP) built.delete(built.keys().next().value);
  return place;
}
// The vignette, only where it is dark: two narrow strips and the lower edge.
const edge = (p) => [[0, 44, 0], [W - 44, W, 1]].map(([left, right, flip]) => plate(0, H, (ctx) => {
  const dark = blend(p.sky[0], BLACK, 0.5);
  const fill = ctx.createLinearGradient(flip ? W : 0, 0, flip ? W - 44 : 44, 0);
  [[0, 0.5], [0.4, 0.2], [1, 0]].forEach(([place, opacity]) => fill.addColorStop(place, alpha(dark, opacity)));
  ctx.fillStyle = fill;
  ctx.fillRect(left, 0, 44, H);
}, { left, right, scale: 0.5 }));

// Dashes that go round without a seam: they are stretched a little until a whole number of them fits.
function dashes(ctx, radius, dash, turn) {
  const round = TAU * radius;
  const length = dash.reduce((a, b) => a + b, 0);
  const fit = length ? round / Math.round(round / length) / length : 1;
  ctx.setLineDash(dash.map((part) => part * fit));
  ctx.lineDashOffset = -turn * round;
}
// A thin dial around the light: the sky as a machine.
function dial(ctx, p, time, energy) {
  ctx.save();
  ctx.strokeStyle = p.light;
  for (const [radius, dash, seconds, opacity, width] of [[112, [1, 7.8], 420, 0.5, 4], [117, [], 1, 0.16, 0.6], [128, [46, 9, 3, 9], -260, 0.22, 0.7]]) {
    dashes(ctx, radius, dash, (time / seconds) % 1);
    ctx.globalAlpha = opacity * (0.55 + 0.45 * energy);
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.arc(...LIGHT, radius, 0, TAU);
    ctx.stroke();
  }
  ctx.restore();
}
function arrayLight(ctx, { p, array }, time, energy) {
  const breath = 0.5 + 0.5 * wave(time, 4);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 0.34 + 0.08 * breath + 0.5 * energy;
  put(ctx, array);
  ctx.translate(...SEAT);
  ctx.scale(1, 0.148);
  ctx.strokeStyle = p.qi;
  ctx.lineWidth = 2;
  for (const [radius, dash, seconds] of [[58, [22, 14], 48], [38, [5, 8], -36]]) { // moving marks
    dashes(ctx, radius, dash, (time / seconds) % 1);
    ctx.globalAlpha = (0.25 + 0.65 * energy) * (0.8 + 0.2 * breath);
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, TAU);
    ctx.stroke();
  }
  ctx.restore();
  ctx.save();
  ctx.translate(...SEAT);
  ctx.scale(1, 0.26);
  glow(ctx, 0, 0, 104, p.qi, 0.12 + 0.05 * breath + 0.4 * energy);
  ctx.restore();
}

// The slow things (drifting layers, mist, aurora) move less than a pixel between these steps, so that nobody sees that
// they are put together only eight times a second. This keeps three of four frames cheap.
const STEPS = 8;
function still(place, time, energy) {
  const step = Math.floor(time * STEPS);
  if (place.step !== step || Math.abs(place.energy - energy) > 0.3) {
    Object.assign(place, { step, energy });
    const ctx = place.still.canvas.getContext('2d');
    const now = { time: Math.floor(time * STEPS) / STEPS, energy };
    put(ctx, place.sky);
    dial(ctx, place.p, now.time, energy);
    for (const draw of place.back) draw(ctx, now);
    for (const strip of place.edge) put(ctx, strip);
  }
  return place.still;
}

// Paints the layers of a realm ahead of time, for example when the next realm is near.
export function prepareScene(realm) { build(realm); }
export function forgetScenes() { built.clear(); }

export function createScene(realm, width = W, height = H) {
  const fit = (ctx, draw) => {
    ctx.save();
    ctx.scale(width / W, height / H);
    draw();
    ctx.restore();
  };
  const p = PLACES[realm];
  let place = build(realm);
  return {
    back(ctx, { time = 0, energy = 0 } = {}) {
      place = build(realm); // its pictures may have arrived
      fit(ctx, () => {
        put(ctx, still(place, time, energy));
        for (const draw of place.live) draw(ctx, { time, energy });
        arrayLight(ctx, place, time, energy);
        motes(ctx, p.qi, time, energy, 0, 30);
      });
    },
    front(ctx, { time = 0, energy = 0 } = {}) {
      fit(ctx, () => {
        for (const draw of place.front) draw(ctx, { time, energy });
        drift(ctx, place.band, 452, 70, time, 0.28, 0.7);
        motes(ctx, p.qi, time, energy, 30, 46, [20, W - 20, 300, 470]);
      });
    },
  };
}
