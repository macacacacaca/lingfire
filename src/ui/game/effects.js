// Effects: light, sparks, numbers, warnings. Every effect is a pure function of its own progress (part 0..1) or time.
import { TAU, alpha, at, blend, clamp, easeIn, easeInOut, easeOut, glow, layer, mix, overshoot, seeded, wave } from './paint.js';
import { PLACES } from './places.js';

const WHITE = '#ffffff';
const INK = '#04060a';
const AMBER = PLACES[0].enemy;
const GOLD = PLACES[2].qi;
const hot = (color, share = 0.5) => blend(color, WHITE, share);
const step = (t, from, to) => clamp((t - from) / (to - from)); // the progress of one section
const hump = (t) => Math.sin(clamp(t) * Math.PI); // 0, 1, 0

const sprites = new Map();
function once(key, make) {
  if (!sprites.has(key)) sprites.set(key, make());
  return sprites.get(key);
}

function light(ctx, opacity, draw) {
  if (opacity <= 0) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha *= clamp(opacity);
  draw(ctx);
  ctx.restore();
}

// Soft darkness: light on a bright moon is only visible when there is some shade below it.
function shade(ctx, x, y, radius, opacity) {
  if (opacity <= 0) return;
  const soft = once('shade', () => {
    const { canvas, ctx: c } = layer(128, 128, 1);
    const fill = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (const [stop, strength] of [[0, 1], [0.35, 0.75], [0.7, 0.25], [1, 0]]) fill.addColorStop(stop, alpha(INK, strength));
    c.fillStyle = fill;
    c.fillRect(0, 0, 128, 128);
    return canvas;
  });
  ctx.save();
  ctx.globalAlpha *= clamp(opacity);
  ctx.drawImage(soft, x - radius, y - radius, radius * 2, radius * 2);
  ctx.restore();
}

// Adds a sliver with two pointed ends to the current path, so that many need only one fill.
function needle(ctx, x0, y0, x1, y1, width, belly = 0.5) {
  const length = Math.hypot(x1 - x0, y1 - y0) || 1;
  const [nx, ny] = [(-(y1 - y0) / length) * width, ((x1 - x0) / length) * width];
  const [mx, my] = [mix(x0, x1, belly), mix(y0, y1, belly)];
  ctx.moveTo(x0, y0);
  ctx.quadraticCurveTo(mx + nx, my + ny, x1, y1);
  ctx.quadraticCurveTo(mx - nx, my - ny, x0, y0);
}

// Like ribbon(), but with any width along the way: widthAt(0..1). Sharp corners for lightning.
function band(points, widthAt, sharp = false) {
  const last = points.length - 1;
  const [left, right] = [[], []];
  points.forEach(([x, y], i) => {
    const [ax, ay] = points[Math.max(i - 1, 0)];
    const [bx, by] = points[Math.min(i + 1, last)];
    const half = widthAt(i / last) / 2 / (Math.hypot(bx - ax, by - ay) || 1);
    left.push([x - (by - ay) * half, y + (bx - ax) * half]);
    right.push([x + (by - ay) * half, y - (bx - ax) * half]);
  });
  const path = new Path2D();
  const line = [...left, ...right.reverse()];
  path.moveTo(...line[0]);
  for (let i = 1; i < line.length; i += 1) {
    const [x, y] = line[i];
    const [nx, ny] = line[(i + 1) % line.length];
    if (sharp || i === last || i === last + 1) path.lineTo(x, y);
    else path.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
  }
  path.closePath();
  return path;
}

function circle(ctx, x, y, radius, width, squash = 1) {
  if (radius <= 0 || width <= 0) return;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.ellipse(x, y, radius, radius * squash, 0, 0, TAU);
  ctx.stroke();
}

// Sparks: slivers that start fast, slow down, fall a little and shrink.
function sparks(ctx, { part, x, y, angle, spread, count, reach, width, seed, start = 4 }) {
  const random = seeded(seed + 7);
  ctx.beginPath();
  for (let i = 0; i < count; i += 1) {
    const way = angle + (random() + random() - 1) * spread;
    const far = reach * mix(0.35, 1, random() ** 1.6);
    const life = clamp(part / mix(0.6, 1, random()));
    const head = start + far * easeOut(life);
    const tail = start + far * easeOut(life - 0.16);
    const fall = life * life * 12;
    if (life < 1) needle(ctx, x + Math.cos(way) * tail, y + Math.sin(way) * tail + fall * 0.7, x + Math.cos(way) * head, y + Math.sin(way) * head + fall, width * (1 - life) * Math.min(1, life * 5), 0.75);
  }
  ctx.fill();
}

// ---- Array circles (陣法): thin rings, drawn once with radius 100 and then only turned, scaled and faded ----

// A mark that looks like seal script but means nothing.
function mark(c, random, size) {
  c.beginPath();
  // Mirrored left and right and always at least three beams high, or it would look like a Latin letter.
  const half = size * 0.5;
  for (const row of [-1, -0.33, 0.33, 1]) {
    const long = random() < 0.25 ? 0.3 : mix(0.6, 1, random());
    c.moveTo(-half * long, row * half);
    c.lineTo(half * long, row * half);
  }
  c.moveTo(0, -half * 1.25);
  c.lineTo(0, random() < 0.5 ? half * 1.25 : -half * 0.33);
  const [side, top] = [half * mix(0.55, 1, random()), random() < 0.5 ? -half : -half * 0.33];
  for (const way of [-1, 1]) { c.moveTo(way * side, top); c.lineTo(way * side, half); }
  c.stroke();
}
const around = (c, count, draw, offset = 0) => {
  for (let i = 0; i < count; i += 1) at(c, 0, 0, () => draw(i), { turn: ((i + offset) / count) * TAU });
};
const dot = (c, x, y, r) => { c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); };
const polygon = (c, corners, radius, skip = 1, turn = 0) => {
  c.beginPath();
  for (let i = 0; i < corners; i += 1) {
    const angle = turn + ((i * skip) / corners) * TAU;
    c.lineTo(Math.sin(angle) * radius, -Math.cos(angle) * radius);
  }
  c.closePath();
  c.stroke();
};
const DISCS = {
  dial(c) {
    circle(c, 0, 0, 99, 1.6);
    circle(c, 0, 0, 95, 0.6);
    around(c, 72, (i) => c.fillRect(-0.5, -93, i % 6 ? 0.8 : 1.5, i % 6 ? 3.5 : 8));
    around(c, 4, () => { c.beginPath(); c.moveTo(0, -84); c.lineTo(3.5, -78); c.lineTo(0, -70); c.lineTo(-3.5, -78); c.fill(); });
  },
  runes(c) {
    const random = seeded(31);
    circle(c, 0, 0, 99, 0.8);
    circle(c, 0, 0, 82, 1.4);
    c.lineWidth = 0.9;
    around(c, 24, (i) => (i % 6 ? at(c, 0, -90.5, () => mark(c, random, 9)) : (dot(c, 0, -90.5, 2), c.fillRect(-0.5, -99, 1, 5), c.fillRect(-0.5, -87, 1, 5))));
  },
  star(c) {
    c.lineWidth = 1;
    polygon(c, 4, 98);
    polygon(c, 4, 98, 1, TAU / 8);
    c.lineWidth = 0.5;
    polygon(c, 8, 98, 3);
    circle(c, 0, 0, 69, 1.3);
    around(c, 8, () => { dot(c, 0, -97, 2.6); circle(c, 0, -69, 3.6, 0.8); });
  },
  orbit(c) {
    // Arcs like circuit tracks, with nodes at their ends.
    c.lineCap = 'round';
    for (const [radius, from, to, width] of [[99, 0.02, 0.3, 1.8], [99, 0.36, 0.44, 0.8], [99, 0.52, 0.83, 1.8], [99, 0.87, 0.95, 0.8], [93, 0.24, 0.55, 0.8], [93, 0.74, 1.06, 0.8]]) {
      c.lineWidth = width;
      c.beginPath();
      c.arc(0, 0, radius, from * TAU, to * TAU);
      c.stroke();
      if (width > 1) for (const end of [from, to]) dot(c, Math.cos(end * TAU) * radius, Math.sin(end * TAU) * radius, 2.6);
    }
  },
  trigrams(c) {
    c.lineWidth = 1;
    polygon(c, 8, 99, 1, TAU / 16);
    c.lineWidth = 0.6;
    polygon(c, 8, 82, 1, TAU / 16);
    around(c, 8, (i) => {
      for (let row = 0; row < 3; row += 1) {
        const y = -90 + row * 4.2;
        if ([7, 3, 5, 1, 0, 4, 2, 6][i] & (1 << row)) c.fillRect(-12, y, 24, 1.9);
        else { c.fillRect(-12, y, 10, 1.9); c.fillRect(2, y, 10, 1.9); }
      }
    });
  },
  lotus(c) {
    // Broad at the foot and pointed at the tip, side by side like the seat of a Buddha.
    const petals = (count, inner, outer, wide, offset) => around(c, count, () => {
      c.beginPath();
      c.moveTo(-wide, -inner);
      c.bezierCurveTo(-wide * 1.15, -mix(inner, outer, 0.55), -wide * 0.3, -mix(inner, outer, 0.7), 0, -outer);
      c.bezierCurveTo(wide * 0.3, -mix(inner, outer, 0.7), wide * 1.15, -mix(inner, outer, 0.55), wide, -inner);
      c.stroke();
    }, offset);
    c.lineWidth = 1.1;
    petals(16, 81, 100, 14, 0);
    petals(16, 82, 92, 8, 0);
    c.lineWidth = 0.6;
    petals(16, 84, 97, 9, 0.5);
    circle(c, 0, 0, 79, 1.2);
  },
};
// Takes the calls above and keeps them as paths, one per line width: thin lines are drawn many times faster
// than a large turned picture that is almost empty, and they stay sharp at every size.
class Pen {
  lineWidth = 1;
  matrix = new DOMMatrix();
  stack = [];
  strokes = new Map();
  fills = new Path2D();
  beginPath() { this.path = new Path2D(); }
  stroke() {
    if (!this.strokes.has(this.lineWidth)) this.strokes.set(this.lineWidth, new Path2D());
    this.strokes.get(this.lineWidth).addPath(this.path, this.matrix);
  }
  fill() { this.fills.addPath(this.path, this.matrix); }
  fillRect(...box) { this.beginPath(); this.path.rect(...box); this.fill(); }
  save() { this.stack.push(this.matrix); }
  restore() { this.matrix = this.stack.pop(); }
  translate(x, y) { this.matrix = this.matrix.translate(x, y); }
  rotate(turn) { this.matrix = this.matrix.rotate((turn * 360) / TAU); }
  scale(x, y) { this.matrix = this.matrix.scale(x, y); }
}
for (const call of ['moveTo', 'lineTo', 'arc', 'ellipse', 'bezierCurveTo', 'closePath']) Pen.prototype[call] = function (...values) { this.path[call](...values); };

// melt: [from, to], the heights in the picture between which the lower part fades away, so that nothing shines behind the text.
function disc(ctx, kind, color, x, y, radius, turn, opacity, { squash = 1, melt } = {}) {
  if (opacity <= 0.004 || radius <= 2) return;
  const { strokes, fills } = once(kind, () => {
    const pen = new Pen();
    DISCS[kind](pen);
    return pen;
  });
  const thin = clamp(100 / radius, 0.9, 1.7); // large arrays keep fine lines, small ones do not fade away
  ctx.save();
  ctx.globalAlpha *= clamp(opacity);
  ctx.translate(x, y);
  ctx.scale(radius / 100, (radius / 100) * squash);
  ctx.rotate(turn);
  const paint = (tone) => {
    if (!melt) return tone;
    const [from, to] = melt.map((height) => ((height - y) / radius) * 100);
    const fill = ctx.createLinearGradient(Math.sin(turn) * from, Math.cos(turn) * from, Math.sin(turn) * to, Math.cos(turn) * to);
    fill.addColorStop(0, tone);
    fill.addColorStop(1, alpha(tone, 0));
    return fill;
  };
  ctx.strokeStyle = ctx.fillStyle = paint(hot(color, 0.35));
  ctx.fill(fills);
  for (const [width, path] of strokes) {
    ctx.lineWidth = width * thin;
    ctx.stroke(path);
  }
  // A faint wide line around the strongest one makes it glow.
  ctx.globalAlpha *= 0.16;
  ctx.strokeStyle = paint(color);
  const strongest = Math.max(...strokes.keys());
  ctx.lineWidth = strongest * thin * 4.5;
  ctx.stroke(strokes.get(strongest));
  ctx.restore();
}

// ---- 靈氣 ----

export function drawQi(ctx, { part, from, to, colors, seed = 1, size = 0.5 }) {
  if (part <= 0 || part >= 1) return;
  const random = seeded(seed + 3);
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const bow = (random() < 0.5 ? -1 : 1) * mix(0.2, 0.42, random());
  // An S curve: out to one side first, then into the belly from the other side.
  const p = [from, [from[0] + dx * 0.36 - dy * bow, from[1] + dy * 0.36 + dx * bow], [to[0] - dx * 0.22 + dy * bow * 0.7, to[1] - dy * 0.22 - dx * bow * 0.7], to];
  const place = (t) => [0, 1].map((k) => (1 - t) ** 3 * p[0][k] + 3 * (1 - t) ** 2 * t * p[1][k] + 3 * (1 - t) * t * t * p[2][k] + t ** 3 * p[3][k]);
  const head = mix(0.1, 1, step(part, 0, 0.72) ** 1.15); // starts at the edge of the picture, so that it is seen at once
  const tail = step(part, 0.24, 0.98) ** 1.5;
  const count = 24;
  const spine = Array.from({ length: count }, (_, i) => place(mix(head, tail, i / (count - 1))));
  const strands = 1 + Math.round(size * 4);
  const width = mix(1.8, 3.6, size);
  const swing = mix(1.5, 13, size);

  light(ctx, 1, () => {
    const body = (s) => Math.min(1, s * 7 + 0.1) * (1 - s) ** 0.8;
    ctx.fillStyle = alpha(colors.qiDeep, 0.2);
    ctx.fill(band(spine, (s) => (width * 3 + swing * 1.5) * body(s)));
    for (let k = 0; k < strands; k += 1) {
      const strand = spine.map(([x, y], i) => {
        const s = i / (count - 1);
        const [ax, ay] = spine[Math.max(i - 1, 0)];
        const [bx, by] = spine[Math.min(i + 1, count - 1)];
        const u = mix(head, tail, s);
        const off = (Math.sin(u * 13 + (k / strands) * TAU - part * 5) * swing * (k === 0 ? 0.25 : 1) * Math.sqrt(1 - u) * Math.min(1, 0.15 + s * 2.2) * (1 - s * 0.55)) / (Math.hypot(bx - ax, by - ay) || 1);
        return [x - (by - ay) * off, y + (bx - ax) * off];
      });
      const thick = width * (k === 0 ? 1.25 : k % 2 ? 0.7 : 0.45);
      ctx.fillStyle = alpha(colors.qi, 0.35);
      ctx.fill(band(strand, (s) => thick * 2.4 * body(s)));
      ctx.fillStyle = k % 2 ? colors.qi : hot(colors.qi, 0.6);
      ctx.fill(band(strand, (s) => thick * body(s)));
    }
    ctx.fillStyle = hot(colors.qi, 0.7);
    ctx.beginPath();
    for (let i = 0; i < 3 + size * 16; i += 1) {
      const u = mix(head, tail, random() * 1.15);
      const [ox, oy, r] = [random() - 0.5, random() - 0.5, mix(0.5, 1.5, random())];
      if (u <= 0.02 || u >= 0.98) continue;
      const [x, y] = place(u);
      const far = (8 + swing * 3) * (1 - u);
      ctx.moveTo(x + ox * far + r, y + oy * far);
      ctx.arc(x + ox * far, y + oy * far, r, 0, TAU);
    }
    ctx.fill();
  });
  if (head < 1) glow(ctx, ...spine[0], 10 + size * 14, colors.qi, 0.8);
  const sink = step(part, 0.6, 1);
  if (sink > 0) {
    glow(ctx, ...to, 16 + size * 26, colors.qi, hump(sink) * 0.85);
    ctx.strokeStyle = alpha(hot(colors.qi), hump(sink) * 0.7);
    circle(ctx, ...to, (1 - easeOut(sink)) * (16 + size * 14), 1);
  }
}

// ---- Sword and blows ----

export function drawSwordTrail(ctx, { points, colors, power = 0.5 }) {
  if (points.length < 2) return;
  const end = points[points.length - 1];
  const fade = (color, opacity) => {
    const fill = ctx.createLinearGradient(...points[0], ...end);
    fill.addColorStop(0, alpha(color, opacity));
    fill.addColorStop(0.35, alpha(color, opacity * 0.55));
    fill.addColorStop(1, alpha(color, 0));
    return fill;
  };
  const width = mix(4, 9, power);
  const body = (s) => Math.min(1, s * 5 + 0.2) * (1 - s) ** 1.2;
  ctx.fillStyle = fade(colors.qiDeep, 0.6); // not added as light: it must also be seen in front of the moon
  ctx.fill(band(points, (s) => width * 1.9 * body(s)));
  light(ctx, 1, () => {
    ctx.fillStyle = fade(colors.qi, 0.75);
    ctx.fill(band(points, (s) => width * body(s)));
    ctx.fillStyle = fade(hot(colors.light, 0.6), 1);
    ctx.fill(band(points, (s) => width * 0.32 * body(s)));
    // Two hair-thin lines beside it: the cut air.
    ctx.fillStyle = fade(colors.qi, 0.6);
    for (const side of [-1, 1]) {
      ctx.fill(band(points.map(([x, y], i) => {
        const [ax, ay] = points[Math.max(i - 1, 0)];
        const [bx, by] = points[Math.min(i + 1, points.length - 1)];
        const off = (side * width * (1.25 - (i / points.length) * 0.5)) / (Math.hypot(bx - ax, by - ay) || 1);
        return [x - (by - ay) * off, y + (bx - ax) * off];
      }), (s) => 0.9 * hump(s ** 0.6)));
    }
  });
}

export function drawHit(ctx, { part, x, y, angle = -Math.PI / 2, colors, power = 0.5, seed = 1 }) {
  if (part <= 0 || part >= 1) return;
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const long = mix(48, 118, power);
  const open = easeOut(part / 0.22);
  const close = easeInOut(step(part, 0.15, 0.75)); // the tail follows the tip, so the cut runs through the enemy
  const width = mix(4, 8.5, power) * (1 - close) * mix(0.6, 1, open);
  const cut = (stretch, wide) => {
    ctx.beginPath();
    const [a, b] = [mix(-0.8, 0.75, close) * long * stretch, mix(-0.5, 1, open) * long * stretch];
    needle(ctx, x + c * a, y + s * a, x + c * b, y + s * b, width * wide, 0.6);
    ctx.fill();
  };
  shade(ctx, x, y, long * 0.6, 0.55 * (1 - part) ** 2);
  ctx.fillStyle = alpha(blend(colors.qiDeep, INK, 0.25), 0.75);
  cut(1.06, 2.3);
  light(ctx, 1, () => {
    ctx.fillStyle = alpha(colors.qi, 0.8);
    cut(1, 1.3);
    // A short glint across the cut marks the point of the blow.
    const glint = long * 0.34 * easeOut(part / 0.15) * (1 - easeIn(part / 0.6));
    ctx.fillStyle = hot(colors.qi, 0.6);
    ctx.beginPath();
    needle(ctx, x - s * glint - c * glint * 0.35, y + c * glint - s * glint * 0.35, x + s * glint + c * glint * 0.35, y - c * glint + s * glint * 0.35, width * 0.4);
    ctx.fill();
    ctx.fillStyle = alpha(hot(colors.qi, 0.55), 1);
    sparks(ctx, { part, x, y, angle, spread: 0.75, count: Math.round(mix(6, 15, power)), reach: long * 1.1, width: mix(1.8, 2.8, power), seed });
    ctx.strokeStyle = alpha(hot(colors.qi, 0.4), (1 - part) ** 1.5);
    circle(ctx, x, y, mix(5, mix(20, 40, power), easeOut(part)), 2.4 * (1 - part));
  });
  glow(ctx, x, y, long * 0.62, colors.qi, 1 * (1 - part) ** 2.5);
  ctx.fillStyle = WHITE;
  cut(0.94, 0.6);
}

// ---- Numbers ----

const KINDS = {
  normal: { size: 17, rise: 26 },
  strong: { size: 25, rise: 30 },
  final: { size: 42, rise: 20 },
  gain: { size: 14, rise: 46 },
};
const texts = new Map();
function printed(text, kind, colors) {
  const key = `${kind}|${text}|${colors.name}`;
  if (texts.has(key)) return texts.get(key);
  if (texts.size >= 40) texts.delete(texts.keys().next().value);
  const { size } = KINDS[kind];
  const font = `italic 800 ${size}px "Avenir Next Condensed", "PingFang TC", system-ui, sans-serif`;
  const ruler = layer(1, 1).ctx;
  ruler.font = font;
  const width = Math.ceil(ruler.measureText(text).width + size * 1.2);
  const height = Math.ceil(size * 1.9);
  const { canvas, ctx: c } = layer(width, height, 2.5); // sharp at its largest too
  c.font = font;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.lineJoin = 'round';
  const [x, y] = [width / 2, height / 2];
  const face = c.createLinearGradient(0, y - size * 0.4, 0, y + size * 0.4);
  const low = { normal: blend(colors.light, colors.qi, 0.35), strong: colors.qi, final: GOLD, gain: GOLD }[kind];
  face.addColorStop(0.25, WHITE);
  face.addColorStop(0.62, kind === 'normal' ? hot(low) : hot(low, 0.25));
  face.addColorStop(1, kind === 'final' ? PLACES[2].qiDeep : low);
  c.shadowColor = INK;
  c.shadowBlur = size * 0.6;
  c.strokeStyle = alpha(INK, 0.92);
  c.lineWidth = 2.2 + size * 0.07;
  c.strokeText(text, x, y);
  c.shadowBlur = 0;
  c.fillStyle = face;
  c.fillText(text, x, y);
  const made = { canvas, width, height };
  texts.set(key, made);
  return made;
}

export function drawNumber(ctx, { part, x, y, text, colors, kind = 'normal' }) {
  if (part < 0 || part >= 1) return;
  const { canvas, width, height } = printed(String(text), kind, colors);
  const { size, rise } = KINDS[kind];
  const scale = part < 0.1 ? mix(0.6, 1.25, easeOut(part / 0.1)) : mix(1.25, 1, easeInOut((part - 0.1) / 0.12));
  const top = y - rise * (kind === 'gain' ? easeOut(part) : 0.25 * easeOut(part / 0.2) + 0.75 * step(part, kind === 'normal' ? 0.25 : 0.5, 1) ** 1.6);
  const opacity = Math.min(1, part / 0.04) * (1 - step(part, 0.62, 1) ** 1.5);
  if (kind === 'final') {
    // Two slivers of light shoot out to the sides behind the last number.
    const far = width * mix(0.4, 0.95, easeOut(part / 0.25));
    if (part < 0.4) glow(ctx, x, top, width * 0.55, PLACES[2].qiDeep, 0.7 * (1 - part / 0.4));
    light(ctx, opacity, () => {
      ctx.fillStyle = hot(GOLD, 0.3);
      ctx.beginPath();
      needle(ctx, x - far, top + size * 0.42, x + far, top + size * 0.42, 3 * (1 - step(part, 0.1, 0.8)));
      ctx.fill();
    });
  }
  ctx.save();
  ctx.globalAlpha *= clamp(opacity);
  ctx.drawImage(canvas, x - (width * scale) / 2, top - (height * scale) / 2, width * scale, height * scale);
  ctx.restore();
}

// ---- The boss strikes ----

export function drawWarning(ctx, { part, x, y, colors, time = 0 }) {
  if (part <= 0 || part >= 1) return;
  const urgent = easeIn(part);
  const color = blend(blend(AMBER, colors.enemy, 0.15), WHITE, urgent * 0.45);
  const seen = Math.min(1, part / 0.1);
  const radius = mix(66, 17, part ** 1.4);
  const turn = time * 0.25 + part ** 3 * 3;
  ctx.save();
  ctx.globalAlpha *= seen;
  shade(ctx, x, y, 34, 0.75);
  ctx.strokeStyle = alpha(INK, 0.2);
  for (const wide of [16, 24, 32]) circle(ctx, x, y, radius + 6, wide);
  disc(ctx, 'runes', AMBER, x, y, radius + 9, turn, mix(0.55, 1, part));
  // Four wedges point inwards and close in: "here, soon", also without color.
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 4; i += 1) {
    const angle = TAU / 8 + (i / 4) * TAU;
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    const [near, far, half] = [radius + 1, radius + mix(13, 19, urgent), mix(3.5, 7, urgent)];
    ctx.moveTo(x + c * near, y + s * near);
    ctx.lineTo(x + c * far - s * half, y + s * far + c * half);
    ctx.lineTo(x + c * (far - 4), y + s * (far - 4));
    ctx.lineTo(x + c * far + s * half, y + s * far - c * half);
    ctx.closePath();
  }
  ctx.fill();
  ctx.strokeStyle = color;
  circle(ctx, x, y, radius, mix(1.2, 3.4, urgent));
  // The target: its rim fills like a clock.
  ctx.strokeStyle = alpha(color, 0.35);
  circle(ctx, x, y, 17, 1);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(x, y, 17, -TAU / 4, -TAU / 4 + part * TAU);
  ctx.stroke();
  // A blade over a diamond: reads as "!".
  const grow = mix(0.8, 1.15, urgent);
  ctx.fillStyle = hot(color, 0.35);
  ctx.beginPath();
  ctx.moveTo(x - 2.9 * grow, y - 9.5 * grow);
  ctx.lineTo(x, y - 11.5 * grow);
  ctx.lineTo(x + 2.9 * grow, y - 9.5 * grow);
  ctx.lineTo(x, y + 3.5 * grow);
  ctx.closePath();
  ctx.moveTo(x, y + 5 * grow);
  ctx.lineTo(x + 2.7 * grow, y + 7.8 * grow);
  ctx.lineTo(x, y + 10.6 * grow);
  ctx.lineTo(x - 2.7 * grow, y + 7.8 * grow);
  ctx.closePath();
  ctx.fill();
  glow(ctx, x, y, mix(26, 58, urgent), AMBER, mix(0.2, 0.75, urgent));
  ctx.restore();
}

export function drawParry(ctx, { part, x, y, colors, seed = 1 }) {
  if (part <= 0 || part >= 1) return;
  const radius = 46 * mix(0.55, 1, overshoot(part / 0.3)) + part * 8;
  const left = 1 - easeInOut(step(part, 0.3, 1));
  shade(ctx, x, y, 64, 0.6 * left);
  disc(ctx, 'trigrams', colors.qi, x, y, radius, part * 0.35, left);
  disc(ctx, 'dial', colors.light, x, y, radius * 0.66, -part * 0.9, left);
  const flare = (1 - part) ** 2.5;
  light(ctx, 1, () => {
    ctx.fillStyle = alpha(colors.qi, 0.3 * flare);
    ctx.beginPath();
    for (let i = 0; i < 8; i += 1) ctx.lineTo(x + Math.sin(part * 0.35 + (i + 0.5) / 8 * TAU) * radius, y - Math.cos(part * 0.35 + (i + 0.5) / 8 * TAU) * radius);
    ctx.fill();
    // The clash: a wide flat star.
    const wide = 78 * easeOut(part / 0.2) * (1 - easeIn(part / 0.8));
    ctx.fillStyle = hot(colors.light, 0.7);
    ctx.beginPath();
    needle(ctx, x - wide, y, x + wide, y, 9 * flare);
    needle(ctx, x, y - wide * 0.6, x, y + wide * 0.4, 6 * flare);
    ctx.fill();
    ctx.fillStyle = hot(colors.trim, 0.45);
    sparks(ctx, { part, x, y: y - 6, angle: -Math.PI / 2, spread: 1.35, count: 22, reach: 105, width: 2.6, seed, start: 14 });
    ctx.strokeStyle = alpha(hot(colors.qi), 0.8 * (1 - part) ** 1.5);
    circle(ctx, x, y, mix(20, 82, easeOut(part)), 2.6 * (1 - part));
  });
  glow(ctx, x, y, 60, colors.qi, flare);
}

export function drawWeakSpot(ctx, { time, x, y, colors, open = 1 }) {
  if (open <= 0.01) return;
  const breath = 1 + wave(time, 3.2) * 0.04;
  const spread = easeInOut(open);
  const color = hot(colors.qi, 0.35);
  ctx.save();
  ctx.globalAlpha *= clamp(open * 2.5);
  shade(ctx, x, y, 44, 0.6 * open);
  ctx.strokeStyle = color;
  ctx.lineJoin = 'round';
  // Petals stay folded like a bud and open with the core.
  for (const [count, long, wide, way, line] of [[8, 33, 7, 0.22, 1.1], [8, 22, 6, 0.22, 0.7]]) {
    ctx.lineWidth = line;
    ctx.beginPath();
    for (let i = 0; i < count; i += 1) {
      const angle = time * way + ((i + (long < 30 ? 0.5 : 0)) / count) * TAU + (1 - spread) * 1.4;
      const [c, s] = [Math.cos(angle), Math.sin(angle)];
      const put = (along, side) => [x + c * along - s * side, y + s * along + c * side];
      const [from, to, half] = [6, mix(13, long, spread) * breath, wide * mix(0.25, 1, spread)];
      ctx.moveTo(...put(from, 0));
      ctx.bezierCurveTo(...put(mix(from, to, 0.3), half), ...put(mix(from, to, 0.75), half * 0.8), ...put(to, 0));
      ctx.bezierCurveTo(...put(mix(from, to, 0.75), -half * 0.8), ...put(mix(from, to, 0.3), -half), ...put(from, 0));
    }
    ctx.stroke();
  }
  disc(ctx, 'orbit', colors.qi, x, y, mix(20, 41, spread) * breath, -time * 0.35, open * 0.8);
  at(ctx, x, y, () => {
    ctx.lineWidth = 1.6;
    ctx.fillStyle = alpha(colors.qi, 0.3);
    ctx.beginPath();
    for (const [px, py] of [[0, -9], [6.5, 0], [0, 9], [-6.5, 0]]) ctx.lineTo(px, py);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = WHITE;
    ctx.beginPath();
    needle(ctx, 0, -6, 0, 6, 3.2);
    ctx.fill();
  }, { scale: breath * mix(0.6, 1, spread), turn: wave(time, 9) * 0.3 });
  glow(ctx, x, y, 38, colors.qi, (0.5 + wave(time, 1.6) * 0.15) * open);
  ctx.restore();
}

// ---- Lightning ----

function crooked(random, [ax, ay], [bx, by], rough, depth) {
  if (!depth) return [[bx, by]];
  const [dx, dy] = [bx - ax, by - ay];
  const off = (random() - 0.5) * rough;
  const share = mix(0.38, 0.62, random());
  const middle = [ax + dx * share - dy * off, ay + dy * share + dx * off];
  return [...crooked(random, [ax, ay], middle, rough, depth - 1), ...crooked(random, middle, [bx, by], rough, depth - 1)];
}
export function drawLightning(ctx, { part, from, to, colors, seed = 1, power = 0.6 }) {
  if (part < 0 || part >= 1) return;
  const random = seeded(seed + 11);
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const heading = Math.atan2(to[1] - from[1], to[0] - from[0]);
  const main = [from, ...crooked(random, from, to, 0.55, 5)];
  const bolts = [[main, 1]];
  for (let i = 0; i < 3 + power * 4; i += 1) {
    const root = main[Math.floor(mix(3, 25, random()))];
    const way = heading + (i % 2 ? 1 : -1) * mix(0.35, 0.95, random());
    const far = length * mix(0.12, 0.34, random());
    bolts.push([[root, ...crooked(random, root, [root[0] + Math.cos(way) * far, root[1] + Math.sin(way) * far], 0.6, 3)], 0.45]);
  }
  const left = (1 - part) ** 1.6;
  const width = mix(2.8, 5, power) * mix(0.35, 1, left);
  const paint = (color, wide) => {
    ctx.fillStyle = color;
    for (const [points, share] of bolts) ctx.fill(band(points, share === 1 ? (s) => width * wide * mix(1, 0.5, s) * Math.min(1, 0.4 + s * 4) : (s) => width * wide * share * (1 - s), true));
  };
  ctx.save();
  ctx.globalAlpha *= left;
  paint(alpha(INK, 0.3), 3.6); // a dark seam, or a white bolt in front of a white moon would be lost
  paint(alpha(colors.qiDeep, 0.8), 2.2);
  paint(hot(colors.light, 0.7), 0.8);
  ctx.restore();
  glow(ctx, ...from, 26 + power * 20, colors.qi, left * 0.6);
  glow(ctx, ...to, 30 + power * 34, colors.qi, left * 0.9);
  light(ctx, left, () => {
    ctx.fillStyle = hot(colors.light);
    sparks(ctx, { part, x: to[0], y: to[1], angle: heading + Math.PI, spread: 1.5, count: 10, reach: 30 + power * 40, width: 2, seed });
  });
}

// ---- 萬劍齊發 ----

const SEAT = [190, 400];
const RAIN = { called: 0.36, start: 0.44, end: 0.78, flight: 0.1, last: 0.86 };
// When every sword lands (parts 0..1, the huge one last): for shaking, sounds and numbers.
export const swordRainHits = (count = 24) => [
  ...Array.from({ length: count }, (_, i) => RAIN.start + RAIN.flight + (RAIN.end - RAIN.start - RAIN.flight) * (i / Math.max(count - 1, 1)) ** 0.6),
  RAIN.last,
];

export function drawSwordRain(ctx, { part, to, colors, seed = 1, count = 24, drawSword }) {
  if (part <= 0 || part >= 1) return;
  const random = seeded(seed + 5);
  const hits = swordRainHits(count);
  const calm = step(part, RAIN.called, RAIN.start); // the breath of silence
  const gone = step(part, RAIN.start, RAIN.end);
  const ring = easeOut(part / 0.2) * (1 - gone);
  disc(ctx, 'dial', colors.qi, ...SEAT, 62, part * 1.6, ring * 0.7, { melt: MELT });
  disc(ctx, 'runes', colors.qi, ...SEAT, 84, -part * 1.1, ring * mix(0.55, 0.9, calm) * step(part, 0.08, 0.25), { melt: MELT });

  // Slots on one to three fans, from the inside out; the open side is below, where the text is.
  const fans = [[92, 90, 0.24], [130, 123, 0.34], [168, 156, 0.42]].slice(count > 22 ? 0 : 1, count > 12 ? 3 : 2);
  const whole = fans.reduce((sum, fan) => sum + fan[2], 0);
  let given = 0;
  const slots = fans.flatMap(([wide, high, share], r) => {
    const many = r === fans.length - 1 ? count - given : Math.round((count * share) / whole);
    given += many;
    return Array.from({ length: many }, (_, i) => {
      const angle = -TAU / 4 + ((i + 0.5) / many - 0.5) * 3.5;
      return [SEAT[0] + Math.cos(angle) * wide, SEAT[1] + Math.sin(angle) * high, angle];
    });
  });
  // They come one after the other, but leave from all sides.
  const turns = slots.map((_, i) => [random(), i]).sort((a, b) => a[0] - b[0]);
  const leaves = [];
  turns.forEach(([, i], turn) => (leaves[i] = hits[turn]));
  const landed = [];
  slots.forEach(([sx, sy, angle], i) => {
    const side = Math.sign(sx - SEAT[0]) || 1;
    const lift = [mix(sx, to[0], 0.1) + side * mix(10, 60, random()), mix(-40, 60, random())];
    const goal = [to[0] + (random() - 0.5) * 46, to[1] + (random() - 0.5) * 44];
    const fly = (part - leaves[i]) / RAIN.flight + 1;
    if (fly >= 1) { landed.push([goal, (part - leaves[i]) / 0.065, i, goal[0] - lift[0], goal[1] - lift[1]]); return; }
    if (fly <= 0) {
      const born = step(part, (i / count) * (RAIN.called - 0.07), (i / count) * (RAIN.called - 0.07) + 0.07);
      if (!born) return;
      const back = easeInOut(calm) * 7 + (1 - overshoot(born)) * 34; // drawn back like a bow before the shot
      const float = Math.sin(part * 14 + i * 1.7) * 1.5 * (1 - calm);
      const [x, y] = [sx - Math.cos(angle) * back, sy - Math.sin(angle) * back + float];
      if (born < 1) glow(ctx, x, y, 30, colors.qi, hump(born) * 0.9);
      at(ctx, x, y, () => drawSword(ctx, { glow: 0 }), { scale: 0.62 * mix(0.6, 1, born), turn: angle + TAU / 4, opacity: born });
      return;
    }
    // Up in a high curve and down on the target, faster and faster.
    const place = (t) => [0, 1].map((k) => (1 - t) ** 2 * [sx, sy][k] + 2 * (1 - t) * t * lift[k] + t * t * goal[k]);
    const now = fly ** 1.7;
    const points = Array.from({ length: 9 }, (_, k) => place(Math.max(now - k * 0.045 * (0.3 + fly), 0)));
    const width = 7 * hump(Math.min(fly * 1.4, 0.5));
    const body = band(points, (s) => width * (1 - s));
    light(ctx, 1, () => { ctx.fillStyle = alpha(colors.qi, 0.55); ctx.fill(body); });
    const [[ax, ay], [bx, by]] = [place(now + 0.01), place(now - 0.01)];
    // It turns from its place in the fan into the direction of its flight.
    const swerve = Math.atan2(ay - by, ax - bx) - angle;
    const turn = angle + Math.atan2(Math.sin(swerve), Math.cos(swerve)) * easeOut(fly / 0.4);
    at(ctx, ...points[0], () => drawSword(ctx, { glow: 1 }), { scale: 0.62, turn: turn + TAU / 4 });
  });
  for (const [goal, age, i, dx, dy] of landed) if (age < 1) drawHit(ctx, { part: Math.max(age, 0.05), x: goal[0], y: goal[1], angle: Math.atan2(dy, dx), colors, power: 0.15, seed: seed + i });

  // The last one: as tall as the sky.
  const fall = step(part, RAIN.end - 0.02, RAIN.last);
  if (fall > 0) {
    const after = step(part, RAIN.last, 1);
    const y = mix(-190, to[1] - 62, fall ** 2.2);
    const left = 1 - easeInOut(after);
    const beam = pillarOf(colors.qi);
    light(ctx, 0.75 * fall * (1 - easeOut(after)), () => ctx.drawImage(beam, to[0] - 34, -40, 68, y + 60));
    at(ctx, to[0], y, () => drawSword(ctx, { glow: after ? 0 : 1 }), { scale: 3.4, turn: Math.PI, opacity: Math.min(1, fall * 4) * left });
    if (after > 0) {
      drawHit(ctx, { part: Math.max(after, 0.03), x: to[0], y: to[1], angle: Math.PI / 2, colors, power: 1, seed });
      light(ctx, (1 - after) ** 1.4, () => {
        ctx.fillStyle = hot(colors.qi, 0.5);
        ctx.beginPath();
        needle(ctx, to[0] - 170 * easeOut(after), to[1], to[0] + 170 * easeOut(after), to[1], 9 * (1 - after));
        ctx.fill();
        ctx.strokeStyle = hot(colors.qi);
        circle(ctx, ...to, 120 * easeOut(after), 2 * (1 - after));
        circle(ctx, ...to, 165 * easeOut(after), 1.4 * (1 - after), 0.3);
      });
    }
  }
}

// ---- Promotion ----

// A column of light with soft sides that starts at its lower end.
function pillarOf(color) {
  return once(`pillar${color}`, () => {
    const { canvas, ctx: c } = layer(64, 128, 1);
    const across = c.createLinearGradient(0, 0, 64, 0);
    for (const [stop, strength] of [[0, 0], [0.25, 0.12], [0.42, 0.55], [0.5, 1], [0.58, 0.55], [0.75, 0.12], [1, 0]]) across.addColorStop(stop, alpha(color, strength));
    c.fillStyle = across;
    c.fillRect(0, 0, 64, 128);
    c.globalCompositeOperation = 'destination-in';
    const along = c.createLinearGradient(0, 0, 0, 128);
    for (const [stop, strength] of [[0, 0.15], [0.5, 0.75], [0.88, 1], [1, 0]]) along.addColorStop(stop, alpha(color, strength));
    c.fillStyle = along;
    c.fillRect(0, 0, 64, 128);
    return canvas;
  });
}
function petalOf(color) {
  return once(`petal${color}`, () => {
    const { canvas, ctx: c } = layer(32, 32, 3);
    c.translate(16, 16);
    c.shadowColor = color;
    c.shadowBlur = 14;
    const fill = c.createLinearGradient(0, -8, 0, 9);
    fill.addColorStop(0, hot(color, 0.8));
    fill.addColorStop(1, alpha(color, 0.45));
    c.fillStyle = fill;
    c.fill(new Path2D('M0.6 -8 C5.5 -5 5.6 3 -0.4 9 C-4.6 4 -5 -3 -1.4 -6.6 L-0.6 -5.4 Z'));
    return canvas;
  });
}

export function drawAscension(ctx, { part, colors, next, width = 380, height = 548 }) {
  if (part <= 0 || part >= 1) return;
  const [x, ground] = SEAT;
  const y = ground - 46 * easeInOut((part - 0.12) / 0.26); // the cultivator floats up like this in stage.js
  const pillar = step(part, 0.13, 0.33);
  const still = step(part, 0.34, 0.375); // the pillar closes, everything goes dark
  const burst = step(part, 0.4, 1);
  if (burst > 0) { // the old place stays dark while the new one opens like an eye, see stage.js
    const reach = 640 * easeInOut(step(part, 0.4, 0.62)) + 6;
    const night = ctx.createRadialGradient(x, ground - 60, reach * 0.8, x, ground - 60, reach + 1);
    night.addColorStop(0, alpha(INK, 0));
    night.addColorStop(1, alpha(INK, 0.8));
    ctx.fillStyle = night;
  } else ctx.fillStyle = alpha(INK, mix(0.35 * easeInOut(part / 0.3), 0.8, still));
  ctx.fillRect(0, 0, width, height);

  if (part < 0.36) {
    const random = seeded(77);
    for (let i = 0; i < 16; i += 1) {
      const angle = (i * 0.618 % 1) * 3.8 - TAU / 4 - 1.9; // from all sides except from below
      const start = (i / 16) * 0.17 + random() * 0.015;
      drawQi(ctx, { part: step(part, start, start + 0.13), from: [x + Math.cos(angle) * 330, y + Math.sin(angle) * 430], to: [x, y + 8], colors, seed: i + 40, size: 0.12 + random() * 0.3 });
    }
  }
  if (pillar > 0 && still < 1) {
    const shine = easeInOut(pillar * 1.4) * (1 - still);
    const wide = mix(14, 150, easeInOut(pillar)) * (1 - easeOut(still)) + 4;
    const top = mix(ground - 40, -90, easeOut(pillar * 1.6));
    light(ctx, 0.85 * shine, () => {
      ctx.drawImage(pillarOf(colors.qi), x - wide / 2, top, wide, ground + 44 - top);
      ctx.drawImage(pillarOf(hot(colors.light, 0.6)), x - wide / 7, top, wide / 3.5, ground + 36 - top);
      // Fine lines rush upwards inside.
      const random = seeded(5);
      ctx.fillStyle = hot(colors.qi, 0.6);
      ctx.beginPath();
      for (let i = 0; i < 22; i += 1) {
        const off = (random() - 0.5) * wide * 0.8;
        const run = (random() + part * mix(9, 16, random())) % 1;
        const ly = mix(ground + 20, top, run);
        needle(ctx, x + off, ly, x + off, ly - mix(20, 70, random()) * hump(run), 1.3);
      }
      ctx.fill();
    });
    ['dial', 'runes', 'orbit'].forEach((kind, i) => {
      const up = step(pillar, 0.15 + i * 0.2, 0.5 + i * 0.2);
      disc(ctx, kind, colors.qi, x, mix(ground + 26, ground - 30 - i * 105, easeOut(up)), mix(20, 88 - i * 16, easeOut(up)) * (1 - easeIn(still)), part * (i % 2 ? -9 : 9), hump(up * 0.5) * (1 - still), { squash: 0.24 });
    });
  }
  // One spark is all that is left in the dark.
  const spark = still * (1 - step(part, 0.4, 0.44));
  glow(ctx, x, y + 4, 34, hot(next.qi, 0.4), spark * 0.9);
  if (burst <= 0) return;

  const flash = easeOut(step(part, 0.4, 0.42)) * (1 - step(part, 0.42, 0.56)) ** 2;
  if (flash > 0) glow(ctx, x, y, 330, blend(next.qi, next.light, 0.35), flash); // bright in the middle, the corners stay dark
  const open = easeOut(step(part, 0.4, 0.66));
  const fade = 1 - easeInOut(step(part, 0.66, 0.94));
  glow(ctx, x, y, mix(50, 130, open), next.qi, 0.9 * (1 - step(part, 0.41, 0.7)) ** 1.5);
  const [cx, cy] = [width / 2, mix(y - 20, 178, open)]; // the great array rises into the sky and frames the moon
  disc(ctx, 'runes', next.qi, cx, cy, 156 * open, part * 2.2, fade);
  disc(ctx, 'dial', next.trim, cx, cy, 127 * open, -part * 3, fade * 0.85);
  disc(ctx, 'trigrams', next.qi, cx, cy, 109 * open, part * 1.4, fade * 0.9 * step(part, 0.43, 0.5));
  disc(ctx, 'lotus', next.light, cx, cy, 88 * open, -part * 2, fade * 0.9 * step(part, 0.46, 0.54));
  light(ctx, 1, () => {
    // Rays that turn slowly while they shrink.
    const rays = step(part, 0.4, 0.62);
    if (rays < 1) {
      const lengths = seeded(9);
      ctx.fillStyle = alpha(hot(next.qi, 0.4), 0.5 * (1 - rays));
      ctx.beginPath();
      for (let i = 0; i < 28; i += 1) {
        const angle = (i / 28) * TAU + part * 0.8 + lengths() * 0.15;
        const [near, far] = [mix(16, 150, easeOut(rays)), mix(40, mix(180, 430, lengths()), easeOut(rays * 1.3))];
        needle(ctx, x + Math.cos(angle) * near, y + Math.sin(angle) * near, x + Math.cos(angle) * far, y + Math.sin(angle) * far, mix(1.5, 6, lengths()) * (1 - rays), 0.25);
      }
      ctx.fill();
    }
    ctx.strokeStyle = hot(next.qi, 0.3);
    for (let i = 0; i < 3; i += 1) {
      const run = step(part, 0.4 + i * 0.03, 0.62 + i * 0.05);
      if (run <= 0 || run >= 1) continue;
      const far = easeOut(run) * (340 - i * 70);
      circle(ctx, x, y, far, 2.2 * (1 - run) ** 1.3);
      circle(ctx, x, y, far * 0.965, 0.7 * (1 - run));
    }
  });
  const random = seeded(21);
  const tones = [petalOf(next.qi), petalOf(next.trim), petalOf(next.light)];
  ctx.save();
  for (let i = 0; i < 60; i += 1) {
    const [born, life, px, py, size, spin] = [0.42 + random() * 0.26, mix(0.24, 0.32, random()), random() * (width + 40) - 20, random(), random() ** 2.2, random()];
    const age = step(part, born, born + life);
    if (age <= 0 || age >= 1) continue;
    const top = py * 330 - 10 + age * mix(70, 150, size);
    const swing = age * mix(5, 9, spin) + spin * TAU;
    ctx.save();
    ctx.globalAlpha = hump(age) ** 0.6 * mix(1, 0.6, size) * clamp((470 - top) / 50);
    ctx.translate(px + Math.sin(swing) * mix(10, 26, spin), top);
    ctx.rotate(Math.cos(swing) * 0.9 + spin * 3);
    ctx.scale(mix(0.8, 2.1, size) * mix(0.35, 1, Math.abs(Math.sin(swing * 0.8))), mix(0.8, 2.1, size));
    ctx.drawImage(tones[i % 3], -16, -16, 32, 32);
    ctx.restore();
  }
  ctx.restore();
}

// ---- The array behind the cultivator ----

//   kind, radius, seconds per turn, first realm, opacity
const RINGS = [
  ['dial', 62, 90, 0, 0.85],
  ['runes', 78, -130, 1, 0.8],
  ['star', 57, 160, 2, 0.4],
  ['orbit', 84, 72, 3, 0.85],
  ['trigrams', 107, 220, 5, 0.75],
  ['lotus', 134, -280, 7, 0.75],
];
const MELT = [405, 456];
// The rings turn so slowly that ten pictures a second look the same as sixty: they are painted on a sheet ten times
// a second, and every frame only copies it.
const STEPS = 10;
function auraSheet(time, colors, realm) {
  const sheet = once('aura', () => layer(280, 200));
  const step10 = Math.floor(time * STEPS);
  if (sheet.key === `${realm}|${step10}`) return sheet.canvas;
  sheet.key = `${realm}|${step10}`;
  const { ctx } = sheet;
  const now = step10 / STEPS;
  ctx.clearRect(0, 0, 280, 200);
  if (realm === 7 || realm === 9) shade(ctx, 140, 130, 128, realm === 9 ? 0.66 : 0.5); // the bright places
  glow(ctx, 140, 140, 84, colors.qi, 0.55 + wave(now, 4.6) * 0.05);
  for (const [kind, radius, seconds, first, opacity] of RINGS) {
    if (realm >= first) disc(ctx, kind, colors.qi, 140, 140, radius * (1 + wave(now, 4.6) * 0.012), (now / seconds) * TAU, opacity);
  }
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = sheet.melt ??= (() => {
    const fill = ctx.createLinearGradient(0, MELT[0] - SEAT[1] + 140, 0, MELT[1] - SEAT[1] + 140);
    fill.addColorStop(0, alpha(INK, 0));
    fill.addColorStop(1, INK);
    return fill;
  })();
  ctx.fillRect(0, MELT[0] - SEAT[1] + 140, 280, 60);
  ctx.restore();
  return sheet.canvas;
}
export function drawAura(ctx, { time, energy = 0.5, colors, realm = 0 }) {
  const [x, y] = SEAT;
  const bright = mix(0.32, 1, clamp(energy));
  ctx.save();
  ctx.globalAlpha *= bright;
  ctx.drawImage(auraSheet(time, colors, realm), x - 140, y - 140, 280, 200);
  ctx.restore();
  // Points of light travel on the rings, more of them in higher realms.
  const rings = RINGS.filter((ring) => realm >= ring[3]);
  for (let i = 0; i < 2 + realm; i += 1) {
    const [, radius, seconds] = rings[i % rings.length];
    const angle = (time / seconds) * -3 * TAU + i * 2.4;
    const [px, py] = [x + Math.cos(angle) * radius, y + Math.sin(angle) * radius];
    const seen = bright * clamp((450 - py) / 30);
    if (seen <= 0) continue;
    glow(ctx, px, py, 9, colors.qi, seen);
    ctx.fillStyle = alpha(hot(colors.qi, 0.8), seen);
    dot(ctx, px, py, 1.3);
  }
}
