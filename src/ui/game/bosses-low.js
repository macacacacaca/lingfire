// The five bosses of the realms 0-4. Every boss is a puppet: its parts are painted once per realm
// into layers (with real blur and shadows), and while playing they are only moved, turned and bent.
import { TAU, alpha, blend, clamp, easeIn, easeInOut, glow, layer, mix, seeded, wave } from './paint.js';

/* ---------- Tools for painting parts (run once) ---------- */

const palette = (c) => ({
  deep: blend(c.ridges[2], '#000000', 0.45),
  dark: blend(c.ridges[2], c.ridges[1], 0.25),
  mid: blend(c.ridges[1], c.ridges[0], 0.25),
  lit: blend(c.ridges[0], c.light, 0.07),
  rim: c.light, fire: c.enemy, hot: blend(c.enemy, '#ffffff', 0.72), qi: c.qi, metal: c.trim,
});

// A part covers the box [left, top, right, bottom]; 0,0 inside it is the joint around which it turns.
function part([left, top, right, bottom], draw) {
  const { canvas, ctx } = layer(right - left, bottom - top);
  ctx.translate(-left, -top);
  ctx.lineCap = ctx.lineJoin = 'round';
  draw(ctx);
  // Cut off the empty margin: what is not there costs no time in every frame.
  const { width, height } = canvas;
  const { data } = ctx.getImageData(0, 0, width, height);
  let [x0, y0, x1, y1] = [width, height, 0, 0];
  for (let i = 3, n = 0; i < data.length; i += 4, n += 1) {
    if (data[i] < 3) continue;
    const [x, y] = [n % width, Math.floor(n / width)];
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const cut = layer(x1 - x0 + 1, y1 - y0 + 1, 1);
  cut.ctx.drawImage(canvas, -x0, -y0);
  return { canvas: cut.canvas, x: left + x0 / 2, y: top + y0 / 2, w: cut.canvas.width / 2, h: cut.canvas.height / 2 };
}

const both = (ctx, draw) => [1, -1].forEach((side) => { ctx.save(); ctx.scale(side, 1); draw(ctx, side); ctx.restore(); });

// A raised piece: casts a shadow on what lies under it, is lit from above (thin crescent and soft falloff).
let scratch;
function carve(ctx, path, { fill, rim, lift = 1.3, soft = 8, light = 1, shade = 7 }) {
  const { width, height } = ctx.canvas;
  if (!scratch || scratch.canvas.width < width || scratch.canvas.height < height) scratch = layer(Math.max(width, 760), Math.max(height, 640), 1);
  if (shade) {
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    Object.assign(ctx, { shadowColor: '#000000d0', shadowBlur: shade * 2, shadowOffsetY: shade * 0.7, fillStyle: '#000000' });
    ctx.fill(path);
    ctx.restore();
  }
  ctx.fillStyle = fill;
  ctx.fill(path);
  const place = ctx.getTransform();
  const area = new Path2D(); // only the surroundings of small pieces are worked on
  const [l, t, r, b] = path.box ?? [-400, -400, 400, 400];
  area.rect(l - 3, t - 3, r - l + 6, b - t + 6);
  for (const [down, blur, opacity] of [[soft, soft * 0.8, 0.34], [lift, 0, 0.95]]) {
    const s = scratch.ctx;
    s.save();
    s.setTransform(1, 0, 0, 1, 0, 0);
    s.clearRect(0, 0, width, height);
    s.setTransform(place);
    s.clip(area);
    s.fillStyle = rim;
    s.fill(path);
    s.globalCompositeOperation = 'destination-out';
    if (blur) s.filter = `blur(${blur}px)`;
    s.setTransform(new DOMMatrix().translate(0, down * 2).multiply(place));
    s.fill(path);
    s.restore();
    ctx.save();
    ctx.clip(area);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha *= opacity * light;
    ctx.drawImage(scratch.canvas, 0, 0, width, height, 0, 0, width, height);
    ctx.restore();
  }
}

const down = (ctx, top, bottom, ...tones) => {
  const fill = ctx.createLinearGradient(0, top, 0, bottom);
  tones.forEach((tone, i) => fill.addColorStop(i / (tones.length - 1), tone));
  return fill;
};
const round = (ctx, x, y, radius, ...tones) => {
  const fill = ctx.createRadialGradient(x, y, 0, x, y, radius);
  tones.forEach((tone, i) => fill.addColorStop(i / (tones.length - 1), tone));
  return fill;
};
const line = (ctx, path, color, width = 1) => { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(path); };
function neon(ctx, path, color, width = 1.1) {
  line(ctx, path, alpha(color, 0.1), width * 7);
  line(ctx, path, alpha(color, 0.22), width * 3.4);
  line(ctx, path, blend(color, '#ffffff', 0.45), width);
}

// A smooth line through points.
function spline(points, count = 28) {
  return Array.from({ length: count + 1 }, (_, n) => {
    const t = (n / count) * (points.length - 1);
    const i = Math.min(Math.floor(t), points.length - 2);
    const [a, b, c, d] = [points[Math.max(i - 1, 0)], points[i], points[i + 1], points[Math.min(i + 2, points.length - 1)]];
    const f = t - i;
    return [0, 1].map((k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * f + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * f * f + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * f ** 3));
  });
}
// Horns, claws, teeth, hair: a line with a width that changes. width: number (ends in a point) or (t) => width
function taper(points, width, count = 28) {
  const middle = points.length > 2 ? spline(points, count) : [points[0], points[1]];
  const size = typeof width === 'function' ? width : (t) => width * (1 - t) ** 0.8;
  const sides = [[], []];
  middle.forEach(([x, y], i) => {
    const [ax, ay] = middle[Math.max(i - 1, 0)];
    const [bx, by] = middle[Math.min(i + 1, middle.length - 1)];
    const length = Math.hypot(bx - ax, by - ay) || 1;
    const half = size(i / (middle.length - 1)) / 2;
    [1, -1].forEach((side, s) => sides[s].push([x - ((by - ay) / length) * half * side, y + ((bx - ax) / length) * half * side]));
  });
  const path = new Path2D();
  const cap = (index, sign) => { // the blunt ends of limbs are round
    if (typeof width !== 'function' || points.length < 3) return [];
    const [[x, y], [px, py]] = [middle.at(index), middle.at(index ? -2 : 1)];
    const half = size(index ? 1 : 0) / 2;
    const angle = Math.atan2(y - py, x - px);
    return half < 1.5 ? [] : [1, 2, 3, 4].map((i) => { const a = angle + sign * (TAU / 4 - i * TAU / 10); return [x + Math.cos(a) * half, y + Math.sin(a) * half]; });
  };
  const outline = [...sides[0], ...cap(-1, 1), ...sides[1].reverse(), ...cap(0, 1)];
  outline.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)));
  path.closePath();
  const [xs, ys] = [0, 1].map((k) => outline.map((point) => point[k]));
  path.box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  return path;
}
const along = (points, count) => { const path = new Path2D(); spline(points, count).forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y))); return path; };
const coil = (x, y, radius, turns, start = 0, direction = 1) => Array.from({ length: 16 }, (_, i) => {
  const t = i / 15;
  const angle = start + t * turns * TAU * direction;
  return [x + Math.cos(angle) * radius * (1 - t * 0.86), y + Math.sin(angle) * radius * (1 - t * 0.86)];
});
// A leaf, feather or flame: pointed at both ends, widest at `belly`.
const blade = (x, y, angle, length, width, bend = 0, belly = 0.4) => {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const p = (a, b) => `${x + c * a - s * b} ${y + s * a + c * b}`;
  const path = new Path2D(`M ${p(0, 0)} C ${p(length * belly * 0.5, -width * 0.62)} ${p(length * belly * 1.6, -width * 0.6 + bend * 0.6)} ${p(length, bend)} C ${p(length * belly * 1.6, width * 0.5 + bend * 0.7)} ${p(length * belly * 0.5, width * 0.6)} ${p(0, 0)} Z`);
  const room = width + Math.abs(bend);
  path.box = [Math.min(x, x + c * length) - room, Math.min(y, y + s * length) - room, Math.max(x, x + c * length) + room, Math.max(y, y + s * length) + room];
  return path;
};
// Jagged lines that branch.
function cracks(seed, starts) {
  const random = seeded(seed);
  const path = new Path2D();
  const run = (x, y, angle, steps) => {
    path.moveTo(x, y);
    for (let i = 0; i < steps; i += 1) {
      const turn = angle + (random() - 0.5) * 1.25;
      const step = 5 + random() * 8;
      x += Math.cos(turn) * step;
      y += Math.sin(turn) * step;
      path.lineTo(x, y);
      if (random() < 0.3 && steps > 3) { run(x, y, angle + (random() < 0.5 ? 0.9 : -0.9), steps - 3); path.moveTo(x, y); }
    }
  };
  starts.forEach(([x, y, angle, steps]) => run(x, y, angle, steps));
  return path;
}

/* ---------- Tools for moving parts (every frame) ---------- */

// Slower when calm, twice as fast in rage; mixing two waves keeps the motion free of jumps when rage changes.
const sway = (time, seconds, phase, rage) => mix(wave(time, seconds, phase), wave(time, seconds / 2, phase), rage);

let flash = 0; // how white the parts are right now; set by stage() for the boss that is being drawn
const white = new WeakMap();
function silhouette(image) {
  if (!white.has(image)) {
    const { canvas, ctx } = layer(image.width, image.height, 1);
    ctx.drawImage(image, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = '#ffe9dc';
    ctx.fillRect(0, 0, image.width, image.height);
    white.set(image, canvas);
  }
  return white.get(image);
}
function put(ctx, piece, { x = 0, y = 0, turn = 0, sx = 1, sy = 1, opacity = 1, add = false } = {}) {
  if (opacity <= 0.01) return;
  ctx.save();
  ctx.translate(x, y);
  if (turn) ctx.rotate(turn);
  ctx.scale(sx, sy);
  ctx.globalAlpha *= clamp(opacity);
  if (add) ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(piece.canvas, piece.x, piece.y, piece.w, piece.h);
  if (flash > 0.02 && !add) {
    ctx.globalAlpha *= flash;
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(silhouette(piece.canvas), piece.x, piece.y, piece.w, piece.h);
  }
  ctx.restore();
}
// Lays a long part (root at the top, tip at the bottom) along points, slice by slice.
function bend(ctx, piece, points, { size = 1, overlap = 1.6, fade } = {}) {
  const image = [piece.canvas, ...(flash > 0.02 ? [silhouette(piece.canvas)] : [])];
  const slices = points.length - 1;
  const step = piece.canvas.height / slices;
  for (let i = 0; i < slices; i += 1) {
    const [x, y] = points[i];
    const [dx, dy] = [points[i + 1][0] - x, points[i + 1][1] - y];
    const length = Math.hypot(dx, dy);
    const over = i < slices - 1 ? 1 + overlap / length : 1;
    const opacity = fade ? clamp(fade(x, y)) : 1;
    if (!opacity) continue;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(dy, dx) - TAU / 4);
    ctx.globalAlpha *= opacity;
    image.forEach((canvas, n) => {
      if (n) { ctx.globalAlpha *= flash; ctx.globalCompositeOperation = 'lighter'; }
      ctx.drawImage(canvas, 0, i * step, canvas.width, Math.min(step * over, canvas.height - i * step), piece.x * size, 0, piece.w * size, length * over);
    });
    ctx.restore();
  }
}
// The body language that all bosses share: breathing, pulling back, lunging, being hit.
function stage(ctx, { time, hurt = 0, windup = 0, rage = 0 }, draw) {
  const lunge = easeIn((windup - 0.72) / 0.28);
  const pull = easeInOut(windup / 0.7) * (1 - lunge);
  const breath = sway(time, 4.4, 0, rage);
  const scale = 1 + breath * 0.007 * (1 - lunge) - pull * 0.07 + lunge * 0.06 - hurt * 0.03;
  flash = hurt ** 1.5 * 0.5;
  ctx.save();
  ctx.translate(Math.sin(time * 41) * hurt * 3, breath * 2.4 - pull * 9 + lunge * 12 - hurt * 7);
  ctx.scale(scale, scale);
  draw({ time, hurt, rage, lunge, pull, breath, power: clamp(windup * 0.9 + rage * 0.45), strike: windup });
  ctx.restore();
  flash = 0;
}
const kits = new Map();
function kit(name, colors, build) {
  const key = name + colors.name;
  if (!kits.has(key)) {
    const p = palette(colors);
    kits.set(key, { p, flame: flame(p.fire, p.hot), ...build(p) });
  }
  return kits.get(key);
}
const flame = (color, core) => part([-10, -36, 10, 8], (ctx) => {
  ctx.fillStyle = down(ctx, -34, 8, alpha(color, 0), alpha(color, 0.3), alpha(color, 0.85), alpha(color, 0));
  ctx.fill(new Path2D('M0 7 C 6 7 8 0 5 -7 C 3 -13 5 -19 0 -34 C -1 -24 -5 -18 -5 -9 C -8 0 -6 7 0 7 Z'));
  ctx.fillStyle = down(ctx, -18, 7, alpha(core, 0), alpha(core, 0.8), alpha(core, 0));
  ctx.fill(new Path2D('M0 6 C 3 5 3 0 2 -5 C 1 -9 1 -12 0 -19 C -1 -10 -3 -5 -3 0 C -3 4 -2 6 0 6 Z'));
});
const burn = (ctx, k, x, y, size, time, seed, opacity = 1, turn = 0) => put(ctx, k.flame, {
  x, y, add: true, opacity, turn: turn + wave(time, 1.7, seed * 0.37) * 0.16, sx: size * (1 + 0.14 * wave(time, 0.9, seed * 0.7)), sy: size * (1 + 0.24 * wave(time, 1.3, seed * 0.53)),
});
// Sparks that rise and fade, each on its own loop.
function sparks(ctx, k, time, count, amount, [w, h] = [120, 110]) {
  for (let i = 0; i < count && amount > 0.02; i += 1) {
    const random = seeded(i + 7);
    const [x, y, pace] = [random() * 2 - 1, random() * 2 - 1, 2.4 + random() * 2];
    const t = (time / pace + random()) % 1;
    glow(ctx, x * w + wave(time, 3, random()) * 6, y * h * 0.6 + 40 - t * 90, 3 + random() * 3, k.p.fire, amount * Math.sin(t * Math.PI));
  }
}
// An eye with its own light; it wakes with `power`.
const almond = (p, w, h, slit = 0.16) => part([-w, -h * 1.4, w, h * 1.4], (ctx) => {
  const shape = new Path2D(`M ${-w * 0.86} ${-h * 0.5} C ${-w * 0.3} ${-h * 0.95} ${w * 0.45} ${-h * 0.5} ${w * 0.9} ${h * 0.62} C ${w * 0.2} ${h * 1.05} ${-w * 0.55} ${h * 0.7} ${-w * 0.86} ${-h * 0.5} Z`);
  ctx.fillStyle = round(ctx, w * 0.12, h * 0.1, w * 0.85, '#ffffff', p.hot, p.fire, blend(p.fire, '#000000', 0.5));
  ctx.fill(shape);
  ctx.clip(shape);
  ctx.fillStyle = p.deep;
  ctx.beginPath();
  ctx.ellipse(w * 0.12, h * 0.1, w * slit, h * 1.1, 0, 0, TAU);
  ctx.fill();
});

/* ---------- 0  千年竹魈 ---------- */

const BAMBOO_CHEEK = 'M0 -80 C 12 -84 30 -86 44 -74 C 58 -78 68 -64 64 -50 C 74 -36 72 -18 64 -6 C 66 8 60 22 54 34 C 40 46 20 50 0 48 Z';
function buildBamboo(p) {
  const wood = blend(p.mid, '#5a3a20', 0.22);
  const woodDark = blend(p.dark, '#1c0f08', 0.4);
  // A bamboo pole: separate joints with a swollen ring at each node.
  const pole = (ctx, points, thick, joints) => {
    const middle = spline(points, joints * 6);
    for (let i = 0; i < joints; i += 1) {
      const size = thick * (1 - (i / joints) * 0.72);
      const piece = middle.slice(i * 6, i * 6 + 7);
      carve(ctx, taper(piece, (t) => size * (0.84 + 0.3 * Math.abs(t * 2 - 1) ** 6), 10), { fill: blend(p.mid, p.qi, 0.12 + (i % 2) * 0.05), rim: p.rim, soft: 4, shade: 2 });
    }
    for (let i = 1; i < joints; i += 1) { // the light ring at a node
      const [[ax, ay], [x, y], [bx, by]] = [middle[i * 6 - 1], middle[i * 6], middle[i * 6 + 1]];
      const l = Math.hypot(bx - ax, by - ay) || 1;
      const half = thick * (1 - (i / joints) * 0.72) * 0.6;
      const [nx, ny] = [(-(by - ay) / l) * half, ((bx - ax) / l) * half];
      line(ctx, new Path2D(`M${x - nx} ${y - ny}L${x + nx} ${y + ny}`), '#000000', 2.6);
      line(ctx, new Path2D(`M${x - nx + (bx - ax) / l} ${y - ny + (by - ay) / l}L${x + nx + (bx - ax) / l} ${y + ny + (by - ay) / l}`), alpha(p.rim, 0.75), 0.9);
    }
    carve(ctx, taper(middle.slice(-3), thick * 0.3, 4), { fill: p.mid, rim: p.rim, soft: 2, shade: 0 });
  };
  const leaves = (ctx, list) => list.forEach(([x, y, angle, length]) => {
    const leaf = blade(x, y, angle, length, length * 0.2, length * 0.1);
    carve(ctx, leaf, { fill: p.dark, rim: p.rim, soft: 3, lift: 1, shade: 2, light: 0.85 });
  });
  const face = new Path2D();
  face.addPath(new Path2D(BAMBOO_CHEEK));
  face.addPath(new Path2D(BAMBOO_CHEEK), new DOMMatrix([-1, 0, 0, 1, 0, 0]));
  const claw = (ctx, points, size) => {
    carve(ctx, taper(points, size), { fill: down(ctx, points[0][1], points.at(-1)[1], woodDark, p.deep), rim: p.rim, soft: 3, shade: 3, light: 0.9 });
  };
  return {
    antler: part([-14, -98, 124, 34], (ctx) => {
      const twig = (x, y, angle, length) => leaves(ctx, [[x, y, angle - 0.42, length * 0.8], [x, y, angle + 0.42, length * 0.85], [x, y, angle, length]]);
      twig(72, -52, 0.5, 34);
      twig(30, -36, -2.5, 24);
      pole(ctx, [[24, -12], [28, -36], [38, -66]], 9, 3);
      pole(ctx, [[42, -22], [66, -32], [94, -32]], 8.5, 4);
      pole(ctx, [[0, 12], [22, -10], [52, -26], [70, -54], [76, -90]], 19, 6);
      twig(38, -66, -1.3, 27);
      twig(94, -32, 0.35, 30);
      twig(76, -86, -0.7, 26);
    }),
    // A coat of old leaves behind the mask, ending in roots.
    coat: part([-104, -40, 104, 134], (ctx) => {
      const random = seeded(4);
      for (let row = 0; row < 4; row += 1) both(ctx, () => {
        for (let i = 0; i < 14; i += 1) {
          const t = i / 13;
          const x = t * (94 - row * 12);
          const y = -26 + row * 24 + t * t * 20;
          const length = (74 - t * 34) * (0.75 + random() * 0.5);
          const strip = blade(x, y, TAU / 4 - t * 0.34 + (random() - 0.5) * 0.2, length, 10.5, random() * 10 - 5, 0.3);
          carve(ctx, strip, { fill: down(ctx, y, y + length, row % 2 ? p.mid : p.dark, p.deep), rim: p.rim, soft: 5, lift: 1, light: 0.5 - row * 0.05 });
        }
      });
    }),
    upper: part([-22, -26, 84, 62], (ctx) => {
      claw(ctx, [[8, 6], [40, 22], [70, 50]], (t) => 21 - t * 9);
      carve(ctx, taper([[0, 0], [30, 8], [66, 44]], (t) => 24 - t * 12 + 5 * Math.sin(t * 15) ** 2), { fill: down(ctx, -10, 60, wood, woodDark), rim: p.rim });
      leaves(ctx, [[4, -6, -0.5, 36], [8, -4, 0.05, 40], [0, -4, -1.1, 26], [10, 2, 0.45, 38]]);
    }),
    fore: part([-46, -20, 40, 124], (ctx) => {
      // long fingers first, the hand on top of them
      [[-14, 62, -32, 88, -28, 118], [-6, 66, -14, 94, -7, 121], [2, 66, 4, 94, 9, 119], [8, 60, 21, 82, 24, 108], [-14, 52, -36, 62, -42, 86]].forEach(([a, b, c, d, e, f]) => claw(ctx, [[a, b], [c, d], [e, f]], (t) => (8 + 2.5 * Math.sin(t * 9) ** 2) * (1 - t) ** 0.6));
      carve(ctx, blade(-10, 40, TAU / 4 + 0.05, 42, 30, 0, 0.5), { fill: woodDark, rim: p.rim, soft: 4 });
      carve(ctx, taper([[0, -6], [6, 24], [-4, 68]], (t) => 15 - 5 * Math.sin(t * Math.PI) + t * 8 + 2 * Math.sin(t * 16)), { fill: down(ctx, -10, 72, wood, woodDark), rim: p.rim });
      line(ctx, along([[1, 2], [6, 26], [-3, 60]]), alpha(p.rim, 0.13));
      line(ctx, along([[5, 4], [10, 26], [2, 58]]), alpha('#000000', 0.5));
      leaves(ctx, [[2, -8, -0.3, 30], [0, -8, 0.6, 28], [-2, -8, 2.7, 24]]);
    }),
    claws: part([-46, 40, 40, 124], (ctx) => {
      [[-30, 96, -28, 118], [-13, 98, -7, 121], [5, 98, 9, 119], [21, 88, 24, 108], [-37, 68, -42, 86]].forEach(([a, b, c, d]) => neon(ctx, new Path2D(`M${a} ${b}L${c} ${d}`), p.fire, 1.3));
    }),
    jaw: part([-60, -14, 60, 98], (ctx) => {
      for (let i = -4; i <= 4; i += 1) claw(ctx, [[i * 7, 38], [i * 9, 54], [i * 7 + 3, 94 - Math.abs(i) * 11]], 7);
      const chin = new Path2D('M-52 6 C -44 10 -22 15 0 15 C 22 15 44 10 52 6 C 52 18 42 32 28 44 C 16 52 8 62 0 74 C -8 62 -16 52 -28 44 C -42 32 -52 18 -52 6 Z');
      carve(ctx, chin, { fill: down(ctx, 0, 72, p.lit, wood, woodDark), rim: p.rim });
      [[-36, 15, 7], [-25, 11, 5], [-13, 19, 6], [-3, 9, 5], [6, 12, 5], [15, 21, 6.5], [27, 10, 5], [37, 14, 7]].forEach(([x, l, w]) => carve(ctx, taper([[x, 18 - Math.abs(x) * 0.12], [x * 0.95, 17 - l - Math.abs(x) * 0.12]], (t) => w * (1 - t)), { fill: blend(p.lit, p.rim, 0.25), rim: p.rim, soft: 3, shade: 3 }));
      carve(ctx, new Path2D('M-15 27 C -6 21 6 21 15 27 L 8 48 L 0 66 L -8 48 Z'), { fill: p.dark, rim: p.rim, soft: 5, light: 0.7 });
      both(ctx, () => line(ctx, along([[42, 8], [32, 26], [18, 36]]), alpha('#000000', 0.55), 1.4));
    }),
    mask: part([-84, -100, 84, 84], (ctx) => {
      carve(ctx, face, { fill: down(ctx, -90, 60, blend(wood, p.lit, 0.35), wood, woodDark), rim: p.rim, soft: 12, lift: 1.6 });
      ctx.save();
      ctx.clip(face);
      both(ctx, () => { // the grain runs around the eyes like water around a stone
        for (let i = 0; i < 11; i += 1) line(ctx, along([[2 + i * 6.4, -92], [5 + i * 6.6 + (i > 3 ? 6 : 0), -52], [6 + i * 6.8, -14], [4 + i * 5.6, 22], [2 + i * 5, 54]]), alpha(i % 3 ? '#000000' : p.rim, i % 3 ? 0.42 : 0.09), i % 3 ? 1 : 0.8);
        ctx.fillStyle = round(ctx, 31, -17, 34, '#000000', '#000000', alpha('#000000', 0.75), alpha('#000000', 0));
        ctx.fillRect(0, -52, 66, 70);
      });
      ctx.restore();
      both(ctx, () => {
        // mouth corner, cheek, brow, from low to high
        ctx.fillStyle = round(ctx, 0, 72, 46, blend(p.fire, p.deep, 0.15), blend(p.fire, p.deep, 0.65), p.deep);
        ctx.fill(new Path2D('M0 30 L 34 32 C 46 36 54 46 54 60 C 40 66 16 72 0 72 Z'));
        carve(ctx, taper([[67, -22], [66, 2], [60, 24], [58, 52]], (t) => 15 * Math.sin(mix(0.12, 1, t) * Math.PI) ** 0.8), { fill: down(ctx, -14, 34, p.lit, wood, woodDark), rim: p.rim, light: 0.8 });
        carve(ctx, new Path2D('M3 -26 C 12 -40 28 -50 44 -57 C 58 -63 70 -74 79 -97 C 83 -68 78 -46 62 -33 C 46 -23 26 -24 6 -4 Z'), { fill: down(ctx, -80, -10, p.lit, wood, woodDark), rim: p.rim, lift: 1.7 });
        line(ctx, along([[14, -22], [40, -40], [66, -58]]), alpha('#000000', 0.5), 1.3);
        [[7, 5, 10], [16, 7, 20], [26, 5, 9], [35, 6, 15]].forEach(([x, w, h]) => carve(ctx, taper([[x - 3, 33 + x * x * 0.005], [x - 3, 35 + x * x * 0.005 + h]], (t) => w * (1 - t)), { fill: blend(p.lit, p.rim, 0.3), rim: p.rim, soft: 3, shade: 3 }));
        carve(ctx, new Path2D('M0 28 L 14 24 L 24 29 L 38 27 L 46 36 L 58 40 L 56 56 C 52 46 46 41 38 38 L 28 37 L 20 35 L 10 37 L 0 34 Z'), { fill: down(ctx, 24, 52, wood, woodDark), rim: p.rim, soft: 4, light: 0.8 }); // lip
        carve(ctx, taper([[44, 38], [54, 56], [49, 80]], 13), { fill: down(ctx, 28, 72, blend(p.lit, p.rim, 0.4), p.mid), rim: p.rim, soft: 4 });
      });
      carve(ctx, new Path2D('M0 -46 C 7 -40 9 -28 7 -12 C 8 4 18 14 20 23 C 14 30 7 28 0 33 C -7 28 -14 30 -20 23 C -18 14 -8 4 -7 -12 C -9 -28 -7 -40 0 -46 Z'), { fill: down(ctx, -46, 30, p.lit, wood, woodDark), rim: p.rim });
      both(ctx, () => { ctx.fillStyle = '#000000'; ctx.beginPath(); ctx.ellipse(10, 23, 5, 2.4, -0.5, 0, TAU); ctx.fill(); });
      carve(ctx, new Path2D('M0 -98 L 11 -78 L 0 -52 L -11 -78 Z'), { fill: down(ctx, -98, -52, p.lit, p.dark), rim: p.rim, soft: 5 });
    }),
    lines: part([-80, -98, 80, 60], (ctx) => {
      neon(ctx, new Path2D('M0 -90 L 6 -78 L 0 -62 L -6 -78 Z'), p.qi, 0.9);
      both(ctx, () => {
        neon(ctx, along([[14, -80], [30, -78], [46, -66], [54, -62]]), p.qi, 0.8);
        neon(ctx, along([[14, -72], [26, -68], [36, -58]]), p.qi, 0.8);
        neon(ctx, along([[66, -12], [65, 4], [61, 20], [59, 34]]), p.qi, 0.8);
      });
    }),
    cracks: part([-80, -98, 80, 60], (ctx) => {
      ctx.clip(face);
      neon(ctx, cracks(21, [[20, -86, 1.8, 7], [-40, -70, 1.3, 6], [58, -20, 2.6, 6], [-60, -8, 0.6, 6], [8, 0, 1.4, 4]]), p.fire, 1.3);
    }),
    eye: almond(p, 16, 7),
  };
}
function drawBamboo(ctx, s) {
  const k = kit('bamboo', s.colors, buildBamboo);
  stage(ctx, s, ({ time, rage, lunge, pull, power, breath }) => {
    put(ctx, k.coat, { y: 6, sx: 1 + breath * 0.012, sy: 1 + sway(time, 5, 0.3, rage) * 0.015 });
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.scale(side, 1);
      const drift = sway(time, 5.2, side * 0.13, rage);
      put(ctx, k.antler, { x: 42, y: -60, sx: 0.9, sy: 0.82, turn: sway(time, 6, side * 0.1, rage) * 0.018 - pull * 0.07 + lunge * 0.05 });
      // shoulder, elbow
      const [upper, fore] = [drift * 0.035 - pull * 0.7 + lunge * 0.1, sway(time, 5.2, side * 0.13 - 0.14, rage) * 0.07 - pull * 0.3 + lunge * 0.42];
      ctx.translate(70, 0);
      ctx.rotate(upper);
      put(ctx, k.upper);
      ctx.translate(66, 44);
      ctx.rotate(-upper + fore);
      put(ctx, k.fore);
      put(ctx, k.claws, { add: true, opacity: 0.12 + power });
      ctx.restore();
    }
    glow(ctx, 0, 50, 52, k.p.fire, 0.7 + power * 0.3);
    put(ctx, k.jaw, { y: 51 + breath * 1.2 + pull * 7 + lunge * 13 });
    put(ctx, k.mask);
    put(ctx, k.lines, { add: true, opacity: 0.55 + 0.25 * sway(time, 3.6, 0, rage) + power * 0.3 });
    put(ctx, k.cracks, { add: true, opacity: rage * (0.75 + 0.25 * wave(time, 1.4)) });
    for (const side of [-1, 1]) {
      put(ctx, k.eye, { x: side * 31, y: -17, sx: -side, sy: 1 + power * 0.3, turn: side * -0.12 });
      glow(ctx, side * 30, -17, 26 + power * 16, k.p.fire, 0.55 + power * 0.4);
    }
    sparks(ctx, k, time, 8, rage);
  });
}

/* ---------- 1  寒潭蛟 ---------- */

function buildSerpent(p) {
  const body = 380;
  const bone = blend(p.lit, p.rim, 0.45);
  return {
    // The body lies stretched out: neck at the top, back to the right, belly to the left.
    body: part([-46, 0, 52, body], (ctx) => {
      const wide = (t) => 40 + 24 * Math.sin(clamp(t * 1.25) * Math.PI * 0.62);
      for (let i = 0; i < 19; i += 1) { // fins on the back
        const y = 8 + i * 19;
        carve(ctx, new Path2D(`M14 ${y - 8} C 26 ${y - 6} 36 ${y + 2} ${46 + (i % 2) * 4} ${y + 20} C 36 ${y + 14} 26 ${y + 14} 14 ${y + 18} Z`), { fill: p.mid, rim: p.rim, soft: 5, shade: 0 });
      }
      const shape = taper([[0, 0], [0, body / 2], [0, body]], wide, 40);
      const fill = ctx.createLinearGradient(-32, 0, 32, 0);
      [[0, p.lit], [0.16, p.mid], [0.4, p.deep], [0.7, p.dark], [0.93, p.mid], [1, p.lit]].forEach(([t, tone]) => fill.addColorStop(t, tone));
      ctx.fillStyle = fill;
      ctx.fill(shape);
      ctx.save();
      ctx.clip(shape);
      for (let row = 0; row < 54; row += 1) for (let i = 0; i < 6; i += 1) { // scales
        const [x, y] = [-6 + i * 8 + (row % 2) * 4, row * 7.4];
        const scale = new Path2D(`M${x - 5} ${y} C ${x - 5} ${y + 6} ${x - 2} ${y + 9} ${x} ${y + 10} C ${x + 2} ${y + 9} ${x + 5} ${y + 6} ${x + 5} ${y}`);
        line(ctx, scale, alpha(p.rim, 0.06 + i * 0.035), 0.9);
      }
      for (let y = 0; y < body; y += 9) { // plates on the belly
        ctx.fillStyle = down(ctx, y, y + 9, alpha(p.rim, 0.34), alpha(p.lit, 0.35), alpha('#000000', 0.6));
        ctx.fill(new Path2D(`M-40 ${y - 3} C -26 ${y} -16 ${y + 2} -10 ${y + 5} C -16 ${y + 9} -28 ${y + 9} -40 ${y + 6} Z`));
      }
      line(ctx, shape, alpha(p.rim, 0.22), 9);
      line(ctx, shape, p.rim, 2.6);
      ctx.restore();
      for (let y = 26; y < body; y += 26) { ctx.fillStyle = alpha(p.qi, 0.95); ctx.beginPath(); ctx.ellipse(2, y, 1.6, 4.5, 0, 0, TAU); ctx.fill(); }
    }),
    // Half of the collar of spines and skin behind the jaw. It fans out around 0,0.
    frill: part([-30, -96, 92, 92], (ctx) => {
      const spines = Array.from({ length: 8 }, (_, i) => { const a = -1.75 + i * 0.44; const l = [58, 76, 84, 86, 84, 78, 68, 52][i]; return [Math.cos(a) * l, Math.sin(a) * l, a, l]; });
      const skin = new Path2D('M0 0');
      spines.forEach(([x, y], i) => {
        if (!i) { skin.lineTo(x, y); return; }
        const [px, py] = spines[i - 1];
        skin.quadraticCurveTo((x + px) * 0.36, (y + py) * 0.36, x, y);
      });
      skin.closePath();
      carve(ctx, skin, { fill: round(ctx, 0, 0, 88, p.deep, p.dark, blend(p.mid, p.qi, 0.12), blend(p.mid, p.qi, 0.45)), rim: p.rim, soft: 6, shade: 0 });
      spines.forEach(([x, y, a, l], i) => {
        for (const f of [0.14, -0.14]) line(ctx, along([[Math.cos(a) * 20, Math.sin(a) * 20], [Math.cos(a + f) * l * 0.55, Math.sin(a + f) * l * 0.55], [Math.cos(a + f) * l * 0.72, Math.sin(a + f) * l * 0.72]]), alpha(p.qi, 0.22), 0.8);
        carve(ctx, taper([[0, 0], [x * 0.55 + (i - 3.5), y * 0.55 - 3], [x * 1.06, y * 1.06]], 7), { fill: p.dark, rim: p.rim, soft: 3, shade: 4 });
      });
    }),
    horn: part([-20, -72, 100, 20], (ctx) => {
      carve(ctx, taper([[26, -12], [46, -14], [62, -28]], 8), { fill: p.mid, rim: p.rim, soft: 3 });
      carve(ctx, taper([[0, 4], [30, -8], [62, -20], [82, -42], [88, -68]], (t) => 17 * (1 - t) ** 0.7), { fill: down(ctx, -68, 6, bone, p.mid, p.dark), rim: p.rim, lift: 1.6 });
      [0.12, 0.2, 0.28, 0.36, 0.44].forEach((t) => { const x = t * 92; const y = 4 - t * 40; line(ctx, new Path2D(`M${x - 2} ${y - 7} Q ${x + 3} ${y} ${x + 1} ${y + 6}`), alpha('#000000', 0.55), 1.4); });
    }),
    jaw: part([-106, -12, 30, 52], (ctx) => {
      for (let i = 0; i < 4; i += 1) carve(ctx, taper([[-66 + i * 22, 30], [-60 + i * 24, 42], [-44 + i * 26, 50]], 9), { fill: p.dark, rim: p.rim, soft: 3 }); // beard of fins
      const shape = new Path2D('M10 -8 C -10 4 -34 10 -58 9 C -76 8 -88 2 -98 -8 C -104 4 -98 20 -84 27 C -62 38 -28 40 -4 34 C 14 30 24 14 22 0 Z');
      carve(ctx, shape, { fill: down(ctx, -8, 38, blend(p.mid, p.fire, 0.18), p.mid, p.deep), rim: p.rim, lift: 1.5 });
      [[-92, 3, -98, -18, 8], [-80, 8, -84, -7, 6], [-68, 10, -70, -4, 6], [-55, 11, -56, -1, 5.5], [-42, 11, -42, 1, 5]].forEach(([a, b, c, d, w]) => carve(ctx, taper([[a, b], [(a + c) / 2 - 1.5, (b + d) / 2], [c, d]], w), { fill: bone, rim: '#ffffff', soft: 3, shade: 2 }));
      line(ctx, along([[-88, 14], [-60, 23], [-20, 22], [10, 12]]), alpha('#000000', 0.6), 1.5);
    }),
    // The inside of the mouth, stretched between the jaws.
    mouth: part([-92, -6, 24, 60], (ctx) => {
      ctx.fillStyle = round(ctx, -22, 14, 74, p.hot, p.fire, blend(p.fire, p.deep, 0.7), p.deep);
      ctx.fill(new Path2D('M2 -4 L -70 0 C -46 14 -42 22 -58 44 L -6 40 Z'));
    }),
    head: part([-124, -62, 44, 40], (ctx) => {
      const shape = new Path2D('M34 -16 C 22 -34 0 -46 -20 -48 C -36 -49 -46 -42 -54 -33 C -66 -28 -82 -30 -92 -31 C -104 -33 -116 -24 -119 -10 C -121 0 -118 9 -112 14 C -108 6 -100 3 -92 5 C -80 9 -70 3 -58 5 C -44 8 -34 18 -20 20 C -6 34 14 36 28 26 C 40 14 42 -2 34 -16 Z');
      // teeth hang behind the lip
      [[-108, 6, -110, 34, 10], [-94, 3, -95, 20, 7], [-82, 4, -83, 17, 6.5], [-69, 3, -69, 17, 6.5], [-57, 4, -56, 16, 6], [-46, 8, -44, 18, 5.5]].forEach(([a, b, c, d, w]) => carve(ctx, taper([[a, b], [(a + c) / 2 - 2, (b + d) / 2], [c + 2, d]], w), { fill: down(ctx, b, d, p.lit, p.rim), rim: '#ffffff', soft: 3, shade: 0 }));
      carve(ctx, shape, { fill: down(ctx, -48, 34, p.lit, p.mid, p.dark, p.deep), rim: p.rim, soft: 12, lift: 1.8 });
      ctx.save();
      ctx.clip(shape);
      for (let i = 0; i < 5; i += 1) for (let j = 0; j < 5; j += 1) line(ctx, new Path2D(`M${-8 + i * 10 - j * 2} ${-30 + j * 11 + (i % 2) * 5} q 7 5 0 11`), alpha(p.rim, 0.16));
      line(ctx, along([[-114, 4], [-92, -2], [-70, -4], [-44, 0], [-20, 12]]), alpha('#000000', 0.55), 1.6);
      line(ctx, along([[-100, -20], [-84, -14], [-68, -16]]), alpha('#000000', 0.5), 1.6);
      ctx.fillStyle = round(ctx, -37, -16, 22, '#000000', alpha('#000000', 0.85), alpha('#000000', 0));
      ctx.fillRect(-60, -40, 48, 48);
      ctx.restore();
      ctx.fillStyle = '#000000';
      ctx.beginPath(); ctx.ellipse(-107, -14, 5, 2.6, -0.7, 0, TAU); ctx.fill();
      // brow ridge with small horns, cheek plate
      carve(ctx, new Path2D('M-60 -22 C -50 -30 -38 -34 -26 -32 C -12 -34 4 -42 16 -56 C 14 -38 4 -24 -12 -20 C -28 -18 -44 -22 -60 -22 Z'), { fill: down(ctx, -56, -18, bone, p.mid, p.dark), rim: p.rim });
      carve(ctx, new Path2D('M-22 6 C -10 -2 6 -4 20 -14 C 16 4 30 6 40 4 C 28 18 8 24 -8 18 Z'), { fill: down(ctx, -14, 22, p.lit, p.dark), rim: p.rim });
      carve(ctx, taper([[-94, -29], [-96, -42], [-86, -56]], 11), { fill: p.mid, rim: p.rim, soft: 4 });
    }),
    lines: part([-124, -62, 44, 40], (ctx) => {
      neon(ctx, along([[-86, -22], [-70, -21], [-58, -14], [-46, -4], [-30, 0]]), p.qi, 0.8);
      neon(ctx, along([[-14, 10], [4, 8], [18, 0]]), p.qi, 0.8);
      neon(ctx, along([[-2, -26], [12, -28], [24, -18]]), p.qi, 0.8);
    }),
    cracks: part([-124, -62, 44, 40], (ctx) => neon(ctx, cracks(9, [[-10, -40, 2, 5], [20, -8, 2.2, 6], [-70, -26, 1.9, 4]]), p.fire, 1.2)),
    // The end of the tail: a torn fin around the last bones.
    tail: part([-46, -66, 46, 40], (ctx) => {
      carve(ctx, new Path2D('M-3 6 C -12 -6 -30 -14 -42 -34 C -30 -32 -26 -34 -20 -40 C -18 -34 -12 -38 -8 -62 C -2 -44 4 -40 10 -36 C 16 -36 26 -34 42 -46 C 36 -22 16 -10 5 8 Z'), { fill: down(ctx, -60, 6, blend(p.mid, p.qi, 0.45), p.mid, p.dark), rim: p.rim, soft: 6 });
      [[-34, -30], [-9, -48], [32, -36]].forEach(([x, y]) => carve(ctx, taper([[0, 4], [x * 0.35, y * 0.5], [x, y]], 6), { fill: p.dark, rim: p.rim, soft: 2, shade: 3 }));
      carve(ctx, taper([[2, -10], [0, 10], [4, 38]], (t) => 7 + t * 9), { fill: p.dark, rim: p.rim, shade: 3 });
    }),
    eye: almond(p, 13, 7.5, 0.13),
  };
}
function drawSerpent(ctx, s) {
  const k = kit('serpent', s.colors, buildSerpent);
  const { p } = k;
  stage(ctx, s, ({ time, rage, lunge, pull, power }) => {
    const roll = (phase) => sway(time, 5, phase, rage);
    const hx = -8 + roll(0) * 4 + pull * 22 - lunge * 16;
    const hy = -44 + roll(0.2) * 3 - pull * 12 + lunge * 20;
    ctx.strokeStyle = alpha(p.qi, 0.35);
    for (let i = 0; i < 3; i += 1) { // rings on the water where it comes out
      const t = (time / 4.5 + i / 3) % 1;
      ctx.globalAlpha = Math.sin(t * Math.PI) * 0.8;
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.ellipse(0, 122, 50 + t * 95, 5 + t * 9, 0, 0, TAU); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    const sink = (x, y) => (128 - y) / 18; // fades where it dips into the water
    put(ctx, k.tail, { x: 128 + roll(0.5) * 3, y: 78 + roll(0.6) * 3, turn: 0.2 + roll(0.5) * 0.1, sx: 0.8, sy: 0.8 });
    bend(ctx, k.body, spline([[56, 130], [74, 92], [104, 82], [126, 104], [131, 108], [129, 100], [128, 90]].slice(0, 4).concat([[134, 134]]), 26), { size: 0.42, overlap: 2, fade: sink });
    const body = spline([[hx + 14, hy], [hx + 58, hy - 20], [104 + roll(-0.12) * 4, -22], [74 + roll(-0.24) * 6, 32], [-10 + roll(-0.36) * 6, 40], [-66 + roll(-0.48) * 4, 72], [-52, 118], [-6, 142]], 64);
    bend(ctx, k.body, body, { overlap: 2.6, fade: sink });
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(-0.2 + roll(0.1) * 0.03 + pull * 0.2 - lunge * 0.14);
    ctx.scale(1.05, 1.05);
    const flare = 0.86 + roll(0.3) * 0.03 + pull * 0.2 + lunge * 0.24;
    put(ctx, k.horn, { x: -2, y: -36, turn: -0.28, sx: 0.86, sy: 0.86 });
    put(ctx, k.frill, { x: 12, y: 0, turn: 0.06 + roll(0.3) * 0.03, sx: flare, sy: flare });
    const open = 0.34 + roll(0.15) * 0.03 + pull * 0.16 + lunge * 0.28;
    put(ctx, k.mouth, { y: 2, sy: 0.85 + lunge * 0.5 + pull * 0.25 });
    glow(ctx, -34, 22, 40, p.fire, 0.3 + power * 0.5);
    put(ctx, k.jaw, { x: -8, y: 18, turn: -open });
    put(ctx, k.head);
    put(ctx, k.horn, { x: 4, y: -34 });
    put(ctx, k.lines, { add: true, opacity: 0.6 + 0.2 * roll(0) + power * 0.3 });
    put(ctx, k.cracks, { add: true, opacity: rage });
    put(ctx, k.eye, { x: -38, y: -15, sx: -1, sy: 1 + power * 0.2 });
    glow(ctx, -38, -15, 24 + power * 16, p.fire, 0.65 + power * 0.35);
    for (const [n, x, y] of [[0, -110, -8], [1, -100, -4]]) { // whiskers
      const points = Array.from({ length: 5 }, (_, i) => [x - i * (9 - n * 6) + roll(-i * 0.13 + n * 0.3) * i * 1.8, y + i * (13 + n * 5) + roll(-i * 0.13) * i]);
      ctx.fillStyle = blend(p.rim, p.qi, 0.4);
      ctx.fill(taper(points, 2.6, 14));
    }
    ctx.restore();
    sparks(ctx, k, time, 8, rage);
  });
}

/* ---------- 2  三足金烏 ---------- */

function buildCrow(p) {
  // A feather that glows towards its tip like paper that burns.
  const feather = (ctx, x, y, angle, length, width, curve, heat = 1) => {
    const shape = blade(x, y, angle, length, width, curve, 0.56);
    const fill = ctx.createLinearGradient(x, y, x + Math.cos(angle) * length, y + Math.sin(angle) * length);
    [[0, p.deep], [0.5, p.dark], [0.74, blend(p.dark, p.fire, 0.3 * heat)], [0.9, blend(p.fire, p.qi, 0.25)], [1, p.qi]].forEach(([t, tone]) => fill.addColorStop(t, heat ? tone : [p.dark, p.deep][t > 0.6 ? 1 : 0]));
    carve(ctx, shape, { fill, rim: p.rim, soft: 5, lift: 1.1, shade: 4, light: 0.9 });
    line(ctx, new Path2D(`M${x} ${y} L ${x + Math.cos(angle) * length * 0.86} ${y + Math.sin(angle) * length * 0.86 + curve * 0.3}`), alpha('#000000', 0.4));
  };
  return {
    flame: flame(p.fire, p.qi),
    // The hand of the wing with the long feathers; 0,0 is the wrist.
    primaries: part([-34, -72, 104, 116], (ctx) => {
      for (let i = 0; i < 9; i += 1) { const t = i / 8; feather(ctx, -4 + t * 2, t * 4, 1.62 - t * 2.36, mix(66, 98, Math.sin(t * 2.2)), 17 - t * 3, -9); }
      for (let i = 0; i < 7; i += 1) { const t = i / 6; feather(ctx, -4, 0, 1.55 - t * 2.05, 44 + t * 6, 13, -5, 0.35); }
      carve(ctx, taper([[-20, 6], [0, -4], [22, -12], [44, -30]], 15), { fill: down(ctx, -30, 8, p.dark, p.deep), rim: p.rim, light: 0.6, soft: 5 });
    }),
    // The arm of the wing; 0,0 is the shoulder, the wrist is at 56,-50.
    arm: part([-24, -72, 78, 84], (ctx) => {
      for (let i = 0; i < 8; i += 1) { const t = i / 7; feather(ctx, mix(56, 0, t), mix(-46, 2, t), 1.5 + t * 0.12, 82 - t * 14, 18, -5); }
      for (let i = 0; i < 8; i += 1) { const t = i / 7; feather(ctx, mix(58, 0, t), mix(-48, 0, t), 1.35 + t * 0.2, 50 - t * 6, 15, -3, 0.3); }
      for (let i = 0; i < 9; i += 1) { const t = i / 8; feather(ctx, mix(60, 0, t), mix(-50, -4, t), 1.2 + t * 0.3, 27, 13, -2, 0); }
      carve(ctx, taper([[-10, 8], [12, -18], [38, -44], [60, -54], [72, -50]], (t) => 18 - t * 10), { fill: down(ctx, -56, 6, p.dark, p.deep), rim: p.rim, light: 0.6, soft: 5, lift: 1.5 });
    }),
    tail: part([-15, 0, 15, 100], (ctx) => {
      feather(ctx, 0, 0, TAU / 4, 98, 23, 0);
      ctx.fillStyle = round(ctx, 0, 72, 7, '#ffffff', p.qi, alpha(p.fire, 0));
      ctx.fillRect(-10, 62, 20, 20);
    }),
    body: part([-40, -50, 40, 72], (ctx) => {
      const shape = new Path2D('M0 -48 C 16 -46 22 -30 30 -14 C 38 6 30 34 16 52 C 10 62 4 68 0 71 C -4 68 -10 62 -16 52 C -30 34 -38 6 -30 -14 C -22 -30 -16 -46 0 -48 Z');
      carve(ctx, shape, { fill: down(ctx, -48, 70, p.mid, p.dark, p.deep), rim: p.rim, soft: 12 });
      ctx.clip(shape);
      for (let row = 6; row >= 0; row -= 1) for (let i = -3; i <= 3; i += 1) carve(ctx, blade(i * 11 + (row % 2) * 5.5, -46 + row * 15, TAU / 4 - i * 0.07, 25, 14, 0, 0.6), { fill: row % 2 ? p.dark : p.deep, rim: p.rim, soft: 4, lift: 1, shade: 3, light: 0.55 - row * 0.05 });
    }),
    leg: part([-24, -12, 24, 72], (ctx) => {
      const toe = (points, w) => carve(ctx, taper(points, w), { fill: down(ctx, 34, 70, p.metal, blend(p.dark, p.metal, 0.3)), rim: p.rim, soft: 3, shade: 3 });
      toe([[0, 42], [2, 36], [10, 40], [9, 48]], 5);
      carve(ctx, taper([[0, 4], [2, 24], [0, 44]], (t) => 8 - t * 2.5), { fill: down(ctx, 0, 44, p.deep, blend(p.dark, p.metal, 0.4)), rim: p.rim, soft: 3 });
      for (let y = 22; y < 40; y += 4) line(ctx, new Path2D(`M-3 ${y}q3 2 6 0`), alpha('#000000', 0.6));
      toe([[0, 42], [-14, 44], [-20, 54], [-15, 66]], 7);
      toe([[0, 42], [14, 44], [20, 54], [15, 66]], 7);
      toe([[0, 41], [-3, 50], [1, 60], [0, 71]], 8);
      for (const [x, a] of [[-6, 1.75], [6, 1.4], [0, 1.57]]) carve(ctx, blade(x, -10, a, 36, 14, 0), { fill: p.dark, rim: p.rim, soft: 4, light: 0.6 });
    }),
    // The sun behind the head: a dial of old bronze and light.
    sun: part([-62, -62, 62, 62], (ctx) => {
      ctx.fillStyle = round(ctx, 0, 0, 40, '#ffffff', p.rim, p.qi, blend(p.qi, p.fire, 0.45));
      ctx.beginPath(); ctx.arc(0, 0, 39, 0, TAU); ctx.fill();
      const band = new Path2D();
      band.arc(0, 0, 50.5, 0, TAU);
      line(ctx, band, alpha(p.deep, 0.9), 19);
      for (const [radius, width] of [[43, 1.6], [59, 0.8]]) { const ring = new Path2D(); ring.arc(0, 0, radius, 0, TAU); neon(ctx, ring, p.qi, width); }
      for (let i = 0; i < 24; i += 1) {
        ctx.save();
        ctx.rotate((i / 24) * TAU);
        ctx.fillStyle = i % 2 ? alpha(p.qi, 0.7) : p.rim;
        ctx.fill(i % 2 ? new Path2D('M46 -0.6 L 51 0 L 46 0.6 Z') : new Path2D('M45 -2.6 Q 52 -1 61 0 Q 52 1 45 2.6 Z'));
        ctx.restore();
      }
    }),
    head: part([-66, -44, 50, 66], (ctx) => {
      for (let i = -3; i <= 3; i += 1) carve(ctx, blade(2 + i * 8, 24 - Math.abs(i), TAU / 4 - i * 0.16, 36 - Math.abs(i) * 3, 13), { fill: p.deep, rim: p.qi, soft: 4, lift: 1, light: 0.45, shade: 3 });
      [[8, -14, -0.62, 40], [12, -8, -0.3, 38], [12, 0, 0.02, 32]].forEach(([x, y, a, l]) => carve(ctx, blade(x, y, a, l, 9, -5), { fill: p.deep, rim: p.fire, soft: 3, shade: 0 })); // crest
      carve(ctx, new Path2D('M-20 4 C -34 8 -44 14 -50 22 C -38 22 -24 20 -8 14 Z'), { fill: p.deep, rim: p.fire, soft: 3, shade: 0 });
      const shape = new Path2D('M-60 14 C -58 0 -44 -12 -26 -15 C -18 -26 0 -30 12 -22 C 24 -14 26 0 24 14 C 26 24 27 30 27 36 C 16 42 -10 42 -21 36 C -20 28 -16 20 -10 13 C -22 8 -32 4 -42 5 C -50 6 -56 9 -60 14 Z');
      carve(ctx, shape, { fill: down(ctx, -28, 44, p.dark, p.deep, p.deep), rim: p.qi, soft: 6, lift: 1.5, shade: 0 });
      line(ctx, along([[-50, 1], [-38, -4], [-26, -6], [-18, -1]]), alpha(p.rim, 0.4));
      for (let i = 0; i < 9; i += 1) line(ctx, new Path2D(`M${-8 + (i % 3) * 11} ${18 + Math.floor(i / 3) * 8} q 4 8 9 1`), alpha(p.rim, 0.2));
    }),
    cracks: part([-40, -50, 40, 72], (ctx) => neon(ctx, cracks(14, [[0, -34, 1.5, 7], [-16, -10, 1.3, 5], [18, -4, 1.7, 6]]), p.fire, 1.3)),
    eye: almond(p, 9, 5.5, 0.12),
  };
}
function drawCrow(ctx, s) {
  const k = kit('crow', s.colors, buildCrow);
  const { p } = k;
  stage(ctx, s, ({ time, rage, lunge, pull, power, breath }) => {
    glow(ctx, 0, -66, 110, p.qi, 0.4 + power * 0.3);
    put(ctx, k.sun, { y: -66, turn: time * 0.06, sx: 1 + power * 0.08, sy: 1 + power * 0.08 });
    [-2, 2, -1, 1, 0].forEach((i) => {
      const turn = -i * 0.34 + sway(time, 4.6, i * 0.12, rage) * 0.04;
      const size = 1.05 - Math.abs(i) * 0.06;
      put(ctx, k.tail, { x: i * 5, y: 34, turn, sx: size, sy: size });
      burn(ctx, k, i * 5 - Math.sin(turn) * 92 * size, 34 + Math.cos(turn) * 92 * size, 0.6, time, i + 3, 0.7);
    });
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.scale(side, 1);
      ctx.translate(17, -20);
      const flap = sway(time, 4.4, 0.05, rage) * 0.055 - pull * 0.26 + lunge * 0.3;
      ctx.rotate(flap);
      ctx.save();
      ctx.translate(54, -48);
      ctx.rotate(sway(time, 4.4, -0.1, rage) * 0.06 - pull * 0.16 + lunge * 0.12);
      put(ctx, k.primaries);
      for (let i = 1; i < 9; i += 1) { // fire on the tips
        const t = i / 8;
        const [a, l] = [1.6 - t * 2.36, mix(66, 98, Math.sin(t * 2.2)) - 5];
        burn(ctx, k, Math.cos(a) * l, Math.sin(a) * l, 0.6 + 0.2 * t + power * 0.4, time, i * 3 + side, 0.7 + power * 0.3, (a + TAU / 4) * 0.75);
      }
      ctx.restore();
      put(ctx, k.arm);
      ctx.restore();
    }
    for (const x of [-22, 22, 0]) put(ctx, k.leg, { x, y: 46 - Math.abs(x) * 0.6 + pull * -6 + lunge * 6, turn: -x * 0.017 + sway(time, 4.4, x * 0.01, rage) * 0.03, sx: 1 + power * 0.1, sy: 1 + power * 0.06 });
    put(ctx, k.body, { sx: 1 + breath * 0.012 });
    put(ctx, k.cracks, { add: true, opacity: rage });
    glow(ctx, 0, 0, 34, p.fire, 0.25 + 0.1 * breath + power * 0.4);
    const nod = sway(time, 5, 0.2, rage) * 0.03 + pull * 0.16 - lunge * 0.2;
    ctx.save();
    ctx.translate(2, -66);
    ctx.rotate(nod);
    put(ctx, k.head);
    put(ctx, k.eye, { x: -12, y: -8, sx: -1.15, sy: 1.15 });
    glow(ctx, -12, -8, 18 + power * 14, s.colors.enemy, 0.7 + power * 0.3);
    ctx.restore();
    sparks(ctx, k, time, 10, 0.35 + rage * 0.65, [140, 110]);
  });
}

/* ---------- 3  九尾妖狐 ---------- */

function buildFox(p) {
  const fur = (ctx, list, tones, light = 0.7) => list.forEach(([x, y, a, l, w]) => carve(ctx, blade(x, y, a, l, w, l * 0.08), { fill: down(ctx, y, y + l, ...tones), rim: p.rim, soft: 5, lift: 1, shade: 4, light }));
  const tail = (front) => part([-30, 0, 30, 158], (ctx) => {
    const wide = (t) => 8 * (1 - t) + 36 * Math.sin(t ** 1.25 * Math.PI) ** 1.5;
    const shape = taper([[0, 0], [0, 60], [0, 120], [0, 157]], wide, 44);
    // tufts that break the outline near the tip
    [[-12, 82, 1.86, 34], [12, 76, 1.28, 36], [-13, 102, 1.74, 34], [14, 96, 1.36, 36]].forEach(([x, y, a, l]) => { carve(ctx, blade(x, y, a, l, 12), { fill: down(ctx, y, y + l, p.dark, blend(p.lit, p.rim, 0.3)), rim: p.rim, soft: 3 }); });
    ctx.fillStyle = down(ctx, 0, 158, p.deep, p.deep, front ? p.dark : p.deep, front ? p.mid : p.dark, front ? p.lit : p.mid, blend(p.lit, p.rim, front ? 0.7 : 0.4), p.rim);
    ctx.fill(shape);
    ctx.save();
    ctx.clip(shape);
    const random = seeded(front ? 3 : 8);
    for (let i = 0; i < 34; i += 1) { // strands
      const [x, y] = [(random() - 0.5) * 40, 20 + random() * 90];
      line(ctx, along([[x * 0.8, y], [x, y + 18], [x * 0.86, y + 40]], 6), i % 3 ? alpha('#000000', 0.26) : alpha(p.rim, 0.14), 1.1);
    }
    // the pale tip begins with a jagged edge
    for (let i = -3; i <= 3; i += 1) { ctx.fillStyle = alpha(p.rim, 0.26); ctx.fill(blade(i * 4, 158, -TAU / 4 + i * 0.08, 40 + (i % 2) * 14, 9)); }
    line(ctx, shape, alpha(p.rim, 0.13), 12);
    line(ctx, shape, alpha(p.rim, 0.24), 6);
    line(ctx, shape, alpha(p.rim, 0.95), 2.2);
    ctx.restore();
    neon(ctx, along([[0, 34], [-3, 70], [2, 104]]), p.fire, 0.7);
  });
  const head = new Path2D();
  const half = new Path2D('M0 -36 L 11 -43 C 15 -74 30 -104 50 -126 C 57 -96 57 -62 47 -34 C 53 -24 60 -12 74 -2 C 64 0 58 2 53 6 C 54 12 56 18 60 25 C 49 22 42 20 36 21 C 28 28 20 38 14 50 C 10 60 5 66 0 68 Z');
  head.addPath(half);
  head.addPath(half, new DOMMatrix([-1, 0, 0, 1, 0, 0]));
  return {
    tails: [tail(false), tail(true)],
    body: part([-66, -20, 66, 126], (ctx) => {
      both(ctx, () => { // haunch, foreleg, claws
        carve(ctx, new Path2D('M20 36 C 42 40 58 64 52 90 C 50 100 58 104 58 111 C 54 116 40 116 33 112 C 32 100 24 80 20 36 Z'), { fill: down(ctx, 30, 112, p.dark, p.deep, p.deep), rim: p.rim });
        carve(ctx, new Path2D('M1 14 C 26 12 38 26 35 46 C 32 64 23 76 22 94 C 22 103 32 106 31 114 C 26 119 13 119 8 114 C 8 104 11 92 9 80 C 8 70 3 60 1 48 Z'), { fill: down(ctx, 14, 116, p.mid, p.dark, p.deep), rim: p.rim });
        [11, 18, 25].forEach((x) => carve(ctx, taper([[x, 108], [x + 2, 114], [x + 1, 124]], 5), { fill: p.rim, rim: '#ffffff', soft: 1, shade: 2 }));
      });
      for (let row = 0; row < 4; row += 1) for (let i = -4; i <= 4; i += 1) fur(ctx, [[i * (11 - row * 1.8), -8 + row * 13 + Math.abs(i) * 1.5, TAU / 4 - i * 0.12, 46 - Math.abs(i) * 3, 11]], [row > 1 ? p.lit : p.mid, p.deep], 0.62);
    }),
    head: part([-84, -130, 84, 78], (ctx) => {
      carve(ctx, head, { fill: down(ctx, -108, 60, p.mid, p.mid, p.dark, p.deep), rim: p.rim, soft: 12, lift: 1.8 });
      both(ctx, () => {
        carve(ctx, new Path2D('M20 -46 C 24 -72 34 -92 47 -112 C 51 -86 50 -62 41 -42 C 34 -49 27 -50 20 -46 Z'), { fill: down(ctx, -112, -42, p.deep, blend(p.deep, p.fire, 0.4)), rim: p.fire, light: 0.5 });
        fur(ctx, [[40, -34, -1.4, 46, 5], [34, -40, -1.34, 38, 4], [27, -44, -1.24, 24, 4]], [p.mid, p.dark], 0.5);
        fur(ctx, [[36, -4, 0.3, 36, 7], [33, 3, 0.62, 33, 7], [27, 9, 0.95, 26, 7], [20, 14, 1.25, 22, 6]], [p.lit, p.dark], 0.7);
        ctx.fillStyle = round(ctx, 26, -10, 26, '#000000', alpha('#000000', 0.8), alpha('#000000', 0));
        ctx.fillRect(0, -36, 56, 54);
        // brow
        carve(ctx, new Path2D('M5 -4 C 12 -17 30 -27 54 -36 C 48 -24 35 -19 25 -14 C 16 -10 10 -3 6 8 Z'), { fill: down(ctx, -32, 4, p.lit, p.dark), rim: p.rim });
      });
      // open mouth, fangs, lower jaw, then the muzzle over them
      both(ctx, () => { ctx.fillStyle = '#000000'; ctx.fill(new Path2D('M0 34 L 15 29 C 16 40 10 54 5 60 L 0 62 Z')); });
      carve(ctx, new Path2D('M-10 50 C -5 57 5 57 10 50 C 9 60 5 69 0 74 C -5 69 -9 60 -10 50 Z'), { fill: down(ctx, 50, 74, p.lit, p.dark), rim: p.rim, soft: 4 });
      both(ctx, () => [[9.5, 34, 9, 51, 4.6], [4, 38, 4, 43, 2.6], [6.5, 57, 6.5, 48, 2.8]].forEach(([a, b, c, d, w]) => carve(ctx, taper([[a, b], [(a + c) / 2 + 1, (b + d) / 2], [c - 1, d]], w), { fill: p.rim, rim: '#ffffff', soft: 2, shade: 2 })));
      carve(ctx, new Path2D('M0 -36 C 4 -28 5 -12 6 2 C 8 14 14 22 16 29 C 14 35 8 38 4 38 C 2 38 1 38 0 37 C -1 38 -2 38 -4 38 C -8 38 -14 35 -16 29 C -14 22 -8 14 -6 2 C -5 -12 -4 -28 0 -36 Z'), { fill: down(ctx, -36, 38, p.lit, p.lit, p.mid, p.dark), rim: p.rim });
      both(ctx, () => { [[7, 10, 13, 18]].forEach(([a, b, c, d]) => line(ctx, new Path2D(`M${a} ${b}Q${a + 5} ${b + 2} ${c} ${d}`), alpha('#000000', 0.6), 1.4)); }); // wrinkles of a snarl
      carve(ctx, new Path2D('M-5 25 C -2 22.5 2 22.5 5 25 C 4 29 2 31 0 32.5 C -2 31 -4 29 -5 25 Z'), { fill: '#000000', rim: p.rim, soft: 2, shade: 0 });
    }),
    lines: part([-84, -112, 84, 66], (ctx) => {
      const mark = new Path2D('M0 -62 C 5 -54 6 -48 0 -36 C -6 -48 -5 -54 0 -62 Z');
      ctx.fillStyle = p.fire; ctx.fill(mark);
      neon(ctx, mark, p.fire, 0.9);
      both(ctx, () => {
        neon(ctx, along([[7, -40], [13, -48], [11, -56]]), p.fire, 0.9);
        neon(ctx, along([[24, 12], [34, 12], [46, 4], [58, -1]]), p.fire, 0.9);
      });
    }),
    cracks: part([-84, -112, 84, 66], (ctx) => { ctx.clip(head); neon(ctx, cracks(31, [[-30, -40, 1.6, 6], [36, -60, 1.7, 7], [50, 0, 2.4, 5], [-50, 4, 0.6, 5]]), p.fire, 1.3); }),
    eye: almond(p, 20, 6.5, 0.09),
  };
}
function drawFox(ctx, s) {
  const k = kit('fox', s.colors, buildFox);
  const { p } = k;
  stage(ctx, s, ({ time, rage, lunge, pull, power, breath }) => {
    [0, -2, 2, -4, 4, -1, 1, -3, 3].forEach((i, order) => { // the back row first
      const front = order > 4 ? 1 : 0;
      const spread = i * (0.31 + pull * 0.035 - lunge * 0.05);
      const long = (front ? 0.92 : 1.04) * (1.12 - Math.abs(i) * 0.035) + pull * 0.05;
      let [x, y] = [i * 3, 52];
      const points = [[x, y]];
      for (let n = 1; n <= 12; n += 1) { // a wave runs from root to tip, the tips curl outwards
        const angle = spread + (i ? Math.sign(i) : 0) * (n / 12) ** 2 * 0.4 + sway(time, 4.8, i * 0.11 - n * 0.055, rage) * 0.19 * (n / 12);
        x += Math.sin(angle) * 13.1 * long;
        y -= Math.cos(angle) * 13.1 * long;
        points.push([x, y]);
      }
      bend(ctx, k.tails[front], points);
      const [tx, ty] = points[11];
      glow(ctx, tx, ty, 20 + power * 14, p.fire, 0.35 + power * 0.5);
      burn(ctx, k, tx, ty - 4, 0.7 + power * 0.6, time, i + 5, 0.35 + power * 0.65);
    });
    put(ctx, k.body, { sx: 0.7 + breath * 0.012, sy: 1.1 });
    ctx.save();
    ctx.translate(sway(time, 6, 0.3, rage) * 1.5, -4 + sway(time, 4.4, -0.12, rage) * 1.6 + 10 + pull * 8 + lunge * 8);
    ctx.rotate(sway(time, 7, 0.1, rage) * 0.022);
    put(ctx, k.head);
    put(ctx, k.lines, { add: true, opacity: 0.7 + 0.2 * sway(time, 3.4, 0, rage) + power * 0.2 });
    put(ctx, k.cracks, { add: true, opacity: rage });
    for (const side of [-1, 1]) {
      put(ctx, k.eye, { x: side * 27, y: -8, sx: -side, sy: 1 + power * 0.35, turn: side * -0.24 });
      glow(ctx, side * 26, -8, 24 + power * 16, p.fire, 0.55 + power * 0.4);
    }
    ctx.restore();
    sparks(ctx, k, time, 8, rage);
  });
}

/* ---------- 4  饕餮 ---------- */

function buildBeast(p) {
  const bronze = blend(p.mid, p.metal, 0.16);
  const bright = blend(p.lit, p.metal, 0.22);
  const metal = (ctx, path, top, bottom, options = {}) => {
    carve(ctx, path, { fill: down(ctx, top, bottom, bright, bronze, p.dark, p.deep), rim: p.rim, soft: 7, lift: 1.5, ...options });
  };
  // A square spiral, the thunder pattern of old bronzes.
  const thunder = (x, y, size, flip = 1) => { let d = `M${x} ${y}`; [1, 1, 0.8, 0.8, 0.55, 0.55, 0.3].forEach((f, i) => { d += [`h${size * f * flip}`, `v${size * f}`, `h${-size * f * flip}`, `v${-size * f}`][i % 4]; }); return new Path2D(d); };
  const engrave = (ctx, path, width = 1.3) => { ctx.save(); ctx.translate(0, 0.9); line(ctx, path, alpha(p.metal, 0.35), width); ctx.restore(); line(ctx, path, alpha('#000000', 0.75), width); };
  const plate = new Path2D('M0 -82 C 24 -84 46 -78 62 -66 C 92 -62 112 -44 122 -20 C 132 -14 140 -14 148 -20 C 146 2 136 14 122 18 C 124 34 116 46 104 54 C 98 44 88 40 78 42 C 52 32 26 34 0 38 Z');
  const face = new Path2D();
  face.addPath(plate);
  face.addPath(plate, new DOMMatrix([-1, 0, 0, 1, 0, 0]));
  return {
    flame: flame(p.qi, p.fire),
    // 0,0 is the root of the horn.
    horn: part([-16, -78, 118, 40], (ctx) => {
      const curve = [[0, 18], [6, -20], [38, -56], [78, -60], [100, -32], [90, -4], [68, -6], [66, -22]];
      const shape = taper(curve, (t) => 37 * (1 - t) ** 0.62, 60);
      metal(ctx, shape, -74, 20, { lift: 2, soft: 10 });
      ctx.save();
      ctx.clip(shape);
      const middle = spline(curve, 40);
      for (let i = 2; i < 30; i += 1) { // ribs of the horn
        const [[ax, ay], [bx, by]] = [middle[i], middle[i + 1]];
        const l = Math.hypot(bx - ax, by - ay);
        const [nx, ny] = [(-(by - ay) / l) * 20, ((bx - ax) / l) * 20];
        engrave(ctx, new Path2D(`M${ax - nx} ${ay - ny} Q ${bx} ${by} ${ax + nx} ${ay + ny}`), i % 4 ? 0.7 : 2);
      }
      ctx.restore();
    }),
    crest: part([-40, -128, 40, -50], (ctx) => {
      both(ctx, () => { metal(ctx, taper([[8, -60], [20, -84], [16, -104], [30, -116]], (t) => 15 * (1 - t) ** 0.7), -116, -60); });
      metal(ctx, new Path2D('M0 -126 C 6 -114 12 -108 8 -98 L 14 -98 L 14 -84 L 10 -84 L 12 -56 L -12 -56 L -10 -84 L -14 -84 L -14 -98 L -8 -98 C -12 -108 -6 -114 0 -126 Z'), -126, -56);
      engrave(ctx, new Path2D('M0 -112 V -60'));
    }),
    throat: part([-88, 14, 88, 118], (ctx) => {
      ctx.fillStyle = round(ctx, 0, 84, 80, p.hot, p.fire, blend(p.fire, p.qi, 0.6), p.qi, blend(p.qi, '#000000', 0.65), '#000000');
      ctx.fill(new Path2D('M-86 20 H 86 C 84 60 72 96 52 112 H -52 C -72 96 -84 60 -86 20 Z'));
      both(ctx, () => { for (let i = 0; i < 4; i += 1) line(ctx, along([[14 + i * 19, 24], [12 + i * 16, 62], [6 + i * 11, 108]]), alpha('#000000', 0.32), 3 + i); }); // ribs of the gullet
    }),
    jaw: part([-104, -44, 104, 60], (ctx) => {
      const shape = new Path2D('M-96 -40 C -88 -34 -80 -26 -74 -10 C -52 6 -26 10 0 10 C 26 10 52 6 74 -10 C 80 -26 88 -34 96 -40 C 102 -10 90 22 64 38 C 52 44 42 42 32 50 C 22 44 12 46 0 56 C -12 46 -22 44 -32 50 C -42 42 -52 44 -64 38 C -90 22 -102 -10 -96 -40 Z');
      metal(ctx, shape, -30, 52, { lift: 1.9 });
      both(ctx, () => {
        [[10, 14, 0.9], [27, 13, 1], [44, 9, 1.1]].forEach(([x, y, f]) => metal(ctx, taper([[x, y + 2], [x + 1, y - 10 * f], [x, y - 20 * f]], 14), y - 20, y + 10, { soft: 4, fill: down(ctx, y - 20, y + 4, blend(p.rim, p.metal, 0.3), p.mid) }));
        metal(ctx, taper([[66, 6], [74, -14], [66, -38]], 18), -40, 10, { soft: 5, fill: down(ctx, -38, 6, p.rim, p.metal, p.mid) });
        engrave(ctx, taper(coil(76, 8, 14, 1.6, 2.6, -1), (t) => 4 * (1 - t)));
        [12, 32, 52].forEach((x) => engrave(ctx, thunder(x, 22 - x * 0.07, 12), 1.1));
      });
      metal(ctx, new Path2D('M0 12 L 7 24 L 5 46 L 0 54 L -5 46 L -7 24 Z'), 12, 54, { soft: 4 });
    }),
    face: part([-154, -92, 154, 98], (ctx) => {
      both(ctx, () => { // upper teeth hang behind the lip
        [[10, 34, 13, 20], [27, 33, 14, 22], [45, 34, 14, 20]].forEach(([x, y, w, l]) => metal(ctx, taper([[x, y], [x + 1, y + l / 2], [x, y + l]], w), y, y + l, { fill: down(ctx, y, y + l, p.mid, blend(p.rim, p.metal, 0.3)), soft: 4, shade: 0 }));
        metal(ctx, taper([[70, 30], [80, 56], [76, 80], [62, 95]], (t) => 21 * (1 - t) ** 0.7), 30, 95, { fill: down(ctx, 30, 95, p.mid, p.metal, p.rim), shade: 0 });
      });
      carve(ctx, face, { fill: down(ctx, -84, 54, bronze, p.dark, p.deep), rim: p.rim, soft: 12, lift: 2 });
      both(ctx, () => {
        // the ground between the ornaments is filled with thunder pattern
        [[18, -72], [34, -72], [62, -52], [78, -46], [118, -8], [94, 24], [104, 36], [84, 30], [66, 22]].forEach(([x, y]) => engrave(ctx, thunder(x, y, 10), 1));
        // cheek volute, socket, brow, lip
        metal(ctx, taper([[128, -4], ...coil(98, 4, 21, 1.5, -0.4, 1)], (t) => 12 * (1 - t) ** 0.5 + 1, 60), -20, 28, { soft: 5 });
        ctx.fillStyle = round(ctx, 45, -14, 36, '#000000', alpha('#000000', 0.92), alpha('#000000', 0));
        ctx.fillRect(4, -50, 82, 74);
        metal(ctx, new Path2D('M6 -10 C 18 -30 38 -44 62 -44 C 80 -44 90 -34 94 -20 C 82 -27 68 -28 54 -22 C 38 -16 26 -8 14 6 Z'), -42, -4, { lift: 2 });
        metal(ctx, taper([[70, -40], [92, -46], ...coil(106, -36, 12, 1.2, -1.9, 1)], (t) => 13 * (1 - t) ** 0.6 + 1, 50), -56, -20, { soft: 5 });
        metal(ctx, taper([[14, 4], [34, 14], [58, 10], [78, -4]], (t) => 9 * Math.sin(mix(0.12, 1, t) * Math.PI) ** 0.7), 0, 16, { soft: 4 });
        metal(ctx, taper([[6, 34], [40, 28], [76, 36], [96, 50], [108, 40]], (t) => 11 - t * 5), 24, 50, { soft: 4 });
        metal(ctx, taper([[10, 14], ...coil(20, 20, 10, 1.3, 3.6, 1)], (t) => 9 * (1 - t) ** 0.5 + 1, 40), 8, 32, { soft: 4 });
      });
      // the ridge that divides the face, with steps like the flange of a bronze vessel
      metal(ctx, new Path2D('M0 -86 L 9 -80 L 9 -66 L 6 -66 L 6 -58 L 10 -58 L 10 -44 L 6 -44 L 6 -36 L 10 -34 C 9 -14 10 2 14 20 C 8 32 4 34 0 40 C -4 34 -8 32 -14 20 C -10 2 -9 -14 -10 -34 L -6 -36 L -6 -44 L -10 -44 L -10 -58 L -6 -58 L -6 -66 L -9 -66 L -9 -80 Z'), -86, 40, { lift: 2 });
    }),
    lines: part([-154, -92, 154, 60], (ctx) => {
      neon(ctx, new Path2D('M0 -76 V 24'), p.fire, 0.9);
      both(ctx, () => {
        neon(ctx, along([[128, -4], ...coil(98, 4, 21, 1.5, -0.4, 1)], 50), p.qi, 0.9);
        neon(ctx, along([[18, -20], [38, -33], [60, -36], [80, -31]]), p.qi, 0.8);
        [[18, -72], [34, -72], [62, -52], [78, -46]].forEach(([x, y]) => neon(ctx, thunder(x, y, 10), p.qi, 0.7));
      });
    }),
    cracks: part([-154, -92, 154, 60], (ctx) => { ctx.clip(face); neon(ctx, cracks(6, [[-26, -80, 1.7, 6], [46, -76, 1.8, 7], [124, -4, 2.7, 6], [-112, 26, -0.5, 6], [-90, -60, 1.1, 5]]), p.fire, 1.1); }),
    // A long eye under a heavy lid, its inner corner drawn down to the nose.
    eye: part([-32, -18, 32, 18], (ctx) => {
      const shape = new Path2D('M-30 13 C -20 2 -8 -4 6 -9 C 16 -12 24 -14 32 -17 C 28 -2 20 10 4 13 C -8 15 -20 11 -30 13 Z');
      ctx.fillStyle = round(ctx, 3, 0, 27, p.hot, p.fire, blend(p.fire, p.qi, 0.75), blend(p.qi, '#000000', 0.45), blend(p.qi, '#000000', 0.85));
      ctx.fill(shape);
      ctx.clip(shape);
      ctx.fillStyle = '#000000';
      ctx.beginPath(); ctx.ellipse(3, 1, 2.6, 11, 0, 0, TAU); ctx.fill();
      const ring = new Path2D(); ring.arc(3, 1, 11.5, 0, TAU);
      line(ctx, ring, alpha('#000000', 0.55), 1.8);
    }),
  };
}
function drawBeast(ctx, s) {
  const k = kit('beast', s.colors, buildBeast);
  const { p } = k;
  stage(ctx, s, ({ time, rage, lunge, pull, power, breath }) => {
    const open = breath * 1.5 + pull * 5 + lunge * 15;
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.scale(side, 1);
      put(ctx, k.horn, { x: 40, y: -66, turn: sway(time, 6, side * 0.06, rage) * 0.012 - pull * 0.08 + lunge * 0.07 });
      ctx.restore();
    }
    put(ctx, k.crest);
    put(ctx, k.throat, { sy: 1 + open * 0.008 });
    glow(ctx, 0, 80, 66, p.qi, 0.35 + 0.12 * sway(time, 2.6, 0, rage) + power * 0.5);
    for (let i = -3; i <= 3; i += 1) burn(ctx, k, i * 13, 92 - Math.abs(i) * 3 + open * 0.6, 1.25 - Math.abs(i) * 0.13 + power * 0.4, time, i + 9, 0.65 + power * 0.35);
    put(ctx, k.jaw, { y: 74 + open });
    put(ctx, k.face);
    put(ctx, k.lines, { add: true, opacity: 0.45 + 0.2 * sway(time, 3.8, 0, rage) + power * 0.4 });
    put(ctx, k.cracks, { add: true, opacity: rage * (0.8 + 0.2 * wave(time, 1.5)) });
    for (const side of [-1, 1]) {
      put(ctx, k.eye, { x: side * 46, y: -9, sx: side * 0.95, sy: 0.9 + power * 0.2 });
      glow(ctx, side * 46, -11, 34 + power * 20, p.fire, 0.45 + power * 0.45);
    }
    sparks(ctx, k, time, 12, 0.3 + rage * 0.7);
  });
}

// cores: where the weak spot opens, at rest; the lunge moves them by up to 18 px.
export const BOSSES_LOW = [
  { name: '千年竹魈', title: '竹林之主', cores: [[0, -76], [82, 10], [0, 90]], draw: (ctx, state) => drawBamboo(ctx, state) },
  { name: '寒潭蛟', title: '潭底千年一夢', cores: [[98, -28], [14, 52], [-58, 84]], draw: (ctx, state) => drawSerpent(ctx, state) },
  { name: '三足金烏', title: '扶桑墜日', cores: [[0, 2], [-68, -62], [68, -62]], draw: (ctx, state) => drawCrow(ctx, state) },
  { name: '九尾妖狐', title: '紫雲迷心', cores: [[0, -42], [0, 50], [-96, -46]], draw: (ctx, state) => drawFox(ctx, state) },
  { name: '饕餮', title: '吞天之口', cores: [[0, -66], [-98, 4], [98, 4]], draw: (ctx, state) => drawBeast(ctx, state) },
];
