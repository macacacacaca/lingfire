// Small tools that all drawings share.

export const TAU = Math.PI * 2;
export const clamp = (value, low = 0, high = 1) => Math.min(Math.max(value, low), high);
export const mix = (a, b, share) => a + (b - a) * share;
export const easeOut = (t) => 1 - (1 - clamp(t)) ** 3;
export const easeIn = (t) => clamp(t) ** 3;
export const easeInOut = (t) => ((t = clamp(t)) < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);
export const overshoot = (t) => 1 + 2.7 * (clamp(t) - 1) ** 3 + 1.7 * (clamp(t) - 1) ** 2;
export const wave = (time, seconds, phase = 0) => Math.sin((time / seconds + phase) * TAU);

// The same numbers every time for the same seed, so that a drawing does not change from frame to frame.
export function seeded(seed) {
  let n = seed * 2654435761;
  return () => {
    n = (n + 0x6d2b79f5) | 0;
    let t = Math.imul(n ^ (n >>> 15), 1 | n);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export const alpha = (hex, opacity) => `rgb(${channels(hex).join(' ')} / ${opacity})`;
export function blend(hexA, hexB, share) {
  const b = channels(hexB);
  return `#${channels(hexA).map((v, i) => Math.round(mix(v, b[i], share)).toString(16).padStart(2, '0')).join('')}`;
}

export function layer(width, height, scale = 2) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  return { canvas, ctx };
}

// A soft round light, painted once per color and then only copied: much cheaper than shadows or blur.
const glows = new Map();
const GLOW_SIZE = 64;
export function glow(ctx, x, y, radius, color, opacity = 1) {
  if (!glows.has(color)) {
    const { canvas, ctx: soft } = layer(GLOW_SIZE * 2, GLOW_SIZE * 2, 1);
    const fill = soft.createRadialGradient(GLOW_SIZE, GLOW_SIZE, 0, GLOW_SIZE, GLOW_SIZE, GLOW_SIZE);
    for (const [at, strength] of [[0, 1], [0.12, 0.72], [0.3, 0.32], [0.55, 0.1], [1, 0]]) fill.addColorStop(at, alpha(color, strength));
    soft.fillStyle = fill;
    soft.fillRect(0, 0, GLOW_SIZE * 2, GLOW_SIZE * 2);
    glows.set(color, canvas);
  }
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha *= clamp(opacity);
  ctx.drawImage(glows.get(color), x - radius, y - radius, radius * 2, radius * 2);
  ctx.restore();
}

// Draws at a place without changing anything for what is drawn next.
export function at(ctx, x, y, draw, { scale = 1, turn = 0, opacity = 1 } = {}) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(turn);
  ctx.scale(scale, scale);
  ctx.globalAlpha *= clamp(opacity);
  draw(ctx);
  ctx.restore();
}

// The look of every figure: a dark body whose edge is lit on the side of the light.
//   box: [left, top, right, bottom] of the shape      from: where the light comes from, [0, -1] is above
export function figure(ctx, path, { fill, rim, box, from = [0, -1], width = 1.5, strength = 1 }) {
  ctx.save();
  ctx.fillStyle = fill;
  ctx.fill(path);
  ctx.clip(path);
  const [x, y] = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
  const [dx, dy] = [(from[0] * (box[2] - box[0])) / 2, (from[1] * (box[3] - box[1])) / 2];
  for (const [wide, opacity] of [[13, 0.04], [10, 0.05], [7.5, 0.06], [5.4, 0.08], [3.6, 0.1], [2.2, 0.14], [1, 1]]) {
    const light = ctx.createLinearGradient(x + dx, y + dy, x - dx, y - dy);
    light.addColorStop(0, alpha(rim, opacity * strength));
    light.addColorStop(0.45, alpha(rim, opacity * strength * 0.45));
    light.addColorStop(0.85, alpha(rim, 0));
    ctx.strokeStyle = light;
    ctx.lineWidth = width * 2 * wide; // the outer half is cut off by the clip
    ctx.stroke(path);
  }
  ctx.restore();
}

// A band that gets thinner towards its end: hair, ribbons, tails, trails. points: [[x, y], ...]
export function ribbon(points, from, to = 0) {
  const path = new Path2D();
  const edge = (side) => points.map(([x, y], i) => {
    const [ax, ay] = points[Math.max(i - 1, 0)];
    const [bx, by] = points[Math.min(i + 1, points.length - 1)];
    const length = Math.hypot(bx - ax, by - ay) || 1;
    const half = (mix(from, to, i / (points.length - 1)) / 2) * side;
    return [x - ((by - ay) / length) * half, y + ((bx - ax) / length) * half];
  });
  const outline = [...edge(1), ...edge(-1).reverse()];
  path.moveTo(...outline[0]);
  for (let i = 1; i < outline.length; i += 1) {
    const [x, y] = outline[i];
    const [nx, ny] = outline[(i + 1) % outline.length];
    path.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
  }
  path.closePath();
  return path;
}
