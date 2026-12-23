// The four bosses of the high realms. Every one is built from cached parts that move separately.
import { TAU, alpha, at, blend, clamp, easeInOut, easeOut, glow, layer, mix, ribbon, seeded, wave } from './paint.js';

/* Building parts: slow and rich, done once */

const parts = new Map();
let building; // the boss and realm that are drawn right now

// box: [left, top, right, bottom] around the point that the part turns on
function part(name, box, paint, scale = 2) {
  const key = `${building} ${name}`;
  if (!parts.has(key)) {
    const { canvas, ctx } = layer(box[2] - box[0], box[3] - box[1], scale);
    ctx.translate(-box[0], -box[1]);
    ctx.lineCap = ctx.lineJoin = 'round';
    paint(ctx);
    parts.set(key, trimmed({ name, box, canvas }, scale));
  }
  return parts.get(key);
}

// Cuts off the empty border: every pixel that is copied costs time.
function trimmed({ name, box, canvas }, scale) {
  const { width, height } = canvas;
  const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
  let [left, top, right, bottom] = [width, height, 0, 0];
  for (let y = 0, i = 3; y < height; y += 1) for (let x = 0; x < width; x += 1, i += 4) if (data[i] > 2) { left = Math.min(left, x); right = Math.max(right, x + 1); top = Math.min(top, y); bottom = Math.max(bottom, y + 1); }
  if (left >= right) return { name, box, canvas };
  [left, top] = [Math.max(left - 1, 0), Math.max(top - 1, 0)];
  const small = layer((right - left + 1) / scale, (bottom - top + 1) / scale, scale);
  small.ctx.setTransform(1, 0, 0, 1, 0, 0);
  small.ctx.drawImage(canvas, -left, -top);
  const [x, y] = [box[0] + left / scale, box[1] + top / scale];
  return { name, canvas: small.canvas, box: [x, y, x + small.canvas.width / scale, y + small.canvas.height / scale] };
}

// Large soft light. It is painted large and copied without smoothing, which is five times faster than glow().
const auras = new Map();
function aura(ctx, x, y, radius, color, opacity) {
  if (radius < 24) { glow(ctx, x, y, radius, color, opacity); return; }
  if (!auras.has(color)) {
    const big = layer(512, 512, 1);
    glow(big.ctx, 256, 256, 256, color);
    auras.set(color, big.canvas);
  }
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha *= clamp(opacity);
  ctx.drawImage(auras.get(color), x - radius, y - radius, radius * 2, radius * 2);
  ctx.restore();
}

function put(ctx, { canvas, box }, { x = 0, y = 0, turn = 0, sx = 1, sy = Math.abs(sx), opacity = 1, add = false, soft = false } = {}) {
  if (opacity < 0.01) return;
  ctx.save();
  ctx.translate(x, y);
  if (turn) ctx.rotate(turn);
  ctx.scale(sx, sy);
  ctx.globalAlpha *= clamp(opacity);
  if (soft) ctx.imageSmoothingEnabled = false;
  if (add) ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(canvas, box[0], box[1], box[2] - box[0], box[3] - box[1]);
  ctx.restore();
}

const MIRROR = { a: -1, b: 0, c: 0, d: 1, e: 0, f: 0 };
const mirrored = (path) => { const other = new Path2D(); other.addPath(path, MIRROR); return other; };
// The right half of a frontal shape, and the same on the left.
const both = (...halves) => halves.flatMap((half) => { const path = new Path2D(half); return [path, mirrored(path)]; });

// One plate of the body: a dark shape whose edges are lit where they face the light, and lost in shadow below.
function plate(ctx, shapes, { fill, rim, sharp = 0.9, soft = 0.3, shade = 0.55, from = [0, -1], reach = 9 }) {
  const { width, height } = ctx.canvas;
  const canvas = () => layer(width, height, 1);
  const [body, around] = [canvas(), canvas()];
  body.ctx.setTransform(ctx.getTransform());
  for (const shape of [shapes].flat()) body.ctx.fill(shape);
  around.ctx.fillRect(0, 0, width, height);
  around.ctx.globalCompositeOperation = 'destination-out';
  around.ctx.drawImage(body.canvas, 0, 0);
  body.ctx.globalCompositeOperation = 'source-in';
  body.ctx.fillStyle = fill;
  body.ctx.fillRect(-500, -500, 1000, 1000);
  body.ctx.setTransform(1, 0, 0, 1, 0, 0);
  body.ctx.globalCompositeOperation = 'source-atop';
  // The surroundings throw a colored shadow inwards: that is the light on the edge.
  const cast = (color, far, blur) => {
    Object.assign(body.ctx, { shadowColor: color, shadowBlur: blur, shadowOffsetX: width * 2 - from[0] * far, shadowOffsetY: -from[1] * far });
    body.ctx.drawImage(around.canvas, -width * 2, 0);
  };
  cast(alpha('#000000', shade), -reach * 1.6, reach * 2);
  cast(alpha(rim, soft), reach, reach * 1.8);
  cast(alpha(rim, sharp * 0.5), 3.5, 3);
  cast(alpha(rim, sharp), 1.7, 0.6);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(body.canvas, 0, 0);
  ctx.restore();
}

function down(ctx, top, bottom, ...tones) {
  const fill = ctx.createLinearGradient(0, top, 0, bottom);
  tones.forEach((tone, i) => fill.addColorStop(i / (tones.length - 1), tone));
  return fill;
}

// A thin line of light, like a circuit.
function neon(ctx, shapes, color, width = 0.8, strength = 1) {
  ctx.save();
  for (const [wide, blur, tone] of [[width * 2.4, 14, alpha(color, 0.35 * strength)], [width, 5, alpha(blend(color, '#ffffff', 0.35), strength)]]) {
    Object.assign(ctx, { lineWidth: wide, shadowBlur: blur, shadowColor: color, strokeStyle: tone });
    for (const shape of [shapes].flat()) ctx.stroke(shape);
  }
  ctx.restore();
}
function shine(ctx, shapes, color, core = '#ffffff') {
  ctx.save();
  Object.assign(ctx, { shadowBlur: 16, shadowColor: color, fillStyle: color });
  for (const shape of [shapes].flat()) { ctx.fill(shape); ctx.fill(shape); }
  Object.assign(ctx, { shadowBlur: 0, strokeStyle: alpha(core, 0.75), lineWidth: 0.7 });
  for (const shape of [shapes].flat()) ctx.stroke(shape);
  ctx.restore();
}

// A pointed crystal with a lit and a dark side.
function crystal(ctx, [x0, y0], [x1, y1], width, { lit, dark, edge }) {
  const length = Math.hypot(x1 - x0, y1 - y0);
  const [nx, ny] = [(-(y1 - y0) / length) * width / 2, ((x1 - x0) / length) * width / 2];
  const on = (share, side) => [mix(x0, x1, share) + nx * side, mix(y0, y1, share) + ny * side];
  const face = (side) => { const path = new Path2D(); for (const p of [on(0, 0), on(0, side * 0.7), on(0.24, side), on(0.78, side * 0.5), [x1, y1]]) path.lineTo(...p); path.closePath(); return path; };
  const bright = nx < 0 === ny > 0 || ny < 0 ? 1 : -1;
  for (const side of [-1, 1]) {
    const fill = ctx.createLinearGradient(x0, y0, x1, y1);
    const tone = side === bright ? lit : dark;
    fill.addColorStop(0, blend(tone, '#000000', 0.55));
    fill.addColorStop(1, blend(tone, edge, 0.35));
    ctx.fillStyle = fill;
    ctx.fill(face(side));
  }
  ctx.strokeStyle = alpha(edge, 0.95);
  ctx.lineWidth = 0.8;
  ctx.stroke(face(bright));
  ctx.strokeStyle = alpha(edge, 0.35);
  ctx.lineWidth = 0.5;
  ctx.stroke(face(-bright));
}

// The outline of a part filled with light: shown for a moment when a blow lands.
const flash = (of, color) => part(`${of.name} flash`, of.box, (ctx) => {
  ctx.drawImage(of.canvas, of.box[0], of.box[1], of.box[2] - of.box[0], of.box[3] - of.box[1]);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = color;
  ctx.fillRect(-500, -500, 1000, 1000);
}, 1);

// Cracks of light that spread over a part from a few places.
const cracks = (of, starts, color, seed) => part(`${of.name} cracks`, of.box, (ctx) => {
  const next = seeded(seed);
  const lines = [];
  const grow = (x, y, angle, length, width) => {
    const line = new Path2D();
    line.moveTo(x, y);
    for (let i = 0; i < length; i += 1) {
      angle += (next() - 0.5) * 1.15;
      x += Math.cos(angle) * 6; y += Math.sin(angle) * 6;
      line.lineTo(x, y);
      if (next() < 0.3 && length > 3) grow(x, y, angle + (next() < 0.5 ? 1 : -1), length - i - 2, width * 0.6);
    }
    lines.push([line, width]);
  };
  for (const [x, y, count = 4] of starts) for (let i = 0; i < count; i += 1) grow(x, y, (i / count + next() * 0.15) * TAU, 7, 1.3);
  for (const [line, width] of lines) neon(ctx, line, color, width);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(of.canvas, of.box[0], of.box[1], of.box[2] - of.box[0], of.box[3] - of.box[1]);
});

const tones = ({ ridges, light, qi, trim, enemy, qiDeep, mist }) => ({
  ink: blend(ridges[2], '#000000', 0.6), dark: blend(ridges[2], '#000000', 0.15), mid: blend(ridges[2], ridges[1], 0.75), high: blend(ridges[1], ridges[0], 0.7), light, qi, trim, enemy, qiDeep, mist,
});

// Pairs of pointed locks around the centre. list: [direction, length, width, bend]
function spikes(ctx, list, { inner, y: lift }, look) {
  for (const [angle, length, width, bend] of list) {
    const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
    const [x, y] = [dx * inner, dy * inner + lift];
    const [nx, ny] = [-dy * width / 2, dx * width / 2];
    const [mx, my] = [x + dx * length * 0.5 + dy * bend * 0.4, y + dy * length * 0.5 - dx * bend * 0.4];
    plate(ctx, both(`M${x + nx} ${y + ny} Q ${mx + nx} ${my + ny} ${x + dx * length - dy * bend} ${y + dy * length + dx * bend} Q ${mx - nx * 0.7} ${my - ny * 0.7} ${x - nx} ${y - ny} Z`), look);
  }
}

/* Moving */

// Slow when calm, faster in rage. Mixing two waves keeps the motion smooth while rage grows.
const sway = (time, seconds, phase, rage) => mix(wave(time, seconds, phase), wave(time, seconds * 0.45, phase), rage);

// Every boss pulls back while it gathers, then lunges.
function stand(ctx, { time, hurt, windup, rage }, draw) {
  const back = easeInOut(windup / 0.8);
  const lunge = easeOut((windup - 0.8) / 0.2);
  const size = 1 + 0.008 * sway(time, 4.4, 0, rage) - 0.06 * back + 0.12 * lunge - 0.03 * hurt;
  at(ctx, Math.sin(time * 47) * 3.5 * hurt, 3 * sway(time, 5.2, 0.2, rage) - 7 * back + 17 * lunge - 6 * hurt, draw, { scale: size });
}

// The points of a tendril, lock of hair or whisker; the wave runs from the root to the tip.
function strand(x, y, angle, length, { time, seconds = 3.6, phase = 0, curl = 0, swing = 0.12, rage = 0, steps = 9 }) {
  const points = [[x, y]];
  for (let i = 1; i <= steps; i += 1) {
    const turn = angle + curl * (i / steps) ** 1.4 + swing * (0.4 + (2 * i) / steps) * sway(time, seconds, phase - i / (steps * 1.3), rage);
    x += (Math.cos(turn) * length) / steps;
    y += (Math.sin(turn) * length) / steps;
    points.push([x, y]);
  }
  return points;
}
function lock(ctx, points, width, fill, rim, opacity = 0.8) {
  const path = ribbon(points, width);
  ctx.save();
  ctx.fillStyle = alpha(rim, opacity);
  ctx.translate(0, -0.9);
  ctx.fill(path);
  ctx.translate(0, 1.7);
  ctx.fillStyle = fill;
  ctx.fill(path);
  ctx.restore();
}
function trace(ctx, points, color, width = 1) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  points.forEach(([x, y]) => ctx.lineTo(x, y));
  ctx.stroke();
}

/* 虛空之眼 */

const EYE = 'M-1 -30 C 24 -30 50 -18 72 -6 C 54 14 28 31 -1 31 Z';
const OPENING = new Path2D('M-73 -6 C -50 -19 -24 -31 0 -31 C 24 -31 50 -19 73 -6 C 54 15 28 32 0 32 C -28 32 -54 15 -73 -6 Z');

// Orbits, degree marks and constellations: thin lines are cheaper to draw live than as one large picture.
const STARS = Array.from({ length: 26 }, (_, i) => {
  const next = seeded(i + 11);
  const [angle, r] = [(i / 26) * TAU + next() * 0.16, 101 + next() * 17];
  return [Math.cos(angle) * r, Math.sin(angle) * r, 5 + next() * 5];
});
function starChart(ctx, c, turn, strength) {
  at(ctx, 0, -4, () => {
    const arc = (r, from, to, tone, width) => { ctx.strokeStyle = tone; ctx.lineWidth = width; ctx.beginPath(); ctx.arc(0, 0, r, from, to); ctx.stroke(); };
    for (const [from, to] of [[0.2, 2.6], [2.9, 4.4], [4.6, 6.1]]) { arc(131, from, to, alpha(c.qi, 0.16), 3); arc(131, from, to, alpha(c.light, 0.6), 0.6); }
    arc(97, 0, TAU, alpha(c.qi, 0.35), 0.5);
    ctx.setLineDash([0.6, (131 * TAU) / 120 - 0.6]);
    arc(126, 0, TAU, alpha(c.light, 0.45), 4);
    ctx.setLineDash([0.9, (131 * TAU) / 12 - 0.9]);
    arc(124, 0, TAU, alpha(c.light, 0.9), 9);
    ctx.setLineDash([]);
    ctx.strokeStyle = alpha(c.trim, 0.45); ctx.lineWidth = 0.6;
    ctx.beginPath();
    STARS.forEach(([x, y], i) => ctx[i % 6 ? 'lineTo' : 'moveTo'](x, y));
    ctx.stroke();
    ctx.fillStyle = c.light;
    STARS.forEach(([x, y, size], i) => { if (i % 2) glow(ctx, x, y, size * 1.2, c.trim, 0.95); else ctx.fillRect(x - 0.8, y - 0.8, 1.6, 1.6); });
  }, { turn, opacity: strength });
}

// A tilted hoop of broken metal around the eye. side -1: the half behind it, 1: the half in front.
function hoop(ctx, c, side, { radius, flat, high, tilt, turn, pieces }) {
  ctx.save();
  ctx.translate(0, 2);
  ctx.rotate(tilt);
  for (const [from, to] of pieces) {
    let run = [];
    const close = () => {
      if (run.length > 1) {
        const band = new Path2D();
        run.forEach(([x, y]) => band.lineTo(x, y - high / 2));
        const [last, before] = [run.at(-1), run.at(-2)];
        band.lineTo(last[0] + (last[0] - before[0]) * 0.7, last[1]); // a broken, pointed end
        [...run].reverse().forEach(([x, y]) => band.lineTo(x, y + high / 2));
        ctx.fillStyle = side > 0 ? c.dark : c.mid;
        ctx.fill(band);
        trace(ctx, run.map(([x, y]) => [x, y + (side * -high) / 2]), alpha(c.light, side > 0 ? 0.95 : 0.6), 1.1);
        trace(ctx, run.map(([x, y]) => [x, y + (side * high) / 2]), alpha(c.light, 0.25), 0.6);
        ctx.setLineDash([7, 2.5, 1.5, 2.5]);
        trace(ctx, run, alpha(c.trim, side > 0 ? 0.9 : 0.4), 0.9);
        ctx.setLineDash([]);
      }
      run = [];
    };
    for (let a = from; a <= to; a += 0.07) {
      const [x, y] = [Math.cos(a + turn) * radius, Math.sin(a + turn) * radius * flat];
      if (y * side >= 0) run.push([x, y]); else close();
    }
    close();
  }
  ctx.restore();
}

const eyeShell = (c) => part('shell', [-150, -122, 150, 104], (ctx) => {
  const blade = (angle, length, width, bend) => {
    const [x, y] = [Math.sin(angle) * 74, -Math.cos(angle) * 40];
    const [dx, dy] = [Math.sin(angle), -Math.cos(angle)];
    const tip = [x + dx * length + bend[0], y + dy * length + bend[1]];
    const [sx, sy] = [-dy * width / 2, dx * width / 2];
    return new Path2D(`M${x - sx - dx * 24} ${y - sy - dy * 24} Q ${x - sx + dx * length * 0.5} ${y - sy + dy * length * 0.5} ${tip} Q ${x + sx + dx * length * 0.35} ${y + sy + dy * length * 0.35} ${x + sx - dx * 24} ${y + sy - dy * 24} Z`);
  };
  const pair = (...values) => { const path = blade(...values); return [path, mirrored(path)]; };
  const far = { fill: blend(c.mid, c.high, 0.35), rim: c.light, sharp: 0.6, soft: 0.25 };
  const near = { fill: down(ctx, -90, 60, c.mid, c.dark, c.ink), rim: c.light };
  for (const values of [[0.3, 40, 20, [3, -8]], [0.98, 40, 26, [14, -16]], [1.9, 38, 24, [16, 4]], [2.75, 30, 26, [6, 10]]]) plate(ctx, pair(...values), far);
  for (const values of [[0.62, 66, 30, [14, -22]], [1.32, 58, 34, [12, -34]], [2.32, 44, 30, [14, 12]]]) plate(ctx, pair(...values), near);
  plate(ctx, blade(0, 72, 30, [0, -6]), near);
  plate(ctx, blade(Math.PI, 40, 26, [0, 12]), near);
  // Heavy lids in three steps down to the eye
  plate(ctx, both('M-1 -58 C 34 -58 70 -44 100 -14 C 78 22 40 52 -1 54 Z'), { ...near, soft: 0.4 });
  plate(ctx, both('M-1 -46 C 30 -46 60 -32 88 -10 C 66 18 34 42 -1 42 Z'), { fill: down(ctx, -46, 42, c.high, c.dark, c.ink), rim: c.light, sharp: 0.5, soft: 0.2 });
  plate(ctx, both('M-1 -38 C 28 -38 56 -24 82 -8 C 60 16 32 36 -1 36 Z'), { fill: down(ctx, -38, 36, c.ink, '#000000', c.dark), rim: c.light, sharp: 0.35, soft: 0.05 });
  neon(ctx, both('M0 -52 C 32 -52 66 -39 93 -13', 'M12 48 C 40 45 68 26 88 0'), c.trim, 0.5, 0.8);
  neon(ctx, both('M20 -51 L 24 -62 L 34 -72', 'M52 -42 L 62 -50 L 66 -62', 'M84 -22 L 98 -26 L 112 -36', 'M48 39 L 56 48 L 66 54'), c.trim, 0.5, 0.7);
  for (const [x, y] of [[34, -72], [66, -62], [112, -36], [66, 54]]) for (const side of [-1, 1]) glow(ctx, x * side, y, 7, c.trim, 0.9);
  // The opening: everything of the eye itself is drawn below this part.
  ctx.globalCompositeOperation = 'destination-out';
  for (const half of both(EYE)) ctx.fill(half);
  ctx.globalCompositeOperation = 'source-over';
  neon(ctx, both('M0 -30.5 C 24 -30.5 50 -18.5 74 -6'), c.enemy, 0.8);
  neon(ctx, both('M0 31.5 C 28 31.5 54 14.5 74 -6'), c.enemy, 0.5, 0.6);
});

const eyeWhite = (c) => part('white', [-76, -36, 76, 36], (ctx) => {
  const next = seeded(5);
  const fill = ctx.createRadialGradient(0, 0, 20, 0, 0, 74);
  for (const [stop, tone] of [[0, blend(c.enemy, c.ink, 0.35)], [0.35, blend(c.enemy, c.ink, 0.72)], [1, '#020208']]) fill.addColorStop(stop, tone);
  ctx.fillStyle = fill;
  ctx.fillRect(-76, -36, 152, 72);
  for (let i = 0; i < 26; i += 1) { // veins that run in from the corners
    const side = i % 2 ? 1 : -1;
    let [x, y] = [side * 74, -6 + (next() - 0.5) * 10];
    const goal = (next() - 0.5) * 46;
    const line = [[x, y]];
    for (let s = 1; s < 7; s += 1) { x -= side * (5 + next() * 3); y = mix(y, goal, 0.2) + (next() - 0.5) * 4; line.push([x, y]); }
    trace(ctx, line, alpha(c.enemy, 0.2 + next() * 0.45), 0.35 + next() * 0.7);
  }
  for (let i = 0; i < 70; i += 1) { ctx.fillStyle = alpha(c.light, 0.2 + next() * 0.7); ctx.fillRect((next() - 0.5) * 146, (next() - 0.5) * 60, 0.8, 0.8); }
});

const iris = (c) => part('iris', [-36, -36, 36, 36], (ctx) => {
  const next = seeded(8);
  const fill = ctx.createRadialGradient(0, 0, 4, 0, 0, 33);
  for (const [stop, tone] of [[0, '#ffffff'], [0.25, blend(c.enemy, '#ffffff', 0.5)], [0.55, c.enemy], [0.85, blend(c.enemy, c.qiDeep, 0.7)], [1, c.ink]]) fill.addColorStop(stop, tone);
  ctx.fillStyle = fill;
  ctx.beginPath(); ctx.arc(0, 0, 33, 0, TAU); ctx.fill();
  for (let i = 0; i < 130; i += 1) {
    const a = (i / 130) * TAU + next() * 0.05;
    const [from, to] = [8 + next() * 9, 22 + next() * 10];
    const bend = (next() - 0.5) * 0.12;
    trace(ctx, [[Math.cos(a) * from, Math.sin(a) * from], [Math.cos(a + bend) * to, Math.sin(a + bend) * to]], next() < 0.55 ? alpha(c.ink, 0.75) : alpha('#ffffff', 0.5), 0.4 + next() * 0.9);
  }
  ctx.strokeStyle = '#000000'; ctx.lineWidth = 2.6; ctx.beginPath(); ctx.arc(0, 0, 33, 0, TAU); ctx.stroke();
  const ring = new Path2D(); ring.arc(0, 0, 20.5, 0, TAU);
  neon(ctx, ring, c.trim, 0.5, 0.7);
});

const lid = (c) => part('lid', [-86, -50, 86, 4], (ctx) => {
  plate(ctx, both('M-1 -48 L 84 -48 L 78 -8 C 50 -4 24 2 -1 2 Z'), { fill: down(ctx, -40, 0, c.ink, c.dark), rim: c.light, sharp: 0.1, soft: 0.05 });
  neon(ctx, both('M0 1 C 24 1 50 -5 76 -9'), c.enemy, 0.7);
});

const TENDRILS = [ // x, y, direction, length, curl, width, phase
  [50, 30, 1.15, 116, 1.6, 23, 0.1], [30, 36, 1.45, 100, -1.7, 19, 0.45], [80, 12, 0.45, 104, 1.5, 21, 0.7], [90, -8, 0, 78, -1.7, 15, 0.3], [12, 40, 1.75, 104, 1.5, 17, 0.85], [66, 22, 0.8, 122, -1.1, 17, 0.55],
];

function drawEye(ctx, { time, hurt, windup, rage, colors }) {
  const c = tones(colors);
  const turn = time * 0.07;
  const hoops = [
    { radius: 146, flat: 0.31, high: 11, tilt: -0.2 + 0.03 * sway(time, 9, 0, rage), turn: turn * 1.6, pieces: [[0, 1.4], [1.62, 2.4], [2.75, 4.3], [4.5, 6]] },
    { radius: 126, flat: 0.36, high: 7, tilt: 0.3 + 0.04 * sway(time, 11, 0.4, rage), turn: -turn * 2.2, pieces: [[0, 2.1], [2.4, 3.6], [3.8, 5.9]] },
  ];
  stand(ctx, { time, hurt, windup, rage }, () => {
    starChart(ctx, c, turn * 0.6, 0.75 + 0.25 * windup);
    for (const [x, y, angle, length, curl, width, phase] of TENDRILS) {
      for (const side of [-1, 1]) {
        const points = strand(x * side, y, side > 0 ? angle : Math.PI - angle, length * (side > 0 ? 1 : 0.92), { time, phase: phase + side * 0.12, curl: curl * side * (1 - 0.5 * windup), rage, seconds: 4.2, swing: 0.13 });
        lock(ctx, points, width, c.ink, c.light, 0.55);
        trace(ctx, points.slice(1, 8), alpha(c.enemy, 0.18 + 0.5 * windup + 0.25 * rage), 0.8);
      }
    }
    for (const which of hoops) hoop(ctx, c, -1, which);
    ctx.save();
    ctx.clip(OPENING);
    put(ctx, eyeWhite(c));
    const look = [9 * sway(time, 7.3, 0, rage * 0.5) * (1 - windup), 3 + 2.5 * wave(time, 5.1) + 3 * windup];
    aura(ctx, ...look, 58, c.enemy, 0.5 + 0.3 * windup + 0.15 * rage);
    put(ctx, iris(c), { x: look[0], y: look[1], turn: time * 0.05, sx: 1 + 0.03 * wave(time, 3.7) - 0.06 * hurt });
    const slit = mix(6.5, 2.4, windup) + 1.2 * sway(time, 3.1, 0, rage);
    ctx.fillStyle = '#000000';
    ctx.beginPath(); ctx.moveTo(look[0], look[1] - 25);
    ctx.quadraticCurveTo(look[0] + slit * 2, look[1], look[0], look[1] + 25);
    ctx.quadraticCurveTo(look[0] - slit * 2, look[1], look[0], look[1] - 25);
    ctx.fill();
    aura(ctx, look[0] - 9, look[1] - 11, 9, c.light, 0.9);
    // Blinks every 6.4 s; frowns while it gathers; squints when hit
    const blink = Math.max(1 - Math.abs(((time % 6.4) - 6) / 0.16), 0);
    put(ctx, lid(c), { y: -31 + 56 * clamp(Math.max(blink, 0.22 * (1 - windup) * (1 - rage), hurt * 0.6)) });
    ctx.restore();
    const shell = eyeShell(c);
    put(ctx, shell);
    put(ctx, cracks(shell, [[-58, -40], [62, 30], [30, -52], [-78, 10]], c.enemy, 21), { opacity: rage * (0.75 + 0.25 * wave(time, 1.3)), add: true });
    put(ctx, flash(shell, c.light), { opacity: hurt * 0.4, add: true });
    for (const which of hoops) hoop(ctx, c, 1, which);
    aura(ctx, look[0], look[1], 40 + 70 * windup, c.enemy, 0.18 + 0.6 * windup);
  });
}

/* 冰魄麒麟 */

// Light that comes up from deep in the mouth
function throat(ctx, halves, y, radius, color) {
  const fill = ctx.createRadialGradient(0, y, 0, 0, y, radius);
  for (const [stop, tone] of [[0, blend(color, '#ffffff', 0.35)], [0.3, color], [1, alpha(color, 0)]]) fill.addColorStop(stop, tone);
  ctx.fillStyle = fill;
  for (const half of halves) ctx.fill(half);
}
// Narrow eyes that burn: hot at the inner corner, a hairline pupil
function burning(ctx, shape, color, pupil) {
  shine(ctx, both(shape), color, color);
  for (const half of both(shape)) {
    ctx.save();
    ctx.clip(half);
    for (const side of [-1, 1]) glow(ctx, 22 * side, -3, 15, '#ffffff', 0.8);
    ctx.restore();
  }
  ctx.fillStyle = '#000000';
  for (const half of both(pupil)) ctx.fill(half);
}

const scales = (ctx, box, size, color, inside) => {
  ctx.save();
  if (inside) { const area = new Path2D(); for (const shape of [inside].flat()) area.addPath(shape); ctx.clip(area); }
  ctx.strokeStyle = color; ctx.lineWidth = 0.6;
  for (let row = 0, y = box[1]; y < box[3]; y += size * 0.62, row += 1) {
    for (let x = box[0] + (row % 2) * size / 2; x < box[2]; x += size) { ctx.beginPath(); ctx.arc(x, y, size / 2, 0.15, Math.PI - 0.15); ctx.stroke(); }
  }
  ctx.restore();
};

const qilinAntler = (c) => part('antler', [0, -112, 104, 14], (ctx) => {
  const ice = { lit: blend(c.high, c.light, 0.45), dark: c.dark, edge: c.light };
  crystal(ctx, [21, -21], [16, -70], 9, ice);
  crystal(ctx, [48, -52], [96, -62], 9, ice);
  crystal(ctx, [36, -44], [72, -24], 7, ice);
  crystal(ctx, [58, -64], [58, -104], 8, ice);
  crystal(ctx, [4, 6], [40, -52], 15, ice);
  crystal(ctx, [34, -42], [68, -76], 12, ice);
  crystal(ctx, [62, -68], [92, -110], 10, ice);
  neon(ctx, new Path2D('M8 0 L 37 -47 L 65 -72 L 86 -102'), c.qi, 0.6);
  neon(ctx, new Path2D('M48 -53 L 84 -60 M36 -45 L 60 -31 M58 -66 L 58 -92'), c.qi, 0.4, 0.8);
});

const qilinChest = (c) => part('chest', [-92, -6, 92, 128], (ctx) => {
  const body = { fill: down(ctx, 10, 120, c.mid, c.dark, c.ink), rim: c.light, sharp: 0.6, soft: 0.25 };
  plate(ctx, both('M-1 30 C 28 30 46 40 57 58 C 65 78 62 104 46 128 L -1 128 Z'), body);
  const chest = both('M-1 40 C 18 42 32 50 40 66 C 46 88 38 112 28 128 L -1 128 Z');
  plate(ctx, chest, { ...body, fill: down(ctx, 40, 124, c.high, c.mid, c.dark), sharp: 0.45 });
  scales(ctx, [-90, 24, 90, 128], 11, alpha(c.light, 0.16), both('M36 44 C 60 58 66 96 46 128 L 40 128 Z'));
  for (let i = 0; i < 6; i += 1) plate(ctx, both(`M-1 ${56 + i * 13} C 12 ${58 + i * 13} 26 ${56 + i * 13} 37 ${50 + i * 13} C 36 ${60 + i * 13} 20 ${70 + i * 13} -1 ${70 + i * 13} Z`), { fill: c.mid, rim: c.light, sharp: 0.4, soft: 0.12, reach: 5 });
  // Thick fur around the neck
  spikes(ctx, [[0.2, 60, 30, -12], [0.55, 66, 32, -14], [0.9, 66, 30, -14], [1.2, 56, 26, -10]], { inner: 26, y: 26 }, { fill: c.dark, rim: c.light, sharp: 0.85, soft: 0.25 });
  spikes(ctx, [[0.38, 46, 26, -10], [0.75, 52, 28, -12], [1.08, 48, 24, -10]], { inner: 26, y: 26 }, { fill: c.mid, rim: c.light, sharp: 0.7, soft: 0.25 });
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fillStyle = down(ctx, 86, 127, '#000000', alpha('#000000', 0));
  ctx.fillRect(-100, -20, 200, 160);
});

const qilinJaw = (c) => part('jaw', [-40, 34, 40, 124], (ctx) => {
  const ice = { lit: blend(c.high, c.light, 0.4), dark: c.dark, edge: c.light };
  for (const [x, y, length] of [[20, 68, 24], [12, 74, 34], [0, 78, 46]]) for (const side of x ? [-1, 1] : [1]) crystal(ctx, [x * side, y - 8], [x * side * 1.1, y + length], 8, ice);
  plate(ctx, both('M-1 50 L 26 42 C 33 54 28 68 18 77 C 12 82 6 84 -1 85 Z'), { fill: down(ctx, 44, 84, c.high, c.dark), rim: c.light, sharp: 0.5 });
  ctx.fillStyle = '#000000';
  for (const half of both('M-1 40 L 25 42 C 26 56 14 68 -1 69 Z')) ctx.fill(half);
  throat(ctx, both('M0 40 L 25 42 C 26 56 14 68 0 69 Z'), 62, 26, c.qi);
  ctx.fillStyle = blend(c.light, c.high, 0.25);
  for (const half of both('M13 66 L 19 60 L 18 50 Z', 'M4 69 L 9 68 L 7 60 Z')) ctx.fill(half);
});

const qilinHead = (c) => part('head', [-100, -78, 100, 72], (ctx) => {
  const body = { fill: down(ctx, -56, 50, c.high, c.mid, c.dark), rim: c.light };
  const back = { fill: down(ctx, -46, 44, c.mid, c.ink), rim: c.light, sharp: 0.85, soft: 0.25 };
  plate(ctx, both('M28 -34 C 46 -50 70 -56 96 -50 C 82 -34 60 -22 38 -18 Z'), back); // ears
  plate(ctx, both('M36 -14 C 56 -18 74 -18 94 -28 C 82 -6 62 6 40 12 Z', 'M36 6 C 54 8 68 10 84 6 C 72 24 54 32 32 30 Z', 'M30 24 C 42 30 52 36 62 46 C 48 48 36 46 24 42 Z'), back);
  ctx.strokeStyle = alpha(c.light, 0.3); ctx.lineWidth = 0.6;
  for (const line of both('M40 -26 C 58 -36 74 -42 90 -47', 'M44 -4 C 60 -8 74 -14 88 -24', 'M42 16 C 56 18 68 14 80 9')) ctx.stroke(line);
  const skull = both('M-1 -58 C 10 -57 23 -50 32 -39 C 42 -28 47 -16 45 -3 C 44 9 40 19 33 27 C 29 33 28 40 25 46 L -1 48 Z');
  plate(ctx, skull, body);
  scales(ctx, [-48, -44, 48, 40], 7, alpha(c.light, 0.2), skull);
  // Ridge from the forehead down the nose
  plate(ctx, both('M-1 -44 C 6 -40 9 -26 8 -10 C 9 4 14 13 21 21 C 26 28 27 38 23 45 L -1 48 Z'), { fill: down(ctx, -44, 46, blend(c.high, c.light, 0.18), c.mid, c.mid), rim: c.light, sharp: 0.6, soft: 0.3 });
  ctx.fillStyle = '#000000';
  for (const half of both('M7 -2 C 14 -16 28 -24 45 -24 C 45 -8 32 8 13 7 Z')) ctx.fill(half);
  plate(ctx, both('M12 9 C 24 8 34 2 43 -8 C 42 6 36 16 28 22 C 22 18 16 14 12 9 Z'), { ...body, sharp: 0.5, reach: 5 }); // cheekbone
  plate(ctx, both('M2 -10 C 12 -22 28 -31 58 -47 C 54 -33 50 -23 43 -17 C 30 -17 18 -11 8 -1 Z'), { ...body, soft: 0.5, reach: 6 }); // brow
  plate(ctx, both('M-1 17 C 6 15 13 18 18 24 C 22 30 19 36 12 36 C 8 36 4 35 -1 37 Z'), { ...body, fill: c.mid, reach: 5 });
  ctx.fillStyle = '#000000';
  for (const half of both('M6 31 C 8 25 14 24 17 28 C 13 28 10 29 6 31 Z')) ctx.fill(half);
  // Fangs behind the lip
  const bone = { fill: down(ctx, 42, 68, blend(c.light, c.high, 0.35), c.light), rim: '#ffffff', sharp: 0.5, shade: 0.3, reach: 3 };
  plate(ctx, both('M16 42 L 25 42 C 25 54 22 62 18 68 C 16 60 15 52 16 42 Z', 'M8 42 L 13 42 L 10 53 Z', 'M1.5 42 L 6 42 L 4 50 Z'), bone);
  plate(ctx, both('M-1 35 C 8 37 18 36 27 28 C 33 34 32 43 27 48 C 19 44 8 43 -1 46 Z'), { ...body, fill: down(ctx, 30, 48, c.high, c.dark), reach: 4 });
  // Crest and the gem in the forehead
  const ice = { lit: blend(c.high, c.light, 0.5), dark: c.dark, edge: c.light };
  for (const side of [-1, 1]) { crystal(ctx, [12 * side, -48], [20 * side, -70], 8, ice); crystal(ctx, [5 * side, -50], [7 * side, -76], 8, ice); }
  shine(ctx, new Path2D('M0 -56 L 6 -40 L 0 -22 L -6 -40 Z'), c.qi);
  neon(ctx, both('M0 -20 L 0 12', 'M7 -40 L 16 -40 L 26 -34', 'M3 4 L 12 16 L 13 21', 'M31 24 L 40 12 L 42 2'), c.qi, 0.5, 0.8);
});

const qilinEyes = (c) => part('eyes', [-56, -34, 56, 14], (ctx) => {
  burning(ctx, 'M11 2 C 19 -6 28 -11 41 -14 C 37 -6 27 2 14 4 Z', c.enemy, 'M26 -8 L 27.6 -8.4 C 27.6 -4 27 -1 25.6 1 C 25 -2 25.2 -5 26 -8 Z');
});

const MANE = [ // x, y, direction, length, curl, width, tone, phase
  [24, -40, -1.05, 78, 0.9, 20, 0, 0], [50, 40, 0.7, 92, -1.3, 26, 0, 0.5], [44, 20, 0.25, 108, -1.1, 28, 1, 0.3], [40, -6, -0.1, 112, -0.9, 28, 0, 0.15], [36, -28, -0.5, 92, 0.8, 24, 1, 0.8], [40, 48, 1.05, 82, -1.2, 22, 1, 0.65], [30, 56, 1.3, 70, 0.7, 18, 0, 0.9],
];

function drawQilin(ctx, { time, hurt, windup, rage, colors }) {
  const c = tones(colors);
  stand(ctx, { time, hurt, windup, rage }, () => {
    ctx.translate(0, 8);
    const nod = 1.6 * sway(time, 4.4, 0.3, rage);
    for (const [x, y, angle, length, curl, width, tone, phase] of MANE) {
      for (const side of [-1, 1]) {
        const points = strand(x * side, y + nod * 0.5, side > 0 ? angle : Math.PI - angle, length * (1 + 0.12 * windup), { time, phase: phase + side * 0.07, curl: curl * side, rage, seconds: 3.8, swing: 0.13 });
        lock(ctx, points, width, tone ? c.mid : c.dark, c.light, 0.85);
        trace(ctx, points.slice(1, 9), alpha(tone ? c.qi : c.light, tone ? 0.4 + 0.4 * windup : 0.16), 0.7);
      }
    }
    put(ctx, qilinChest(c));
    for (const side of [-1, 1]) put(ctx, qilinAntler(c), { x: 22 * side, y: -40 + nod, sx: side * 1.02, turn: 0.012 * side * sway(time, 5.3, 0.1, rage) });
    const open = 2 + 1.5 * sway(time, 4.4, 0.1, rage) + 9 * windup;
    put(ctx, qilinJaw(c), { y: nod + open });
    const head = qilinHead(c);
    put(ctx, head, { y: nod });
    put(ctx, qilinEyes(c), { y: nod });
    for (const side of [-1, 1]) aura(ctx, 25 * side, -6 + nod, 22 + 16 * windup + 6 * rage, c.enemy, 0.55 + 0.4 * windup);
    aura(ctx, 0, -40 + nod, 20 + 16 * windup, c.qi, 0.6 + 0.2 * wave(time, 3.1) + 0.3 * windup);
    put(ctx, cracks(head, [[-22, -36], [30, 12], [14, -30]], c.enemy, 33), { y: nod, opacity: rage * (0.75 + 0.25 * wave(time, 1.3)), add: true });
    put(ctx, flash(head, c.light), { y: nod, opacity: hurt * 0.5, add: true });
    aura(ctx, 0, 116, 70, c.mist, 0.22 + 0.06 * wave(time, 6.1));
    // Breath of ice: puffs that sink from the mouth, with splinters in them
    for (let i = 0; i < 8; i += 1) {
      const age = (time / 3.2 + i / 8) % 1;
      const side = i % 2 ? 1 : -1;
      const [x, y] = [side * (6 + 46 * age ** 1.3 + 5 * wave(age, 0.8, i / 5)), 58 + nod + open + 62 * age];
      const strength = Math.sin(age * Math.PI) * (0.42 + 0.5 * windup);
      aura(ctx, x, y, 12 + 26 * age, i % 3 ? c.mist : c.qi, strength);
      at(ctx, x * 1.15, y + 6, () => { ctx.fillStyle = c.light; ctx.beginPath(); ctx.moveTo(0, -3.4); ctx.lineTo(1.1, 0); ctx.lineTo(0, 3.4); ctx.lineTo(-1.1, 0); ctx.fill(); }, { turn: i + time * 0.6, opacity: strength * 2.6 });
    }
    aura(ctx, 0, 54 + open, 26 + 60 * windup, c.qi, 0.25 + 0.65 * windup);
  });
}

/* 巨靈神將 */

const HEAD = [0, -54];
const armor = (ctx, c, top, bottom) => ({ fill: down(ctx, top, bottom, blend(c.mid, c.high, 0.4), c.dark, c.ink), rim: c.light });

const halo = (c) => part('halo', [-124, -124, 124, 124], (ctx) => {
  for (const [count, inner, outer, width, opacity, shift] of [[22, 78, 120, 19, 0.6, 0], [22, 78, 104, 13, 1, 0.14]]) {
    for (let i = 0; i < count; i += 1) {
      at(ctx, 0, 0, () => {
        const tip = outer * [1, 0.9, 0.95][i % 3];
        const flame = new Path2D(`M${-width / 2} ${-inner} C ${-width * 0.8} ${-inner - 14} ${width * 0.35} ${-inner - 15} ${width * 0.85} ${-tip} C ${width * 1.1} ${-inner - 17} ${width} ${-inner - 7} ${width / 2} ${-inner} Z`);
        ctx.fillStyle = down(ctx, -tip, -inner, alpha(c.trim, 0.25 * opacity), alpha(c.trim, opacity), alpha(c.qi, opacity));
        ctx.fill(flame);
        ctx.strokeStyle = alpha(c.light, 0.7 * opacity); ctx.lineWidth = 0.7; ctx.stroke(flame);
      }, { turn: (i / count) * TAU + shift });
    }
  }
  const circle = (r) => { const path = new Path2D(); path.arc(0, 0, r, 0, TAU); return path; };
  ctx.strokeStyle = c.ink; ctx.lineWidth = 12; ctx.stroke(circle(73));
  neon(ctx, circle(79.5), c.trim, 1.4);
  neon(ctx, circle(66.5), c.trim, 0.8);
  for (let i = 0; i < 72; i += 1) at(ctx, 0, 0, () => { ctx.fillStyle = i % 9 ? alpha(c.qi, 0.6) : c.light; ctx.fillRect(-0.5, i % 9 ? -75 : -77, 1, i % 9 ? 3 : 8); }, { turn: (i / 72) * TAU });
});

const torso = (c) => part('torso', [-128, -76, 128, 130], (ctx) => {
  const metal = armor(ctx, c, -50, 100);
  // Body under the armor, thighs under two long plates, a cloth between them
  plate(ctx, both('M-1 -40 L 40 -42 C 66 -40 80 -24 80 -2 C 78 26 62 46 50 64 C 58 84 74 104 84 130 L -1 130 Z'), { fill: c.ink, rim: c.light, sharp: 0.5, soft: 0.1 });
  plate(ctx, both('M-1 74 L 15 76 C 14 96 16 114 20 130 L -1 130 Z'), { fill: down(ctx, 74, 130, blend(c.trim, c.ink, 0.72), c.ink), rim: c.trim, sharp: 0.6, soft: 0.1 });
  const thigh = both('M14 74 C 30 78 46 72 55 62 C 72 84 86 108 94 130 L 24 130 C 20 112 14 94 14 74 Z');
  plate(ctx, thigh, { ...armor(ctx, c, 60, 128), sharp: 0.8 });
  scales(ctx, [-100, 70, 100, 134], 8, alpha(c.light, 0.28), thigh);
  neon(ctx, both('M18 78 C 20 98 24 114 28 130'), c.enemy, 0.5, 0.6);
  // Belly bands
  for (const [y, wide] of [[60, 49], [49, 54], [38, 60]]) plate(ctx, both(`M-1 ${y - 4} C 20 ${y - 3} 38 ${y - 8} ${wide} ${y - 15} L ${wide - 4} ${y + 1} C 36 ${y + 8} 18 ${y + 12} -1 ${y + 12} Z`), { ...metal, fill: c.dark, sharp: 0.7, reach: 5 });
  // Breast plates
  plate(ctx, both('M2 -24 C 24 -36 52 -34 74 -18 C 76 6 60 30 30 37 C 13 37 4 24 2 8 Z'), { ...metal, soft: 0.4 });
  plate(ctx, both('M12 -15 C 28 -25 48 -23 62 -10 C 62 7 50 22 30 27 C 18 24 12 12 12 0 Z'), { ...metal, fill: down(ctx, -20, 28, c.dark, c.ink), sharp: 0.4, soft: 0.1 });
  neon(ctx, both('M20 -10 C 32 -17 45 -14 55 -5 C 54 7 45 15 33 19 L 26 25', 'M55 -5 L 66 -9'), c.enemy, 0.5, 0.75);
  // The mirror over the heart, with the eight trigrams
  const disc = (r) => { const path = new Path2D(); path.arc(0, 14, r, 0, TAU); return path; };
  plate(ctx, disc(22), metal);
  plate(ctx, disc(17.5), { ...metal, fill: '#000000', sharp: 0.3, soft: 0.05 });
  neon(ctx, [disc(16.5), disc(5)], c.enemy, 0.5);
  for (let i = 0; i < 8; i += 1) {
    at(ctx, 0, 14, () => {
      for (let bar = 0; bar < 3; bar += 1) neon(ctx, new Path2D((i >> bar) & 1 ? `M-3.4 ${-8 - bar * 2.4} L 3.4 ${-8 - bar * 2.4}` : `M-3.4 ${-8 - bar * 2.4} L -0.9 ${-8 - bar * 2.4} M0.9 ${-8 - bar * 2.4} L 3.4 ${-8 - bar * 2.4}`), c.enemy, 0.8);
    }, { turn: (i / 8) * TAU });
  }
  // Belt clasp: the horned head of a beast that bites the belt
  plate(ctx, both('M-1 57 L 9 60 C 18 60 26 54 28 43 C 37 54 35 68 25 73 C 25 83 17 94 6 98 L -1 100 Z'), { ...metal, soft: 0.5, reach: 6 });
  plate(ctx, both('M-1 68 C 6 70 14 67 24 60 C 22 70 14 75 7 74 L 5 82 L -1 84 Z'), { ...metal, fill: c.mid, reach: 4 });
  shine(ctx, both('M8 77 L 18 71 L 14 78 Z'), c.enemy);
  ctx.fillStyle = '#000000'; for (const half of both('M-1 86 C 6 85 12 84 17 81 C 15 89 9 95 -1 97 Z')) ctx.fill(half);
  ctx.fillStyle = blend(c.light, c.high, 0.2); for (const half of both('M8 84.5 L 12.5 83 L 10 92 Z')) ctx.fill(half);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fillStyle = down(ctx, 92, 129, '#000000', alpha('#000000', 0));
  ctx.fillRect(-130, -80, 260, 220);
});

// Drawn after the lower arms, which grow out from under them
const shoulders = (c) => part('shoulders', [-128, -80, 128, 40], (ctx) => {
  const metal = armor(ctx, c, -50, 100);
  // Shoulders: three plates with raised points
  plate(ctx, both('M66 4 C 82 6 96 2 108 -6 C 106 14 94 28 80 32 C 74 22 70 12 66 4 Z'), { ...metal, fill: c.ink });
  plate(ctx, both('M58 -12 C 78 -10 98 -16 112 -28 C 114 -6 100 12 80 16 C 74 4 68 -6 58 -12 Z'), { ...metal, fill: c.dark });
  plate(ctx, both('M34 -42 C 48 -60 66 -62 80 -56 C 94 -52 106 -58 114 -74 C 118 -46 106 -18 82 -6 C 72 -20 56 -30 34 -28 Z'), { ...metal, soft: 0.5 });
  plate(ctx, both('M50 -44 C 62 -52 76 -46 90 -46 C 98 -46 104 -50 108 -56 C 106 -38 96 -24 81 -16 C 74 -28 62 -36 50 -38 Z'), { ...metal, fill: c.dark, sharp: 0.45, soft: 0.1, reach: 5 });
  neon(ctx, both('M60 -42 C 72 -44 86 -38 98 -42 M72 -34 C 80 -30 86 -32 92 -34'), c.enemy, 0.5, 0.75);
  // Collar
  plate(ctx, both('M-1 -26 L 12 -38 L 30 -56 C 40 -48 46 -38 44 -28 C 30 -24 14 -14 -1 -6 Z'), metal);
});

const helmet = (c) => part('helmet', [-80, -152, 80, -8], (ctx) => {
  const metal = armor(ctx, c, -116, -30);
  plate(ctx, both('M24 -72 C 44 -78 58 -98 58 -130 C 72 -104 66 -76 48 -62 C 40 -56 32 -54 24 -54 Z', 'M24 -62 C 40 -62 54 -68 64 -80 C 63 -60 48 -46 24 -46 Z'), { ...metal, fill: c.dark }); // wings
  neon(ctx, both('M32 -66 C 48 -72 58 -84 60 -104'), c.enemy, 0.5, 0.6);
  plate(ctx, both('M20 -66 L 33 -70 C 42 -52 46 -38 46 -20 C 38 -27 28 -28 14 -24 Z'), { ...metal, fill: c.ink }); // neck guard
  ctx.fillStyle = '#000000';
  for (const half of both('M-1 -86 L 26 -84 C 26 -60 18 -42 9 -30 L -1 -24 Z')) ctx.fill(half);
  plate(ctx, both('M-1 -114 C 17 -114 30 -101 31 -78 L 28 -72 L -1 -76 Z'), { ...metal, soft: 0.45 });
  plate(ctx, both('M-1 -114 L 7 -111 C 5 -122 3 -134 0 -150 Z'), { ...metal, reach: 3 });
  plate(ctx, both('M-1 -114 C 6 -112 8 -102 7 -90 L 4 -80 L -1 -76 Z'), { ...metal, reach: 3 }); // crest
  plate(ctx, both('M24 -76 L 32 -80 C 36 -62 31 -42 11 -25 C 8 -29 8 -33 10 -38 C 18 -50 22 -62 24 -76 Z'), metal); // cheek guards
  plate(ctx, both('M-1 -78 C 12 -82 28 -86 46 -102 C 42 -84 34 -73 24 -67 C 15 -70 9 -69 4 -63 L 2 -50 L -1 -46 Z'), { ...metal, soft: 0.6 }); // brow and nose guard
  shine(ctx, new Path2D('M0 -100 L 4 -89 L 0 -76 L -4 -89 Z'), c.enemy);
  neon(ctx, both('M10 -83 C 20 -86 30 -90 38 -96'), c.enemy, 0.4, 0.7);
});

const generalEyes = (c) => part('eyes', [-34, -78, 34, -46], (ctx) => {
  shine(ctx, both('M5 -56 C 10 -61 15 -64 23 -66 C 20 -59 14 -55 7 -54 Z'), c.enemy);
});

// A tapering part of an arm that swells in its upper half.
const limb = ([x0, y0], [x1, y1], from, to) => {
  const length = Math.hypot(x1 - x0, y1 - y0);
  const [ux, uy] = [(x1 - x0) / length, (y1 - y0) / length];
  const p = (along, across) => `${x0 + ux * along - uy * across} ${y0 + uy * along + ux * across}`;
  return new Path2D(`M${p(-3, -from / 2)} C ${p(length * 0.3, -from * 0.68)} ${p(length * 0.7, -to * 0.62)} ${p(length, -to / 2)} L ${p(length + 2, 0)} L ${p(length, to / 2)} C ${p(length * 0.7, to * 0.62)} ${p(length * 0.3, from * 0.68)} ${p(-3, from / 2)} Z`);
};
function arm(ctx, c, elbow, hand) {
  const metal = armor(ctx, c, -60, 80);
  const upper = limb([0, 0], elbow, 32, 27);
  plate(ctx, upper, { ...metal, fill: c.ink, sharp: 0.9 });
  scales(ctx, [-20, -70, 90, 90], 6, alpha(c.light, 0.25), upper);
  const share = (t) => [mix(elbow[0], hand[0], t), mix(elbow[1], hand[1], t)];
  plate(ctx, limb(elbow, hand, 28, 17), metal);
  plate(ctx, limb(share(0.42), share(0.88), 27, 21), { ...metal, reach: 5 });
  neon(ctx, new Path2D(`M${share(0.2)} L ${share(0.8)}`), c.enemy, 0.6, 0.9);
  // Pointed guard on the elbow
  const [ax, ay] = [elbow[0] - (hand[0]) / 2, elbow[1] - (hand[1]) / 2];
  const far = Math.hypot(ax, ay);
  at(ctx, ...elbow, () => plate(ctx, new Path2D('M-13 -12 C -4 -17 8 -14 26 0 C 8 14 -4 17 -13 12 C -8 4 -8 -4 -13 -12 Z'), { ...metal, reach: 5 }), { turn: Math.atan2(ay / far, ax / far) });
}
const fist = (ctx, c, [x, y], turn) => at(ctx, x, y, () => {
  plate(ctx, new Path2D('M-11 -8 C -6 -13 6 -13 11 -7 C 13 -2 13 4 10 8 C 4 12 -6 12 -11 8 C -13 3 -13 -3 -11 -8 Z'), { fill: c.dark, rim: c.light, reach: 4 });
  for (const row of [-7.5, -2.8, 1.9, 6.4]) plate(ctx, new Path2D(`M-10 ${row - 2} C -4 ${row - 4} 5 ${row - 4} 9 ${row - 1.6} C 10 ${row} 9 ${row + 2} 8 ${row + 2.2} L -9 ${row + 2.4} Z`), { fill: c.mid, rim: c.light, sharp: 0.7, reach: 2 });
}, { turn });
const RAISED = [[44, 26], [64, -34]];
const LOW = [[36, 40], [6, 72]];
const PALM = [[40, 40], [14, 84]];

const halberdArm = (c) => part('halberd', [-20, -150, 124, 150], (ctx) => {
  const metal = { fill: c.dark, rim: c.light };
  ctx.save();
  ctx.translate(...RAISED[1]);
  ctx.rotate(0.07);
  plate(ctx, new Path2D('M-2.4 -60 L 2.4 -60 L 2.4 150 L 0 162 L -2.4 150 Z'), { ...metal, from: [1, -0.3], reach: 2 });
  const steel = { fill: down(ctx, -110, -40, blend(c.high, c.light, 0.3), c.mid, c.dark), rim: c.light, reach: 5 };
  plate(ctx, new Path2D('M0 -108 C 6 -92 9 -80 4 -60 L -4 -60 C -9 -80 -6 -92 0 -108 Z'), steel);
  plate(ctx, both('M3 -68 L 11 -71 C 13 -82 19 -92 30 -100 C 23 -84 22 -60 33 -38 C 20 -44 13 -52 11 -62 L 3 -60 Z'), steel);
  plate(ctx, new Path2D('M-5 -59 L 5 -59 L 3 -42 L -3 -42 Z'), metal);
  neon(ctx, new Path2D('M0 -98 L 0 -62'), c.enemy, 0.7);
  neon(ctx, both('M24 -90 C 17 -76 17 -60 25 -45'), c.enemy, 0.6);
  // A tassel under the blade
  for (const [x, length] of [[-3, 26], [0, 32], [3, 27]]) { ctx.fillStyle = blend(c.trim, c.ink, 0.4); ctx.fill(ribbon([[x, -43], [x * 1.6 + 1, -43 + length * 0.5], [x * 2.4 + 4, -43 + length]], 4)); }
  ctx.restore();
  arm(ctx, c, ...RAISED);
  fist(ctx, c, RAISED[1], 0.07);
});
const swordArm = (c) => part('sword', [-20, -160, 124, 60], (ctx) => {
  const metal = { fill: c.dark, rim: c.light };
  ctx.save();
  ctx.translate(...RAISED[1]);
  ctx.rotate(0.12);
  plate(ctx, new Path2D('M-3 -14 L 3 -14 L 3 20 L 6 24 L 0 31 L -6 24 L -3 20 Z'), metal);
  plate(ctx, new Path2D('M0 -118 C 5 -108 9 -100 8 -86 L 6.5 -22 L -6.5 -22 L -8 -86 C -9 -100 -5 -108 0 -118 Z'), { fill: down(ctx, -118, -20, blend(c.high, c.light, 0.45), c.high, c.dark), rim: c.light, from: [-0.7, -0.7], reach: 5 });
  ctx.fillStyle = alpha('#000000', 0.45); ctx.fill(new Path2D('M0 -115 C 4 -106 8 -98 7 -86 L 6 -22 L 0 -22 Z'));
  neon(ctx, new Path2D('M0 -102 L 0 -28 M-4 -86 L 0 -82 L 4 -86 M-4 -70 L 0 -66 L 4 -70 M-4 -54 L 0 -50 L 4 -54 M-4 -38 L 0 -34 L 4 -38'), c.enemy, 0.7);
  plate(ctx, both('M-1 -27 L 8 -25 C 14 -25 19 -30 22 -38 C 24 -24 16 -13 7 -12 L -1 -12 Z'), { ...metal, fill: c.mid, reach: 4 });
  ctx.restore();
  arm(ctx, c, ...RAISED);
  fist(ctx, c, RAISED[1], 0.12);
});
const bellArm = (c) => part('bell', [-30, -20, 76, 132], (ctx) => {
  arm(ctx, c, ...LOW);
  ctx.save();
  ctx.translate(...LOW[1]);
  const metal = armor(ctx, c, 8, 56);
  plate(ctx, both('M-1 7 C 6 7 9 10 9 16 L 5 16 C 5 13 3 11 -1 11 Z'), { ...metal, reach: 2 });
  plate(ctx, both('M-1 14 C 13 14 17 22 17.5 32 C 18 42 20 47 25 52 C 16 56 7 57 -1 57 Z'), { ...metal, soft: 0.6 });
  neon(ctx, both('M0 24 C 8 24 13 23 16 22', 'M0 44 C 9 44 15 43 19 42', 'M5 29 L 5 39 M11 28 L 11 38'), c.enemy, 0.6);
  ctx.fillStyle = '#000000'; ctx.beginPath(); ctx.ellipse(0, 54, 17, 2.8, 0, 0, TAU); ctx.fill();
  glow(ctx, 0, 55, 11, c.enemy, 1);
  ctx.restore();
  fist(ctx, c, LOW[1], 0);
});
const sealArm = (c) => part('seal', [-30, -20, 80, 110], (ctx) => {
  arm(ctx, c, ...PALM);
  ctx.save();
  ctx.translate(PALM[1][0], PALM[1][1] - 2);
  const metal = armor(ctx, c, -50, 4);
  plate(ctx, new Path2D('M-12 -34 C -14 -44 -8 -48 -3 -46 C 0 -54 8 -56 13 -50 C 10 -49 9 -46 11 -42 C 14 -40 14 -36 12 -34 Z'), { ...metal, reach: 4 }); // a crouching beast as the handle
  plate(ctx, new Path2D('M-20 -34 L 20 -34 L 22 -8 L -22 -8 Z'), { ...metal, soft: 0.6 });
  plate(ctx, new Path2D('M-22 -9 L 22 -9 L 19 -2 L -19 -2 Z'), { ...metal, fill: c.ink, reach: 2 });
  neon(ctx, new Path2D('M-15 -29 L 15 -29 L 16.5 -13 L -16.5 -13 Z M-8 -26 L 8 -26 M-11 -22 L 11 -22 M0 -26 L 0 -22 L -9 -16 M0 -22 L 9 -16'), c.enemy, 0.6);
  // The palm that carries it, fingers up on both sides
  plate(ctx, new Path2D('M-25 -8 C -23 -2 -14 0 0 0 C 14 0 22 -2 25 -9 C 27 2 18 13 0 14 C -18 13 -27 3 -25 -8 Z'), { fill: c.mid, rim: c.light, reach: 4 });
  ctx.restore();
});

function drawGeneral(ctx, { time, hurt, windup, rage, colors }) {
  const c = tones(colors);
  stand(ctx, { time, hurt, windup, rage }, () => {
    ctx.translate(0, 12);
    const breath = sway(time, 4.6, 0, rage);
    aura(ctx, ...HEAD, 150, c.trim, 0.35 + 0.1 * sway(time, 2.9, 0, rage) + 0.35 * windup + 0.2 * rage);
    put(ctx, halo(c), { x: HEAD[0], y: HEAD[1], turn: time * 0.09, sx: 0.98 + 0.02 * breath + 0.05 * windup });
    // The long scarf of the heavenly guards
    for (const side of [-1, 1]) {
      const scarf = strand(66 * side, 0, side > 0 ? 0.5 : Math.PI - 0.5, 150, { time, phase: 0.2 + side * 0.1, curl: 1.3 * side, rage, seconds: 4.4, swing: 0.17, steps: 11 });
      lock(ctx, scarf, 24, blend(c.trim, c.ink, 0.72), c.trim, 0.9);
      trace(ctx, scarf.slice(1, 9), alpha(c.trim, 0.5), 0.7);
    }
    const strike = easeOut((windup - 0.8) / 0.2);
    const lift = easeInOut(windup / 0.8);
    // Both weapons lean out, then come down inwards; they light up along the blade.
    const weapon = (which, side, turn, tip) => at(ctx, 72 * side, -22, () => {
      ctx.scale(side, 1);
      put(ctx, which);
      for (const share of [0, 0.5, 1]) aura(ctx, mix(RAISED[1][0], tip[0], 0.55 + 0.4 * share), mix(RAISED[1][1], tip[1], 0.55 + 0.4 * share), 26 + 10 * windup, c.enemy, windup * 0.6);
    }, { turn });
    weapon(halberdArm(c), -1, 0.02 * breath - 0.07 * lift + 0.36 * strike, [72, -140]);
    weapon(swordArm(c), 1, -0.025 * sway(time, 4.6, 0.12, rage) + 0.05 * lift - 0.36 * strike, [78, -150]);
    const body = torso(c);
    put(ctx, body, { y: breath * 0.8 });
    put(ctx, bellArm(c), { x: -72, y: 8, sx: -1, turn: 0.035 * sway(time, 3.8, 0.3, rage) - 0.1 * lift });
    put(ctx, sealArm(c), { x: 74, y: 8 + 1.2 * sway(time, 4.6, 0.4, rage) - 6 * lift, turn: -0.05 * lift });
    const plates = shoulders(c);
    put(ctx, plates, { y: breath * 1.3 });
    put(ctx, cracks(plates, [[-84, -34], [92, -10]], c.enemy, 43), { y: breath * 1.3, opacity: rage * (0.75 + 0.25 * wave(time, 1.3)), add: true });
    put(ctx, cracks(body, [[-34, 4], [40, 44], [-30, 80]], c.enemy, 41), { opacity: rage * (0.75 + 0.25 * wave(time, 1.3)), add: true });
    put(ctx, flash(plates, c.light), { opacity: hurt * 0.45, add: true });
    put(ctx, flash(body, c.light), { opacity: hurt * 0.45, add: true });
    // The head is small: that makes the body huge.
    at(ctx, 0, -28 + breath * 1.4 + 2 * lift, () => {
      ctx.translate(0, 28);
      const plume = strand(0, -140, -0.6, 78, { time, phase: 0.6, curl: 1.1, rage, seconds: 2.9, swing: 0.2 });
      lock(ctx, plume, 14, blend(c.trim, c.ink, 0.45), c.trim, 1);
      put(ctx, helmet(c));
      put(ctx, generalEyes(c));
      for (const side of [-1, 1]) { // fire trails upwards from the eyes
        const fire = strand(20 * side, -64, side > 0 ? -0.5 : Math.PI + 0.5, 20 + 26 * windup + 8 * rage, { time, phase: side * 0.2, curl: -0.7 * side, rage, seconds: 1.7, swing: 0.2, steps: 6 });
        ctx.fillStyle = alpha(c.enemy, 0.75);
        ctx.fill(ribbon(fire, 4.5));
        aura(ctx, 14 * side, -60, 22 + 20 * windup, c.enemy, 0.7 + 0.3 * windup);
      }
    }, { scale: 0.84 });
    aura(ctx, 0, 14, 26 + 26 * windup, c.enemy, 0.4 + 0.15 * breath + 0.5 * windup);
  });
}

/* 天劫雷龍 */

const SEGMENTS = 52;
const TURNS = 40;

// Scales, belly plates and a fin for each of 40 directions, so that the light always comes from above.
function vertebra(c, index) {
  return part(`ring ${index}`, [-34, -40, 34, 36], (ctx) => {
    const turn = (index / TURNS) * TAU;
    const up = (across) => clamp(-Math.cos(turn) * across); // how much a side faces the light
    ctx.rotate(turn);
    const fin = new Path2D('M8 -17 C 4 -24 -6 -31 -20 -36 C -15 -29 -13 -23 -12 -17 Z');
    ctx.fillStyle = ctx.createLinearGradient(0, -17, 0, -36);
    ctx.fillStyle.addColorStop(0, c.dark); ctx.fillStyle.addColorStop(1, blend(c.dark, c.high, 0.4 + 0.5 * up(-1)));
    ctx.fill(fin);
    ctx.strokeStyle = alpha(c.light, 0.18 + 0.5 * up(-1)); ctx.lineWidth = 0.7;
    ctx.stroke(new Path2D('M8 -17 C 4 -24 -6 -31 -20 -36'));
    ctx.lineWidth = 0.7;
    for (const [x, y] of [[-9, -14], [0, -14], [-4.5, -8.5], [4.5, -8.5], [-9, -3], [0, -3], [-4.5, 2.5], [4.5, 2.5]]) {
      const lit = clamp(0.5 - (y / 24) * -Math.cos(turn) * -1) * 0.5;
      ctx.strokeStyle = alpha(c.light, 0.1 + 0.45 * lit);
      ctx.beginPath(); ctx.arc(x, y, 4.8, -1.4, 1.4); ctx.stroke();
    }
    for (const x of [-8, 1]) { // belly
      const band = new Path2D(`M${x + 8} 8 C ${x + 7} 13 ${x + 5} 16 ${x + 2} 19 L ${x - 6} 19 C ${x - 3} 16 ${x - 1} 13 ${x} 8 Z`);
      ctx.fillStyle = blend(c.dark, c.high, 0.15 + 0.6 * up(1)); ctx.fill(band);
      ctx.strokeStyle = alpha('#000000', 0.7); ctx.lineWidth = 1.2; ctx.stroke(band);
    }
  });
}

// The body itself: one smooth tube with light on whatever side faces up.
function tube(ctx, c, points) {
  const side = (across) => points.map(([x, y, angle], n) => [x - Math.sin(angle) * across * thickness(n), y + Math.cos(angle) * across * thickness(n)]);
  const [back, belly] = [side(-20), side(20)];
  const outline = new Path2D();
  const between = ([ax, ay], [bx, by]) => [(ax + bx) / 2, (ay + by) / 2];
  const round = [...back, ...belly.slice().reverse()];
  outline.moveTo(...back[0]);
  round.forEach((p, i) => { if (i) outline.quadraticCurveTo(...p, ...between(p, round[i + 1] ?? p)); });
  ctx.fillStyle = c.ink;
  ctx.fill(outline);
  // Pieces that are lit about equally are drawn together: far fewer strokes.
  for (const [edge, inner, sign] of [[back, side(-15), -1], [belly, side(15), 1]]) {
    for (const [line, width, color] of [[inner, 9, (light) => alpha(blend(c.high, c.light, 0.3), 0.32 * light)], [edge, 1.5, (light) => alpha(c.light, light ** 0.6)]]) {
      const levels = Array.from({ length: 13 }, () => new Path2D());
      for (let n = 1; n < points.length - 1; n += 1) {
        const level = levels[Math.round(clamp(-Math.cos(points[n][2]) * sign) * 12)];
        level.moveTo(...between(line[n - 1], line[n]));
        level.quadraticCurveTo(...line[n], ...between(line[n], line[n + 1]));
      }
      ctx.lineCap = width < 2 ? 'round' : 'butt';
      ctx.lineWidth = width;
      levels.forEach((level, i) => { if (i) { ctx.strokeStyle = color(i / 12); ctx.stroke(level); } });
    }
  }
}

const COIL = [[0, 30], [52, 62], [112, 58], [140, 6], [112, -52], [52, -66], [-8, -34], [-58, -42], [-106, -62], [-138, -12], [-124, 48], [-70, 78], [0, 92], [70, 108], [112, 108], [142, 84]];
// The body gets thinner over its last part, and its rings move closer together there.
const thickness = (n) => mix(1, 0.22, clamp((n / SEGMENTS - 0.55) / 0.45));
const STEPS = [0];
for (let n = 1; n < SEGMENTS; n += 1) STEPS.push(STEPS[n - 1] + thickness(n));
const along = (n) => STEPS[n];
function spine(time, rage) {
  const knots = COIL.map(([x, y], i) => [x + (i ? 5 : 0) * sway(time, 6, i / 7, rage * 0.6), y + (i ? 6 : 0) * sway(time, 5, i / 6 + 0.25, rage * 0.6)]);
  const dense = [];
  for (let i = 0; i < knots.length - 1; i += 1) {
    const [p0, p1, p2, p3] = [knots[Math.max(i - 1, 0)], knots[i], knots[i + 1], knots[Math.min(i + 2, knots.length - 1)]];
    for (let s = 0; s < 8; s += 1) {
      const t = s / 8;
      dense.push([0, 1].map((k) => 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t * t + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t ** 3)));
    }
  }
  dense.push(knots.at(-1));
  // Even steps along the curve
  const lengths = [0];
  for (let i = 1; i < dense.length; i += 1) lengths.push(lengths[i - 1] + Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]));
  let i = 1;
  return Array.from({ length: SEGMENTS }, (_, n) => {
    const goal = (lengths.at(-1) * along(n)) / along(SEGMENTS - 1);
    while (i < dense.length - 1 && lengths[i] < goal) i += 1;
    const share = (goal - lengths[i - 1]) / (lengths[i] - lengths[i - 1]);
    return [mix(dense[i - 1][0], dense[i][0], share), mix(dense[i - 1][1], dense[i][1], share), Math.atan2(dense[i - 1][1] - dense[i][1], dense[i - 1][0] - dense[i][0])];
  });
}

function drawCoils(ctx, c, points, from, to) {
  for (let n = to - 1; n >= from; n -= 1) {
    const [x, y, angle] = points[n];
    const index = ((Math.round((angle / TAU) * TURNS) % TURNS) + TURNS) % TURNS;
    put(ctx, vertebra(c, index), { x, y, sx: thickness(n), turn: angle - (index / TURNS) * TAU });
  }
}

// A bolt along the given points; its shape changes with `seed`.
function bolt(ctx, points, seed, color, opacity, jag = 7) {
  const next = seeded(seed);
  const line = points.flatMap(([x, y], i) => (i ? [[mix(points[i - 1][0], x, 0.5) + (next() - 0.5) * jag * 1.6, mix(points[i - 1][1], y, 0.5) + (next() - 0.5) * jag * 1.6], [x + (next() - 0.5) * jag, y + (next() - 0.5) * jag]] : [[x, y]]));
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineJoin = 'round';
  trace(ctx, line, alpha(color, opacity * 0.3), 5);
  trace(ctx, line, alpha(color, opacity * 0.8), 1.8);
  trace(ctx, line, alpha('#ffffff', opacity), 0.8);
  ctx.restore();
}

const dragonAntler = (c) => part('antler', [-6, -100, 92, 14], (ctx) => {
  const horn = { fill: down(ctx, -96, 8, blend(c.high, c.light, 0.35), c.high, c.dark), rim: c.light, reach: 5 };
  const curve = (points, width) => ribbon(points, width, 0.6);
  plate(ctx, curve([[33, -40], [50, -40], [66, -46], [78, -58]], 8), horn);
  plate(ctx, curve([[43, -64], [42, -78], [46, -90]], 7), horn);
  plate(ctx, curve([[14, -14], [24, -20], [36, -20], [46, -14]], 7), horn);
  plate(ctx, curve([[0, 8], [10, -8], [24, -24], [36, -42], [42, -58], [54, -74], [72, -84], [88, -98]], 15), horn);
  neon(ctx, new Path2D('M4 2 C 16 -14 34 -36 40 -56 C 46 -68 58 -78 74 -86'), c.trim, 0.5, 0.7);
});

const dragonMane = (c) => part('mane', [-104, -76, 104, 104], (ctx) => {
  spikes(ctx, [[-0.75, 58, 26, -10], [-0.35, 66, 28, -12], [0.05, 68, 28, -14], [0.45, 66, 28, -14], [0.85, 58, 26, -14], [1.2, 52, 24, -12]], { inner: 34, y: 8 }, { fill: c.mid, rim: c.light, sharp: 0.8, soft: 0.25 });
  spikes(ctx, [[-0.55, 44, 24, -10], [-0.15, 50, 26, -12], [0.25, 50, 26, -12], [0.65, 48, 26, -12], [1.05, 44, 24, -10]], { inner: 34, y: 8 }, { fill: c.dark, rim: c.light, sharp: 0.7, soft: 0.2 });
  neon(ctx, both('M66 -8 L 78 -14 L 84 -22', 'M66 14 L 80 12 L 90 4', 'M58 34 L 72 36 L 82 30'), c.enemy, 0.5, 0.8);
});

const dragonJaw = (c) => part('jaw', [-54, 34, 54, 112], (ctx) => {
  const body = { fill: down(ctx, 40, 106, c.mid, c.dark), rim: c.light, sharp: 0.7 };
  ctx.fillStyle = '#000000';
  for (const half of both('M-1 36 L 41 38 C 46 62 32 88 -1 92 Z')) ctx.fill(half);
  throat(ctx, both('M0 36 L 41 38 C 46 62 32 88 0 92 Z'), 78, 44, c.enemy);
  plate(ctx, both('M-1 70 C 8 68 14 74 14 90 L -1 92 Z'), { fill: blend(c.enemy, c.ink, 0.65), rim: c.enemy, reach: 5 }); // tongue
  const bone = { fill: down(ctx, 56, 92, c.light, blend(c.light, c.high, 0.6)), rim: '#ffffff', sharp: 0.5, shade: 0.3, reach: 3 };
  plate(ctx, both('M23 86 L 32 78 C 33 70 32 64 29 56 C 26 66 23 74 23 86 Z', 'M12 90 L 19 88 L 16 76 Z', 'M3 92 L 9 91 L 6 82 Z'), bone);
  plate(ctx, both('M41 36 C 56 50 52 78 36 95 C 24 105 10 109 -1 110 L -1 90 C 14 90 28 82 35 67 C 39 57 39 47 41 36 Z'), body);
  neon(ctx, both('M45 52 C 46 66 40 80 30 90'), c.enemy, 0.5, 0.6);
});

const dragonHead = (c) => part('head', [-86, -72, 86, 76], (ctx) => {
  const body = { fill: down(ctx, -54, 44, c.high, c.mid, c.dark), rim: c.light };
  plate(ctx, both('M34 -34 C 52 -40 66 -40 84 -34 C 72 -22 60 -12 46 -8 Z'), { ...body, fill: c.dark }); // ears
  const skull = both('M-1 -52 C 14 -54 28 -48 38 -36 C 50 -30 58 -16 57 -2 C 57 8 52 16 46 22 C 43 30 43 38 42 46 L 34 42 L -1 42 Z');
  plate(ctx, skull, body);
  scales(ctx, [-60, -48, 60, 40], 8, alpha(c.light, 0.2), skull);
  // Plates on the forehead
  plate(ctx, both('M-1 -62 C 8 -56 14 -46 16 -36 C 12 -28 6 -20 -1 -14 Z'), { ...body, fill: down(ctx, -60, -14, blend(c.high, c.light, 0.2), c.mid), reach: 6 });
  ctx.fillStyle = '#000000';
  for (const half of both('M7 1 C 14 -14 30 -23 50 -22 C 52 -6 36 10 14 9 Z')) ctx.fill(half);
  plate(ctx, both('M14 11 C 28 11 42 4 52 -8 C 54 6 50 18 42 24 C 34 18 24 14 14 11 Z'), { ...body, sharp: 0.6, reach: 5 });
  plate(ctx, both('M3 -8 C 14 -22 30 -32 64 -54 C 60 -44 58 -38 70 -40 C 62 -32 58 -28 64 -24 C 58 -20 52 -18 46 -17 C 32 -17 18 -11 9 2 Z'), { ...body, soft: 0.55, reach: 6 }); // brows like flames
  // Snout
  plate(ctx, both('M-1 -16 C 7 -14 10 -4 14 4 C 26 8 38 14 42 24 C 44 34 32 42 -1 42 Z'), { ...body, fill: down(ctx, -16, 40, c.high, c.mid, c.dark), soft: 0.35 });
  ctx.strokeStyle = alpha('#000000', 0.5); ctx.lineWidth = 1.2;
  for (const fold of both('M0 -4 C 5 -4 8 -2 10 2', 'M0 3 C 6 3 10 5 14 9')) ctx.stroke(fold);
  plate(ctx, both('M5 20 C 7 9 22 7 31 15 C 37 22 32 31 22 31 C 12 31 5 28 5 20 Z'), { ...body, soft: 0.5, reach: 5 });
  ctx.fillStyle = '#000000';
  for (const half of both('M12 26 C 14 17 25 15 31 21 C 25 21 19 23 12 26 Z')) ctx.fill(half);
  const bone = { fill: down(ctx, 42, 74, blend(c.light, c.high, 0.4), c.light), rim: '#ffffff', sharp: 0.5, shade: 0.3, reach: 3 };
  plate(ctx, both('M28 42 L 40 42 C 40 56 36 66 31 74 C 27 64 26 54 28 42 Z', 'M17 40 L 25 41 C 25 49 23 54 21 58 C 18 52 17 47 17 40 Z', 'M8 40 L 14 40 L 11 52 Z', 'M1 40 L 6 40 L 3.5 49 Z'), bone);
  plate(ctx, both('M-1 33 C 14 31 28 36 44 22 C 51 32 50 46 44 54 C 34 45 14 42 -1 45 Z'), { ...body, fill: down(ctx, 28, 52, c.high, c.dark), reach: 5 });
  shine(ctx, new Path2D('M0 -48 L 5 -36 L 0 -24 L -5 -36 Z'), c.trim);
  neon(ctx, both('M0 -22 L 0 -8', 'M10 -44 C 18 -40 24 -34 30 -32', 'M48 14 L 44 24 L 46 34', 'M14 12 C 22 6 32 8 38 14'), c.enemy, 0.5, 0.75);
});

const dragonEyes = (c) => part('eyes', [-62, -36, 62, 18], (ctx) => {
  burning(ctx, 'M11 5 C 20 -5 32 -11 48 -13 C 43 -3 31 6 15 8 Z', c.trim, 'M30 -8 L 32 -8.4 C 32 -3 31 1 29 4 C 28.4 0 28.8 -4 30 -8 Z');
});

const cloud = (c, name, wide, high, seed) => part(name, [-wide / 2, -high, wide / 2, high * 0.7], (ctx) => {
  const next = seeded(seed);
  // Long flat banks, one before the other
  for (const [count, lift, tone, sharp] of [[9, 0.46, blend(c.mid, c.high, 0.6), 0.3], [8, 0.2, c.mid, 0.4], [6, -0.06, c.dark, 0.45]]) {
    const path = new Path2D();
    for (let i = 0; i < count; i += 1) {
      const x = ((i + 0.2 + next() * 0.6) / count - 0.5) * wide * 0.84;
      const r = high * (0.09 + 0.2 * next()) * (1.1 - Math.abs(x / wide));
      const y = -lift * high * (1 - 3 * (x / wide) ** 2) + (next() - 0.5) * high * 0.24;
      path.moveTo(x + r * 2, y);
      path.ellipse(x, y, r * (1.6 + next() * 1.4), r, 0, 0, TAU);
    }
    plate(ctx, path, { fill: down(ctx, -high * 0.8, high * 0.4, tone, c.ink), rim: c.light, sharp, soft: 0.22, reach: 7 });
  }
  // Soft edges
  const { width, height } = ctx.canvas;
  const copy = layer(width, height, 1);
  copy.ctx.drawImage(ctx.canvas, 0, 0);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.filter = 'blur(2.4px)';
  ctx.drawImage(copy.canvas, 0, 0);
  ctx.restore();
  // Fades to all sides
  ctx.globalCompositeOperation = 'destination-in';
  ctx.scale(1, (high * 1.05) / (wide / 2));
  const fade = ctx.createRadialGradient(0, -8, wide * 0.1, 0, -8, wide * 0.48);
  fade.addColorStop(0, '#000000'); fade.addColorStop(0.6, alpha('#000000', 0.85)); fade.addColorStop(1, alpha('#000000', 0));
  ctx.fillStyle = fade; ctx.fillRect(-500, -500, 1000, 1000);
});

function drawDragon(ctx, { time, hurt, windup, rage, colors }) {
  const c = tones(colors);
  stand(ctx, { time, hurt, windup, rage }, () => {
    const points = spine(time, rage);
    const nod = 2 * sway(time, 4.4, 0.3, rage);
    const open = 2 * sway(time, 4.4, 0.05, rage) - 3 * easeInOut(windup / 0.8) + 12 * easeOut((windup - 0.7) / 0.3);
    aura(ctx, 0, -10, 120, c.enemy, 0.22 + 0.3 * windup + 0.12 * rage);
    for (const [turn, length] of [[-0.9, 26], [-0.3, 32], [0.3, 24]]) { // tuft at the end of the tail
      const [x, y, angle] = points.at(-1);
      lock(ctx, strand(x, y, angle + Math.PI + turn, length, { time, phase: turn, rage, seconds: 2.6, curl: -0.6, steps: 6 }), 11, c.mid, c.light, 0.9);
    }
    tube(ctx, c, points);
    drawCoils(ctx, c, points, 0, SEGMENTS);
    // Lightning runs along the scales: each bolt lives for less than half a second, then strikes elsewhere.
    const count = 3 + Math.round(3 * Math.max(rage, windup));
    for (let i = 0; i < count; i += 1) {
      const beat = time / 0.62 + i / count + i * 0.13;
      const life = beat % 1;
      const seed = Math.floor(beat) * 7 + i * 131;
      const start = 4 + Math.floor(seeded(seed)() * (SEGMENTS - 20));
      if (life < 0.62) bolt(ctx, points.slice(start, start + 8), seed + (life > 0.25 ? 1 : 0), i % 3 ? c.enemy : c.trim, (1 - life / 0.62) ** 0.7 * (0.7 + 0.3 * windup));
    }
    put(ctx, cloud(c, 'cloud left', 180, 44, 2), { x: -78 + 5 * wave(time, 17), y: 92, soft: true });
    put(ctx, cloud(c, 'cloud right', 170, 40, 6), { x: 88 - 6 * wave(time, 21), y: 98, soft: true });
    put(ctx, dragonMane(c), { y: nod, sx: 1 + 0.015 * sway(time, 3.3, 0, rage) + 0.05 * windup });
    for (const side of [-1, 1]) put(ctx, dragonAntler(c), { x: 24 * side, y: -44 + nod, sx: side, turn: 0.014 * side * sway(time, 5.3, 0.1, rage) });
    // Beard
    for (const [x, y, angle, length, width] of [[34, 88, 0.95, 48, 13], [20, 98, 1.25, 46, 13], [0, 102, 1.57, 44, 14]]) {
      for (const side of x ? [-1, 1] : [1]) lock(ctx, strand(x * side, y + nod + open * 0.8, side > 0 ? angle : Math.PI - angle, length, { time, phase: x / 40 + side * 0.1, curl: -0.7 * side, rage, seconds: 3.1, swing: 0.16, steps: 7 }), width, c.dark, c.light, 0.7);
    }
    put(ctx, dragonJaw(c), { y: nod + open });
    const head = dragonHead(c);
    put(ctx, head, { y: nod });
    put(ctx, dragonEyes(c), { y: nod });
    put(ctx, cracks(head, [[-26, -34], [36, 8], [10, 10]], c.trim, 52), { y: nod, opacity: rage * (0.75 + 0.25 * wave(time, 1.3)), add: true });
    put(ctx, flash(head, c.light), { y: nod, opacity: hurt * 0.5, add: true });
    // Whiskers
    for (const side of [-1, 1]) {
      const whisker = strand(38 * side, 26 + nod, side > 0 ? 0.25 : Math.PI - 0.25, 138, { time, phase: 0.1 + side * 0.13, curl: -1.9 * side, rage, seconds: 4.1, swing: 0.17, steps: 13 });
      ctx.fillStyle = c.high;
      ctx.beginPath(); ctx.arc(38 * side, 26 + nod, 2.9, 0, TAU); ctx.fill();
      lock(ctx, whisker, 5.5, c.high, c.light, 1);
      aura(ctx, ...whisker.at(-1), 9 + 12 * windup, c.trim, 0.7);
      aura(ctx, 29 * side, -4 + nod, 24 + 18 * windup + 6 * rage, c.trim, 0.55 + 0.4 * windup);
    }
    aura(ctx, 0, 62 + nod + open, 34 + 70 * windup, c.enemy, 0.3 + 0.7 * windup);
    if (windup > 0.3) for (const side of [-1, 1]) {
      const seed = Math.floor(time * 9) * 3 + side;
      bolt(ctx, [[104 * side, -140], [80 * side, -110], [66 * side, -84], [40 * side, -58], [20 * side, -30]], seed, c.trim, (windup - 0.3) * (1 - ((time * 9) % 1) * 0.6), 10);
    }
  });
}

/* All four, in the order of the realms */

const boss = (name, title, cores, paint) => ({
  name, title, cores,
  draw(ctx, { time = 0, hurt = 0, windup = 0, rage = 0, colors }) {
    building = `${name} ${colors.name}`;
    paint(ctx, { time, hurt: clamp(hurt), windup: clamp(windup), rage: clamp(rage), colors });
  },
});

export const BOSSES_HIGH = [
  boss('虛空之眼', '星墟之主', [[0, 4], [-78, -26], [70, 26]], drawEye),
  boss('冰魄麒麟', '極光原守護靈獸', [[0, -32], [-34, 22], [24, 92]], drawQilin),
  boss('巨靈神將', '天宮鎮門神將', [[0, 26], [-84, -26], [0, -60]], drawGeneral),
  boss('天劫雷龍', '九霄雷劫化身', [[0, -36], [122, -36], [-126, 20]], drawDragon),
];
