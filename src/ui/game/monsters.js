// Ten small monsters, one per realm, and how a killed one dissolves.
// Unmoving parts are painted once per realm (sprites); what bends or flaps is drawn anew each frame.
import { withPicture } from './art.js';
import { TAU, alpha, blend, clamp, easeIn, easeInOut, easeOut, glow, layer, mix, ribbon, seeded, wave } from './paint.js';

const SCALE = 3; // sprites are finer than the screen, so that they stay crisp when turned
const PI = Math.PI;

const shadesOf = new Map();
function shades(colors) {
  if (!shadesOf.has(colors.name)) {
    const near = colors.ridges[2];
    const bright = parseInt(near.slice(3, 5), 16) > 40; // the last realm is a day sky: darken more
    const ink = blend(near, '#030409', bright ? 0.8 : 0.62);
    shadesOf.set(colors.name, {
      bright,
      ink,
      mid: blend(blend(colors.ridges[1], colors.ridges[0], 0.35), ink, bright ? 0.74 : 0.42),
      light: colors.light,
      enemy: colors.enemy,
      hot: blend(colors.enemy, '#ffffff', 0.72),
      qi: colors.qi,
    });
  }
  return shadesOf.get(colors.name);
}

// ---- Shapes ----

// A closed shape that is the same left and right. numbers: a start at x = 0, then bezier curves
// (6 numbers each) down the right side until x = 0 again.
function sym(numbers) {
  const n = numbers.trim().split(/[\s,]+/).map(Number);
  const path = new Path2D();
  path.moveTo(n[0], n[1]);
  for (let i = 2; i < n.length; i += 6) path.bezierCurveTo(...n.slice(i, i + 6));
  for (let i = n.length - 6; i >= 2; i -= 6) path.bezierCurveTo(-n[i + 2], n[i + 3], -n[i], n[i + 1], -n[i - 2], n[i - 1]);
  path.closePath();
  return path;
}
const P = (d) => new Path2D(d);

// Blades point up, their root is at 0,0.
const LEAF = P('M0 1 C5 -9 7 -24 0.6 -50 C-3.6 -30 -5 -12 0 1Z');
const FEATHER = P('M-1.6 1 C-4.6 -12 -4.4 -28 -1 -44 L1.4 -50 C4.4 -36 4.8 -14 1.6 1Z');
const SHARD = P('M0 -9 L4.4 -2 L2.2 8 L-3 5 L-4.6 -3Z');
const PUFF = P('M-10 0 A10 10 0 1 1 10 0 A10 10 0 1 1 -10 0Z');

// ---- Sprites ----

function pen(ctx, shade, [left, top, right, bottom]) {
  const scratch = layer(right - left, bottom - top, SCALE);
  scratch.ctx.translate(-left, -top);
  const soft = scratch.ctx;
  const stamp = (opacity) => {
    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.drawImage(scratch.canvas, left, top, right - left, bottom - top);
    ctx.restore();
    soft.clearRect(left, top, right - left, bottom - top);
  };
  return {
    shade,
    // A dark body lit from above: the light is the shape minus the same shape moved down,
    // so it is thick where the edge faces the moon and runs out along the sides.
    solid(path, { tone = 0.5, rim = 1, depth = 8, box = [top, bottom] } = {}) {
      const fill = ctx.createLinearGradient(0, box[0], 0, box[1]);
      fill.addColorStop(0, blend(shade.ink, shade.mid, tone));
      fill.addColorStop(0.7, shade.ink);
      ctx.fillStyle = fill;
      ctx.fill(path);
      for (const [shift, blur, opacity] of [[depth, depth * 0.55, 0.2], [2.6, 1.1, 0.32], [1.15, 0, 1]]) {
        soft.save();
        soft.fillStyle = shade.light;
        soft.fill(path);
        soft.globalCompositeOperation = 'destination-out';
        soft.filter = blur ? `blur(${blur * SCALE}px)` : 'none';
        soft.translate(0, shift);
        soft.fill(path);
        soft.restore();
        stamp(opacity * rim);
      }
    },
    // A thin glowing line, like a circuit cut into the body.
    line(path, { width = 0.8, color = shade.enemy, opacity = 0.8 } = {}) {
      soft.save();
      soft.strokeStyle = color;
      soft.lineCap = 'round';
      soft.filter = `blur(${1.6 * SCALE}px)`;
      soft.lineWidth = width * 3;
      soft.stroke(path);
      soft.restore();
      stamp(opacity * 0.7);
      ctx.strokeStyle = alpha(color, opacity);
      ctx.lineCap = 'round';
      ctx.lineWidth = width;
      ctx.stroke(path);
    },
    fill(path, color) {
      ctx.fillStyle = color;
      ctx.fill(path);
    },
    // An angry slit; `side` 1 is the right eye. The inner corner is low, the outer one high.
    eye(x, y, w, h, side = 1) {
      const slit = (k) => {
        const path = new Path2D();
        path.moveTo(-w * k, h * 0.55 * k);
        path.quadraticCurveTo(0, -h * 0.35 * k, w * k, -h * 0.75 * k);
        path.quadraticCurveTo(w * 0.35 * k, h * 1.2 * k, -w * k, h * 0.55 * k);
        return path;
      };
      for (const [k, blur, color, opacity] of [[1.35, 2.6, shade.enemy, 0.9], [1, 0, shade.enemy, 1], [0.62, 0.4, shade.hot, 1]]) {
        soft.save();
        soft.translate(x, y);
        soft.scale(side, 1);
        soft.fillStyle = color;
        soft.filter = blur ? `blur(${blur * SCALE}px)` : 'none';
        soft.fill(slit(k));
        soft.restore();
        stamp(opacity);
      }
    },
    eyes(x, y, w, h) {
      this.eye(x, y, w, h, 1);
      this.eye(-x, y, w, h, -1);
    },
  };
}

const SPRITES = {
  leafFace: [[-24, -44, 24, 34], (p) => {
    p.solid(sym('0 -40  2 -30 17 -26 16.5 -9  16 4 5 12 0 30'), { tone: 0.8, box: [-40, 14] });
    p.solid(P('M0 -13 C6 -13 13 -17 16 -24 C17 -14 12 -8 2 -5 L0 -1 L-2 -5 C-12 -8 -17 -14 -16 -24 C-13 -17 -6 -13 0 -13Z'), { tone: 0.5, rim: 0.7, depth: 4 });
    p.eyes(7.4, -3.5, 5, 3.4);
    p.line(P('M0 -33 L0 -20 M0 5 L0 23 M0 12 L4 7 M0 12 L-4 7 M0 17 L3 13 M0 17 L-3 13'), { color: p.shade.qi, width: 0.6, opacity: 0.7 });
  }],
  leafScythe: [[-4, -18, 58, 52], (p) => {
    p.solid(P('M2 -1 C16 -14 44 -16 51 4 C56 20 47 38 28 49 C38 34 41 20 35 9 C29 1 14 1 2 6Z'), { tone: 0.5 });
    p.line(P('M8 0 C22 -8 40 -7 45 7 C48 18 43 31 35 41'), { color: p.shade.qi, width: 0.6, opacity: 0.55 });
  }],

  ghostHead: [[-26, -52, 26, 38], (p) => {
    p.solid(sym('0 -48  8 -49 14 -42 15 -31  16 -16 22 0 17 25  14 16 12 8 10 2  11 12 8 22 5 33  4 24 2 14 0 8'), { tone: 0.6, box: [-48, 6] });
    p.line(P('M0 -47 C-4 -36 -6 -22 -5 -2 M0 -47 C6 -38 10 -24 12 2 M0 -47 C-9 -40 -12 -24 -13 4 M0 -47 C2 -38 2 -28 1.6 -12'), { color: p.shade.light, width: 0.45, opacity: 0.3 });
    p.eye(6.4, -20, 5, 3.6, 1);
    p.eye(-7.4, -20, 3, 1.3, -1);
  }],
  ghostArm: [[-6, -16, 62, 50], (p) => {
    // four long fingers and a thumb, the thin arm, then the torn sleeve
    p.solid(P('M37 0 C44 -2 49 2 53 9 C57 17 58 28 56 41 C54 30 52 20 48 13 C51 24 51 36 48 47 C47 34 45 23 42 14 C43 25 42 36 38 45 C38 33 38 22 36 13 C35 20 32 26 28 31 C30 22 31 13 32 5Z'), { tone: 0.8, depth: 5 });
    p.solid(P('M0 -9 C16 -12 34 -8 47 4 C40 5 34 8 24 10 L0 10Z'), { tone: 0.6 });
    p.solid(P('M0 -10 C10 -13 22 -11 31 -6 C32 4 30 14 25 28 C24 21 22 17 20 14 C19 20 16 25 12 30 C12 22 8 14 0 12Z'), { tone: 0.6 });
  }],
  ghostBody: [[-30, -14, 30, 44], (p) => {
    p.solid(sym('0 -10  12 -10 24 -4 26 10  27 22 20 28 18 40  12 34 6 36 0 42'), { tone: 0.35 });
    p.line(P('M-13 8 L-5 14 L-5 24 M13 8 L5 14 L5 24 M-5 18 L5 18'), { color: p.shade.qi, width: 0.6, opacity: 0.6 });
  }],

  crowBody: [[-22, -26, 22, 44], (p) => {
    p.solid(sym('0 -22  8 -21 15 -12 15 0  15 14 7 24 0 36'), { tone: 0.5, box: [-22, 20] });
    p.line(P('M0 -4 L6 4 L0 14 L-6 4Z M0 14 L0 26 M0 2 L0 7'), { width: 0.8, opacity: 0.95 });
  }],
  crowHead: [[-36, -22, 16, 22], (p) => {
    p.solid(P('M10 16 C15 4 14 -8 6 -14 C10 -15 12 -18 13 -20 C6 -20 2 -18 -2 -16 C-9 -15 -13 -11 -15 -6 C-22 -5 -29 -1 -33 7 C-26 4 -20 3 -14 3 C-18 5 -22 8 -25 13 C-18 10 -13 8 -9 8 C-9 13 -8 16 -6 20Z'), { tone: 0.7 });
    p.eye(-7, -6, 4.4, 2.8, -1);
  }],

  batBody: [[-26, -46, 26, 44], (p) => {
    p.solid(sym('0 -12  8 -10 14 -2 13 10  12 22 5 30 0 40'), { tone: 0.35 });
    p.solid(sym('0 -24  4 -26 6 -30 8 -34  12 -40 17 -43 22 -44  20 -34 19 -26 15 -18  15 -8 8 -4 3 2  2 1 1 1 0 0'), { tone: 0.8, box: [-40, 0] });
    p.fill(P('M8 -29 C12 -35 15 -38 19 -40 C17 -32 16 -27 13 -22Z M-8 -29 C-12 -35 -15 -38 -19 -40 C-17 -32 -16 -27 -13 -22Z'), alpha(p.shade.enemy, 0.28));
    p.eyes(6.4, -14.5, 4.6, 3.2);
    p.fill(P('M2.2 -5.5 L4.6 -6.2 L3.5 1.5Z M-2.2 -5.5 L-4.6 -6.2 L-3.5 1.5Z'), p.shade.light);
    p.line(P('M0 8 A5 5 0 1 1 -0.1 8 M0 18 L0 28 M-7 13 L-5 13 M7 13 L5 13'), { width: 0.7 });
  }],

  scorpionBody: [[-34, -8, 34, 40], (p) => {
    p.solid(sym('0 -5  12 -6 24 0 28 12  26 20 16 24 12 30  8 34 4 35 0 35'), { tone: 0.8 });
    p.solid(sym('0 8  10 7 18 10 22 16  16 22 8 26 0 34'), { tone: 0.6, rim: 0.6, depth: 5 });
    p.eyes(7, 17, 4.6, 3);
    p.fill(P('M3 25 L7 24 L5 33Z M-3 25 L-7 24 L-5 33Z'), p.shade.mid);
    p.line(P('M0 -1 L0 5 M9 0 L14 6 L20 7 M-9 0 L-14 6 L-20 7'), { width: 0.7, opacity: 0.7 });
  }],
  clawPalm: [[-12, -44, 22, 12], (p) => {
    p.solid(P('M-4 8 C-12 -2 -11 -16 -4 -22 C-2 -31 4 -38 14 -42 C9 -34 6 -27 6 -20 C9 -14 9 -2 4 8Z'), { tone: 0.8 });
    p.line(P('M-3 2 C-7 -5 -6 -13 -1 -18'), { width: 0.6, opacity: 0.6 });
  }],
  clawFinger: [[-4, -26, 20, 6], (p) => {
    p.solid(P('M-1 3 C6 3 15 -4 14 -22 C10 -14 5 -9 -2 -6Z'), { tone: 0.8 });
  }],

  meteor: [[-40, -40, 40, 40], (p) => {
    const rock = P('M-8 -35 L9 -37 L24 -27 L34 -10 L31 9 L36 17 L20 30 L4 36 L-11 32 L-28 24 L-36 5 L-31 -14 L-20 -24Z');
    p.solid(rock, { tone: 0.8, depth: 12 });
    p.solid(P('M-20 -24 L-8 -35 L9 -37 L4 -24 L-14 -19Z'), { tone: 1, rim: 0.75, depth: 5 });
    p.solid(P('M9 -37 L24 -27 L34 -10 L24 -8 L14 -20Z'), { tone: 0.7, rim: 0.7, depth: 5 });
    p.solid(P('M-36 5 L-31 -14 L-20 -24 L-24 -6 L-29 4Z'), { tone: 0.7, rim: 0.6, depth: 5 });
    p.solid(P('M31 9 L36 17 L20 30 L4 36 L12 24Z'), { tone: 0.4, rim: 0.16, depth: 5 });
    p.line(P('M-34 2 L-27 5 L-22 0 M-20 -22 L-15 -18 L-12 -13 M23 -26 L19 -17 L13 -13 M31 9 L25 7 L22 1 M3 35 L5 26 L0 18 M-26 23 L-19 18 L-14 12 M5 26 L13 21'), { width: 1 });
    p.fill(P('M-26 1 C-14 -17 14 -19 26 -3 C15 16 -13 18 -26 1Z'), '#030308');
    p.line(P('M-26 1 C-14 -17 14 -19 26 -3 C15 16 -13 18 -26 1Z'), { width: 1.2, opacity: 1 });
  }],

  wolfHead: [[-44, -52, 44, 48], (p) => {
    // ears, then the skull with cheek fur, then the brow and muzzle in front
    p.solid(P('M6 -24 C10 -36 18 -45 27 -50 C31 -38 31 -24 27 -12Z M-6 -24 C-10 -36 -18 -45 -27 -50 C-31 -38 -31 -24 -27 -12Z'), { tone: 0.5 });
    p.fill(P('M14 -26 C17 -34 21 -39 25 -42 C27 -34 26 -26 24 -18Z M-14 -26 C-17 -34 -21 -39 -25 -42 C-27 -34 -26 -26 -24 -18Z'), p.shade.mid);
    p.solid(sym('0 -23  8 -27 18 -25 23 -15  28 -9 34 -3 42 9  36 8 32 8 29 9  34 15 36 22 36 31  30 25 26 23 22 22  24 29 22 36 18 44  14 34 8 30 0 30'), { tone: 0.8, box: [-26, 20] });
    p.fill(P('M-8.5 20 L8.5 20 L6.5 36 C4 41 -4 41 -6.5 36Z'), '#04040a');
    p.solid(sym('0 35  3 37 5.5 36 8 31  8.5 39 5 45 0 48'), { tone: 0.6, rim: 0.7, depth: 3 });
    p.solid(sym('0 -21  3.4 -16 5 -8 5.6 1  8 6 11.6 12 10.6 20  9 25 4 25 0 22'), { tone: 1, depth: 6, rim: 0.85 });
    p.solid(P('M4 -9 C10 -15 18 -17 25 -17 C20 -13 14 -8 7 -2Z M-4 -9 C-10 -15 -18 -17 -25 -17 C-20 -13 -14 -8 -7 -2Z'), { tone: 0.9, rim: 0.8, depth: 3 });
    p.fill(P('M-6 10 C-3 8 3 8 6 10 C5.4 14 3 16 0 17.5 C-3 16 -5.4 14 -6 10Z'), '#04040a');
    p.line(P('M-5.6 9.8 C-3 8.2 3 8.2 5.6 9.8'), { color: p.shade.light, width: 0.6, opacity: 0.6 });
    p.fill(P('M6.6 23.5 L10 21.5 L8 34Z M-6.6 23.5 L-10 21.5 L-8 34Z M2.6 23.4 L5 24 L3.7 28.5Z M-2.6 23.4 L-5 24 L-3.7 28.5Z'), p.shade.light);
    p.eyes(14, -4, 6.4, 3.4);
    p.line(P('M0 -20 L0 -8 M0 -15 L2.6 -18 M0 -15 L-2.6 -18 M0 -11 L2.6 -14 M0 -11 L-2.6 -14'), { color: p.shade.qi, width: 0.7 });
  }],

  puppetHead: [[-38, -56, 38, 2], (p) => {
    p.solid(sym('0 -34  6 -34 10 -31 10 -24  10 -14 4 -7 0 0'), { tone: 1 });
    p.line(P('M0 -31 L0 -25 M-5 -13 L-3 -9 M5 -13 L3 -9'), { color: p.shade.qi, width: 0.6, opacity: 0.7 });
    p.fill(P('M-0.6 -11 L0.6 -11 L0.2 -6 L-0.2 -6Z'), p.shade.enemy);
    p.eyes(4.8, -20, 4, 2);
    p.solid(sym('0 -54  1.6 -50 2 -47 3 -44  10 -41 22 -36 36 -25  22 -30 10 -31 0 -31'), { tone: 0.7 });
    p.line(P('M-27 -30.5 C-14 -35 14 -35 27 -30.5'), { color: p.shade.qi, width: 0.7 });
  }],
  puppetBell: [[-32, -10, 32, 52], (p) => {
    p.fill(P('M-22 36 C-14 43 14 43 22 36 C16 31 -16 31 -22 36Z'), '#050403');
    p.line(P('M0 36 L0 42'), { width: 1 });
    p.fill(P('M0 41 L3 46 L0 51 L-3 46Z'), p.shade.enemy);
    p.solid(sym('0 -7  6 -7 10 -5 12 0  13 14 15 24 25 34  26 37 24 38 22 37.5  14 33.5 6 33 0 33'), { tone: 0.8 });
    p.solid(sym('0 -8  8 -8 15 -7 23 -9  18 0 10 6 0 9'), { tone: 0.9, depth: 4 });
    p.line(P('M-15.5 24 C-7 27 7 27 15.5 24 M-18.5 29 C-8 32 8 32 18.5 29'), { color: p.shade.qi, width: 0.7 });
    p.line(P('M0 11 L4 16.5 L0 22 L-4 16.5Z'), { width: 0.9, opacity: 1 });
    p.line(P('M-8 9 L-9.6 22 M8 9 L9.6 22'), { color: p.shade.qi, width: 0.5, opacity: 0.45 });
  }],
  puppetHand: [[-9, -4, 9, 24], (p) => {
    p.solid(P('M-3 -2 L3 -2 C7 2 8 9 6 20 C5 13 4 9 2.4 7 C2.6 12 2 17 0 23 C-1 17 -1.4 12 -1.6 7 C-4 9 -5 13 -6 18 C-8 9 -7 2 -3 -2Z'), { tone: 1, depth: 4 });
  }],
  smallBell: [[-9, -4, 9, 22], (p) => {
    p.solid(sym('0 -1  4 -1 5 3 5 7  5 11 7 13 8 15  5 17 2 17 0 17'), { tone: 1, depth: 4 });
    p.line(P('M-5 12 L5 12'), { color: p.shade.qi, width: 0.7 });
    p.fill(P('M-1.8 18 A1.8 1.8 0 1 1 1.8 18 A1.8 1.8 0 1 1 -1.8 18Z'), p.shade.enemy);
  }],

  puff: [[-12, -12, 12, 12], (p) => p.solid(PUFF, { tone: 1, depth: 6, rim: 0.85 })],
  swirl: [[-10, -10, 10, 10], (p) => p.line(P('M7 0 C7 5 2 7.6 -2 6.4 C-7 5 -7.4 -1 -4.4 -3.8 C-1.4 -6.4 3.4 -4.6 3.4 -1 C3.4 2 0 3 -1.4 1.2'), { color: p.shade.qi, width: 0.6, opacity: 0.6 })],
  stormHead: [[-46, -52, 46, 44], (p) => {
    // antlers, the jaw, the skull with spiked cheeks, then snout and brows in front
    p.solid(P('M7 -15 C11 -26 20 -31 21 -49 C27 -41 28 -34 26 -28 C32 -30 37 -35 41 -43 C42 -30 34 -19 14 -8Z M-7 -15 C-11 -26 -20 -31 -21 -49 C-27 -41 -28 -34 -26 -28 C-32 -30 -37 -35 -41 -43 C-42 -30 -34 -19 -14 -8Z'), { tone: 0.7 });
    p.solid(sym('0 -19  8 -22 16 -20 20 -12  26 -12 32 -10 38 -4  31 -3 27 -1 25 2  30 4 33 8 35 14  28 12 24 12 21 14  21 22 16 28 11 31  8 36 4 40 0 42'), { tone: 0.8, box: [-20, 24] });
    p.fill(P('M-13 12 L13 12 C13 22 9 29 5 33 C2 35 -2 35 -5 33 C-9 29 -13 22 -13 12Z'), '#030308');
    p.line(P('M-6 29 C-3 25 3 25 6 29'), { width: 1.4, opacity: 0.9 });
    p.solid(sym('0 -17  4 -12 4.6 -6 5.6 0  10 1 14.5 5 14 11  13 16 9 16.5 7 14  5 16.5 2 17 0 17'), { tone: 1, depth: 5, rim: 0.8 });
    p.solid(P('M4 -8 C9 -13 17 -16 25 -19 C22 -12 15 -6 7 -1.5Z M-4 -8 C-9 -13 -17 -16 -25 -19 C-22 -12 -15 -6 -7 -1.5Z'), { tone: 0.9, rim: 0.85, depth: 3 });
    p.line(P('M6.4 9 C8 7 10 7 11.4 8.6 M-6.4 9 C-8 7 -10 7 -11.4 8.6'), { width: 0.9 });
    p.fill(P('M8 15.5 L12.4 14 L9.4 27.5Z M-8 15.5 L-12.4 14 L-9.4 27.5Z M3 17 L5.6 16.4 L4.2 22Z M-3 17 L-5.6 16.4 L-4.2 22Z M4 33.5 L7 31 L6.4 25Z M-4 33.5 L-7 31 L-6.4 25Z'), p.shade.light);
    p.eyes(13.4, -3, 6, 3);
    p.line(P('M0 -16 L-2 -10 L1.6 -8 L-0.6 -2'), { width: 0.8 });
  }],
  stormPaw: [[-14, -8, 14, 26], (p) => {
    p.solid(P('M-6 -6 C-9 2 -11 8 -11 13 C-12 17 -11 20 -10 24 C-8 20 -7 19 -5 18 C-4 21 -2 23 0 25 C0 21 1 19 2 18 C5 19 7 21 10 23 C10 17 9 13 7 10 C7 4 7 -1 6 -6Z'), { tone: 0.7 });
  }],

  demonBody: [[-60, -34, 60, 52], (p) => {
    // folded legs, then the torso, the pointed sleeves in front
    p.solid(sym('0 22  14 20 34 22 45 31  50 35 54 37 58 36  55 43 48 47 38 46.5  26 48 12 43 0 45'), { tone: 0.5 });
    p.line(P('M-42 41 C-26 34 -12 34 0 41 C12 34 26 34 42 41'), { color: p.shade.qi, width: 0.6, opacity: 0.45 });
    p.solid(sym('0 -18  4 -18 5 -13 6 -10  12 -9 20 -8 25 -6  28 6 26 18 22 32  14 35 6 35 0 35'), { tone: 0.6 });
    p.solid(P('M13 -9 C22 -10 28 -12 35 -17 C33 -6 35 8 45 23 C37 30 22 34 4 31 L3 26 C10 26 15 21 17 13Z M-13 -9 C-22 -10 -28 -12 -35 -17 C-33 -6 -35 8 -45 23 C-37 30 -22 34 -4 31 L-3 26 C-10 26 -15 21 -17 13Z'), { tone: 0.75, rim: 0.75 });
    p.solid(sym('0 21  4 22 9 25 8 29  6 33 3 34 0 34'), { tone: 1, rim: 0.7, depth: 3 });
    p.line(P('M22 -7 C26 4 30 14 37 23 M-22 -7 C-26 4 -30 14 -37 23'), { color: p.shade.qi, width: 0.5, opacity: 0.4 });
    p.line(P('M-8 -8 L0 10 L8 -8 M0 10 L0 24'), { color: p.shade.qi, width: 0.6, opacity: 0.6 });
    p.line(P('M0 1 L-3 5 L2 9 L-2 14 L3 19 M-3 5 L-9 6 M2 9 L8 12 M-2 14 L-7 17'), { width: 1, opacity: 1 });
  }],
  demonHead: [[-18, -34, 18, 16], (p) => {
    p.solid(sym('0 -19  9 -19 11.5 -13 10.5 -4  9.5 4 5 9 0 14'), { tone: 0.4, rim: 0.7 });
    p.solid(P('M-4 -19 C-5 -25 -3 -29 0 -33 C3 -29 5 -25 4 -19Z'), { tone: 0.8 });
    p.solid(P('M0 -20 C10 -21 15 -12 13 10 C11 2 10 -5 6 -10 L1 -6 L-6 -11 C-10 -5 -11 2 -13 10 C-15 -12 -10 -21 0 -20Z'), { tone: 0.9 });
    p.eyes(5, -2.6, 4.6, 2.6);
  }],
  demonSword: [[-8, -64, 8, 6], (p) => {
    p.solid(P('M-1.6 2 L-1.9 -10 L-6 -12 L-5.4 -14.4 L-2.8 -14 L-2.6 -50 L0 -62 L2.6 -50 L2.8 -14 L5.4 -14.4 L6 -12 L1.9 -10 L1.6 2Z'), { tone: 0.3, rim: 0.6 });
    p.line(P('M0 -18 L0 -50'), { width: 0.45, opacity: 0.5 });
  }],
};

const sprites = new Map();
function spriteOf(name, colors) {
  const key = `${colors.name} ${name}`;
  if (!sprites.has(key)) {
    const [box, paint] = SPRITES[name];
    const [left, top, right, bottom] = box;
    const { canvas, ctx } = layer(right - left, bottom - top, SCALE);
    ctx.translate(-left, -top);
    paint(pen(ctx, shades(colors), box));
    // the same shape in pale light, laid over it when a blow lands (stronger below: the sword comes from there)
    const pale = layer(right - left, bottom - top, SCALE);
    pale.ctx.drawImage(canvas, 0, 0, right - left, bottom - top);
    pale.ctx.globalCompositeOperation = 'source-in';
    const light = pale.ctx.createLinearGradient(0, 0, 0, bottom - top);
    light.addColorStop(0, alpha(colors.light, 0.45));
    light.addColorStop(1, alpha(colors.light, 1));
    pale.ctx.fillStyle = light;
    pale.ctx.fillRect(0, 0, right - left, bottom - top);
    sprites.set(key, { canvas, pale: pale.canvas, box });
  }
  return sprites.get(key);
}

// ---- One frame ----

function stage(ctx, time, hurt, colors) {
  const shade = shades(colors);
  const flash = hurt * 0.4;
  const tones = flash ? { ink: blend(shade.ink, shade.light, flash), mid: blend(shade.mid, shade.light, flash) } : shade;
  return {
    ctx, shade, time,
    ink: tones.ink,
    mid: tones.mid,
    // Loose parts stay behind when the body is thrown up, then swing past it and settle.
    lag: hurt * Math.cos((1 - hurt) * PI * 1.5),
    sprite(name, x = 0, y = 0, { turn = 0, sx = 1, sy = 1 } = {}) {
      const { canvas, pale, box: [left, top, right, bottom] } = spriteOf(name, colors);
      ctx.save();
      ctx.translate(x, y);
      if (turn) ctx.rotate(turn);
      ctx.scale(sx, sy);
      ctx.drawImage(canvas, left, top, right - left, bottom - top);
      if (flash) {
        ctx.globalAlpha *= flash;
        ctx.drawImage(pale, left, top, right - left, bottom - top);
      }
      ctx.restore();
    },
    // A moving dark shape with a lit upper edge: the shape in light, then the same in ink a little lower.
    blade(path, x, y, turn, { sx = 1, sy = sx, fill = tones.ink, rim = shade.light, edge = 1 } = {}) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(turn);
      ctx.scale(sx, sy);
      if (edge) {
        ctx.fillStyle = rim;
        ctx.fill(path);
      }
      ctx.translate((Math.sin(turn) * edge) / sx, (Math.cos(turn) * edge) / sy);
      ctx.fillStyle = fill;
      ctx.fill(path);
      ctx.restore();
    },
    shape(path, options) { this.blade(path, 0, 0, 0, options); },
    glow(x, y, radius, opacity, color = shade.enemy) { if (opacity > 0.02) glow(ctx, x, y, radius, color, opacity); },
    // Draws the right side, then the same mirrored. side: 1 or -1
    both(draw) {
      draw(1);
      ctx.save();
      ctx.scale(-1, 1);
      draw(-1);
      ctx.restore();
    },
  };
}

// Points of a tail that starts at x,y in a direction; the wave gets stronger towards the end.
function strand(x, y, turn, length, time, { seconds = 3.4, phase = 0, swing = 0.5, bend = 0, count = 8 } = {}) {
  const points = [[x, y]];
  for (let i = 1; i < count; i += 1) {
    const u = i / (count - 1);
    const heading = turn + bend * u + wave(time, seconds, phase - u * 0.7) * swing * u;
    x += (Math.sin(heading) * length) / (count - 1);
    y -= (Math.cos(heading) * length) / (count - 1);
    points.push([x, y]);
  }
  return points;
}

const DRAW = [
  // 竹葉螳螂 before its picture is there: a fan of bamboo leaves that opens and closes, two leaf scythes
  (s) => {
    const { time: t, lag } = s;
    const open = 1 + wave(t, 4.2) * 0.07 - lag * 0.22;
    const leaf = (turn, length, i, fill = s.ink) => s.blade(LEAF, 0, 2, turn + wave(t, 3.6, i * 0.13) * 0.05, { sx: 1.15, sy: length / 50, fill });
    leaf(PI, 50, 9);
    s.both((side) => [[2.75, 48], [2.38, 45], [2.0, 40], [1.42, 50], [1.06, 52], [0.7, 54], [0.34, 55]].forEach(([turn, length], i) => leaf(turn * (i < 3 ? 1 : open), length, i + side * 0.2, i % 2 ? s.mid : s.ink)));
    leaf(0, 55, 3);
    for (let i = 0; i < 4; i += 1) {
      const a = (t / 9 + i / 4) * TAU;
      s.blade(LEAF, Math.cos(a) * 54, 14 + Math.sin(a) * 14 + lag * 12, a * 2 + i, { sx: 0.32, fill: s.mid });
    }
    s.both((side) => s.sprite('leafScythe', 5, 4 + lag * 5, { turn: wave(t, 3.1, side * 0.1) * 0.1 + lag * 0.35 }));
    s.sprite('leafFace', 0, 2);
    s.both(() => s.glow(7.4, -1.5, 13, 0.5 + 0.2 * wave(t, 3.3)));
  },

  // 潭影鬼魚 before its picture is there: hair and body flow as if under water
  (s) => {
    const { ctx, time: t, lag } = s;
    ctx.save();
    for (let i = 0; i < 3; i += 1) {
      const u = (t / 5 + i / 3) % 1;
      ctx.globalAlpha = Math.sin(u * PI) * 0.6;
      ctx.strokeStyle = s.shade.qi;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.ellipse(0, 45, 12 + u * 44, 2 + u * 6, 0, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
    [[-16, 3.5, 36], [16, 2.8, 36], [-8, 3.3, 44], [8, 3.0, 46], [0, 3.15, 50]].forEach(([x, turn, length], i) =>
      s.shape(ribbon(strand(x, 14, turn, length, t, { phase: i * 0.21, swing: 0.6 + lag * 0.4, seconds: 3.8 }), 14), { fill: i % 2 ? s.ink : s.mid }));
    s.both((side) => {
      for (let i = 0; i < 4; i += 1) s.shape(ribbon(strand(4 + i * 3, -36 + i * 5, 1.72 + i * 0.24 + lag * 0.4, 47 - i * 2, t, { phase: i * 0.17 + side * 0.11, swing: 0.6, bend: -0.5, seconds: 4.4 }), 8), { fill: i % 2 ? s.mid : s.ink, edge: 0.8 });
    });
    s.sprite('ghostBody', 0, 2);
    s.both((side) => s.sprite('ghostArm', 8, 4 + lag * 5, { turn: -0.32 + wave(t, 4.1, side * 0.14) * 0.12 + lag * 0.4, sx: 0.88 }));
    s.sprite('ghostHead', 0, 1 + lag * 2, { turn: wave(t, 5) * 0.05 });
    s.glow(6, -19, 17, 0.65 + 0.2 * wave(t, 3.7));
  },

  // 火鴉: three legs like the crow in the sun, wings of glowing feathers that beat
  (s) => {
    const { ctx, time: t, lag } = s;
    const seconds = 1.7;
    const lift = wave(t, seconds);
    const ember = ctx.createLinearGradient(0, -14, 0, -50);
    ember.addColorStop(0, s.ink);
    ember.addColorStop(0.55, blend(s.ink, s.shade.enemy, 0.3));
    ember.addColorStop(1, s.shade.enemy);
    s.glow(0, 4, 40, 0.35);
    for (let i = -2; i <= 2; i += 1) s.blade(FEATHER, i * 2, 20, PI - i * 0.2 + wave(t, 3, i * 0.08) * 0.05 - lag * i * 0.05, { sx: 1.05, sy: (33 - Math.abs(i) * 3) / 50, fill: ember, edge: 0 });
    ctx.translate(0, lift * 2.4);
    s.both(() => {
      const late = wave(t, seconds, -0.12) - lag * 1.6;
      const [ex, ey] = [19, -12 - lift * 5];
      const [wx, wy] = [30, -17 - late * 10];
      for (let i = 0; i < 4; i += 1) {
        const u = i / 4;
        s.blade(FEATHER, mix(7, wx, u), mix(-6, wy, u) + 3, 2.75 - u * 0.62 - late * 0.12, { sx: 1.6, sy: 0.54 + u * 0.14, fill: ember, edge: 0 });
      }
      for (let i = 6; i >= 0; i -= 1) {
        const lagged = wave(t, seconds, -0.16 - (6 - i) * 0.014) - lag * 1.6;
        s.blade(FEATHER, wx + 1 - i * 0.8, wy + i * 1.1, 0.72 + i * 0.235 - lagged * 0.34, { sx: 1.15, sy: (46 - i * 2.2) / 50, fill: ember, edge: i < 3 ? 1 : 0 });
      }
      s.shape(ribbon([[5, -8], [ex, ey], [wx, wy], [wx + 7, wy - 3]], 15, 7), { fill: s.ink });
    });
    [[-6, 0.42], [6, -0.42], [0, 0]].forEach(([x, turn], i) => s.blade(FOOT, x, 21 + lag * 5, turn + wave(t, 2.6, i * 0.2) * 0.07, { rim: s.shade.enemy, edge: 0.9 }));
    s.sprite('crowBody');
    s.sprite('crowHead', 1, -23 + lag * 3, { turn: wave(t, 3.9) * 0.07 });
    s.glow(-6, -29, 14, 0.7);
    s.glow(0, 5, 18, 0.5 + 0.25 * wave(t, 2.6));
  },

  // 紫霄蝠: skin wings between long fingers, clouds trailing from the tips
  (s) => {
    const { ctx, time: t, lag } = s;
    const seconds = 2.1;
    ctx.translate(0, wave(t, seconds) * 2.4);
    for (const x of [-4, 4, 0]) s.shape(ribbon(strand(x, 26, PI - x * 0.05, 26, t, { phase: x * 0.06, swing: 0.7 }), 6), { fill: s.mid });
    s.both(() => {
      const beat = wave(t, seconds, -0.05) - lag * 1.4;
      const tip = wave(t, seconds, -0.17) - lag * 1.6;
      const wrist = [31, -25 - beat * 11];
      const ends = [[60, -14 - tip * 24], [57, 14 - tip * 15], [40, 27 - tip * 8], [21, 27 - tip * 3]];
      const wing = new Path2D();
      wing.moveTo(4, -9);
      wing.quadraticCurveTo(17, -9 - beat * 2, wrist[0] - 1, wrist[1] + 2);
      wing.lineTo(wrist[0] + 1, wrist[1] - 8);
      wing.quadraticCurveTo(wrist[0] + 4, wrist[1] - 1, wrist[0] + 5, wrist[1]);
      wing.quadraticCurveTo(53, wrist[1] - 1, ...ends[0]);
      for (let i = 1; i < 5; i += 1) {
        const [ax, ay] = ends[i - 1];
        const [bx, by] = ends[i] ?? [5, 20];
        wing.quadraticCurveTo(mix((ax + bx) / 2, wrist[0], 0.36), mix((ay + by) / 2, wrist[1], 0.36), bx, by);
      }
      wing.closePath();
      s.shape(ribbon(strand(ends[0][0] - 3, ends[0][1] + 1, 2.4, 26, t, { swing: 0.8, bend: -1.2 }), 4), { fill: s.mid, edge: 0.7 });
      const skin = ctx.createRadialGradient(...wrist, 4, ...wrist, 52);
      skin.addColorStop(0, s.ink);
      skin.addColorStop(0.5, s.ink);
      skin.addColorStop(1, blend(s.mid, s.shade.enemy, 0.3));
      s.shape(wing, { fill: skin, edge: 1.3 });
      ctx.strokeStyle = alpha(s.shade.enemy, 0.55);
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ends.forEach(([x, y], i) => {
        ctx.moveTo(wrist[0], wrist[1] + 2);
        if (i) ctx.quadraticCurveTo(mix(wrist[0], x, 0.5) + 3, mix(wrist[1], y, 0.5) - 3, x, y);
        else ctx.quadraticCurveTo(52, wrist[1] + 2.5, x - 2, y + 2.5); // runs just below the front edge
      });
      ctx.stroke();
    });
    s.sprite('batBody', 0, 2 + lag * 2);
    s.both(() => s.glow(6.4, -12.5, 13, 0.55));
  },

  // 赤砂蠍: the tail curls over the body, claws open and close
  (s) => {
    const { ctx, time: t, lag } = s;
    const legs = s.shade.mid;
    s.both((side) => {
      for (let i = 0; i < 4; i += 1) {
        const step = wave(t, 2.8, i * 0.25 + side * 0.12) * 1.8 + lag * 3;
        const knee = [35 + i * 3.4, 0 + i * 9 + step];
        const foot = [50 - i * 4, 27 + i * 6 + step * 0.4];
        s.shape(ribbon([[16, 14 + i * 3], [26, 7 + i * 7 + step * 0.6], knee, [knee[0] + 5, (knee[1] + foot[1]) / 2], foot], 5, 0.6), { fill: i % 2 ? s.ink : legs });
      }
    });
    let [x, y, heading] = [5, 6, -0.62 - lag * 0.1];
    const joints = [];
    for (let i = 0; i < 8; i += 1) {
      joints.push([x, y, heading]);
      const step = 11.4 - i * 0.6;
      x += Math.sin(heading) * step;
      y -= Math.cos(heading) * step;
      heading += 0.17 + i * 0.052 + wave(t, 3.4, -i / 12) * 0.075 + lag * 0.09;
    }
    s.glow(x, y, 24, 0.7 + 0.2 * wave(t, 3.4));
    joints.forEach(([jx, jy, turn], i) => s.blade(SEGMENT, jx, jy, turn, { sx: 1.12 - i * 0.075, sy: 1.02 - i * 0.045, fill: i % 2 ? s.ink : s.mid }));
    s.blade(STINGER, x, y, heading, { sx: 1.05, fill: s.ink });
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(heading);
    ctx.fillStyle = s.shade.enemy;
    ctx.fill(VENOM);
    ctx.restore();
    s.both((side) => {
      const snap = Math.max(0, wave(t, 3.6, side * 0.2)) ** 3;
      const sway = wave(t, 4, side * 0.15) * 0.07 + lag * 0.4;
      s.shape(ribbon([[18, 16], [30, 20], [40, 14 + lag * 4], [42, 6 + lag * 4]], 9, 7), { fill: s.ink });
      ctx.save();
      ctx.translate(42, 4 + lag * 5);
      ctx.rotate(0.2 + sway);
      ctx.scale(-1, 1);
      s.sprite('clawFinger', 3, -12, { turn: 0.32 - snap * 0.4 });
      s.sprite('clawPalm');
      ctx.restore();
    });
    s.sprite('scorpionBody', 0, 2);
    s.both(() => s.glow(7, 19, 12, 0.6));
  },

  // 隕星妖: broken stone rings circle around it, the eye looks about
  (s) => {
    const { ctx, time: t, lag } = s;
    // the tail of the comet: dark smoke with burning edges
    for (let i = 0; i < 7; i += 1) {
      const across = i - 3;
      s.shape(ribbon(strand(across * 9, -12 + Math.abs(across) * 3, 0.1 + across * 0.13, 58 - Math.abs(across - 0.5) * 8, t, { phase: i * 0.29, swing: 0.5, bend: 0.5, seconds: 2.6 }), 17), { fill: i % 2 ? s.mid : s.ink, rim: s.shade.enemy });
    }
    const shards = Array.from({ length: 11 }, (_, i) => {
      const a = (t / 14 + i / 11 + (i % 3) * 0.02) * TAU;
      return { a, i, x: Math.cos(a) * (52 + (i % 3) * 3), y: Math.sin(a) * 21, front: Math.sin(a) > 0 };
    });
    const orbit = (front) => {
      ctx.save();
      ctx.rotate(-0.3);
      ctx.translate(0, 3 + lag * 7);
      ctx.strokeStyle = alpha(s.shade.qi, front ? 0.85 : 0.35);
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.ellipse(0, 0, 53, 21, 0, front ? 0 : PI, front ? PI : TAU);
      ctx.stroke();
      for (const p of shards) if (p.front === front) s.blade(SHARD, p.x, p.y, p.a * 1.5 + p.i, { sx: 0.45 + ((p.i * 7) % 5) * 0.11 + (front ? 0.12 : 0), fill: front ? s.ink : s.mid });
      ctx.restore();
    };
    orbit(false);
    s.sprite('meteor', 0, 0, { turn: wave(t, 9) * 0.05 });
    const look = [easeInOut(0.5 + wave(t, 6.4) * 0.9) * 10 - 5, wave(t, 8.2, 0.2) * 2 - 1 - s.lag * 3];
    s.glow(...look, 25, 0.75);
    ctx.fillStyle = s.shade.enemy;
    ctx.beginPath();
    ctx.arc(...look, 9.4, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = s.shade.hot;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.arc(...look, 6.8, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = '#050309';
    const slit = 1.9 + wave(t, 6.4, 0.3) * 0.6;
    ctx.beginPath();
    ctx.ellipse(...look, slit, 8.6, 0, 0, TAU);
    ctx.fill();
    orbit(true);
  },

  // 霜狼魂: a head, its mane blows away like northern lights
  (s) => {
    const { time: t, lag } = s;
    s.both((side) => {
      for (let i = 0; i < 8; i += 1) {
        const lit = i % 2 === 0;
        s.shape(ribbon(strand(8 + i, -6 + i * 3, 1.0 + i * 0.21 + lag * 0.35, 52 - Math.abs(i - 3) * 1.6, t, { phase: i * 0.12 + side * 0.06, swing: 0.5, bend: -0.5, seconds: 3.6 }), 25), { fill: lit ? s.ink : s.mid, rim: lit ? s.shade.light : s.shade.qi });
      }
    });
    s.sprite('wolfHead', 0, lag * 2, { turn: wave(t, 5.2) * 0.03 });
    s.both(() => s.glow(14, -4, 17, 0.6 + 0.2 * wave(t, 3.9)));
  },

  // 金鈴傀儡: hangs on threads of light, its bells swing
  (s) => {
    const { ctx, time: t, lag } = s;
    const sway = wave(t, 4.4);
    ctx.rotate(sway * 0.035);
    ctx.strokeStyle = alpha(s.shade.qi, 0.8);
    s.both((side) => {
      const pull = wave(t, 4.4, side * 0.17) * 3;
      const elbow = [31, -9 + pull + lag * 7];
      const hand = [44, 6 + pull * 1.7 + lag * 13];
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      for (const [x, y, from] of [[...elbow, 26], [...hand, 40], [5, -44, 7]]) {
        ctx.moveTo(from, -62);
        ctx.lineTo(x, y);
      }
      ctx.stroke();
      const swing = (phase) => wave(t, 1.9, phase + side * 0.2) * 0.28 + lag * 0.9;
      s.blade(LIMB, 14, -4, Math.atan2(elbow[0] - 14, -4 - elbow[1]), { sy: Math.hypot(elbow[0] - 14, elbow[1] + 4) / 20, sx: 1.15 });
      s.blade(LIMB, ...elbow, Math.atan2(hand[0] - elbow[0], elbow[1] - hand[1]), { sy: Math.hypot(hand[0] - elbow[0], hand[1] - elbow[1]) / 20, fill: s.mid });
      s.sprite('puppetHand', ...hand, { turn: swing(0.1) * 0.4 });
      s.sprite('smallBell', elbow[0], elbow[1] + 2, { turn: swing(0), sx: 0.95 });
      s.sprite('smallBell', 21, 37 + lag * 3, { turn: swing(0.3) * 0.8, sx: 0.7, sy: 0.75 });
    });
    s.sprite('puppetBell', 0, 1, { turn: wave(t, 4.4, -0.12) * 0.05 + lag * 0.06 });
    s.sprite('puppetHead', 0, -4 + lag * 3, { turn: wave(t, 4.4, -0.2) * 0.09 });
    s.both(() => s.glow(4.8, -24, 11, 0.6));
    s.glow(0, 17, 17, 0.45 + 0.2 * wave(t, 3.8));
  },

  // 雷雲獸: the cloud rolls around it without end, lightning inside
  (s) => {
    const { ctx, time: t, lag } = s;
    const roll = (count, rx, ry, size, seconds, y, lines) => {
      for (let i = 0; i < count; i += 1) {
        const a = (t / seconds + i / count) * TAU;
        const scale = (size + ((i * 5) % 4) * size * 0.13) * (1 + 0.14 * Math.sin(a * 2 + i));
        const place = [Math.cos(a) * rx, y + Math.sin(a) * ry + lag * 5];
        s.sprite('puff', ...place, { sx: scale, sy: scale * 0.92 });
        if (lines) s.sprite('swirl', ...place, { turn: t * (i % 2 ? 0.7 : -0.7) + i, sx: scale });
      }
    };
    roll(6, 38, 18, 1.5, 26, 4);
    s.glow(wave(t, 5.3) * 20, 4, 42, Math.max(0, wave(t, 2.7)) ** 4 * 0.9, s.shade.qi);
    s.both((side) => {
      const bolt = Math.max(0, wave(t, 3.3, side * 0.21)) ** 6;
      if (bolt < 0.02) return;
      ctx.strokeStyle = alpha(s.shade.hot, bolt);
      ctx.lineWidth = 1.2;
      ctx.stroke(BOLT);
      s.glow(38, 34, 22, bolt * 0.7);
    });
    s.both((side) => s.sprite('stormPaw', 27, 27 + wave(t, 3.7, side * 0.2) * 2 + lag * 5, { turn: -0.2 + lag * 0.2 }));
    roll(6, 31, 10, 1.15, -21, 17, true);
    s.both((side) => {
      s.shape(ribbon(strand(11, 8, 1.95 - lag * 0.4, 47, t, { phase: side * 0.12, swing: 0.75, bend: -1.1, seconds: 3.1, count: 9 }), 2.4), { fill: s.shade.qi, rim: s.shade.light, edge: 0.6 });
    });
    s.sprite('stormHead', 0, -2 + lag * 2, { turn: wave(t, 5.6) * 0.03 });
    s.both(() => s.glow(13.4, -5, 16, 0.65 + 0.2 * wave(t, 3.1)));
  },

  // 心魔: the cultivator's dark mirror image, hair burning upwards, a broken heart
  (s) => {
    const { ctx, time: t, lag } = s;
    s.both((side) => [1.42, 1.02, 0.6].forEach((turn, i) => s.sprite('demonSword', 6, 8 + lag * 6, { turn: turn + wave(t, 4.6, i * 0.1 + side * 0.03) * 0.035 + lag * 0.12, sy: 0.93 })));
    const hair = [-1.2, 1.15, -0.85, 0.8, -0.5, 0.48, -0.2, 0.16];
    hair.forEach((turn, i) => s.shape(ribbon(strand(turn * 6, -21 + Math.abs(turn) * 5, turn, 37 - Math.abs(turn) * 4, t, { phase: i * 0.19, swing: 0.5, bend: -turn * 0.8, seconds: 2.6 }), 13), { fill: i % 2 ? s.mid : s.ink, rim: s.shade.enemy }));
    s.shape(ribbon([[0, -26], [0, -14], [0, 0]], 24, 30), { edge: 0 }); // hair down the neck
    s.sprite('demonBody', 0, 3);
    s.sprite('demonHead', 0, -14.5 + lag * 2, { turn: wave(t, 6) * 0.04 });
    // eyes that burn: a small flame blows out of each corner
    s.both((side) => {
      ctx.fillStyle = alpha(s.shade.enemy, 0.8);
      ctx.fill(ribbon(strand(7, -18, 0.9 + lag * 0.3, 14, t, { seconds: 1.7, phase: side * 0.2, swing: 0.5, bend: -0.7, count: 6 }), 2.8));
      s.glow(5, -17, 14, 0.7);
    });
    s.glow(0, 13, 24, 0.55 + 0.25 * wave(t, 1.9) ** 3);
  },
];

const FOOT = P('M-1.5 0 L-1.1 11 C-4.5 12 -8 16 -8.6 23 C-6 19.5 -4 18 -1.7 17.4 C-1.7 21 -1 24 0.4 27 C1.2 24 1.7 21 1.7 17.4 C4 18 6 19.5 8.6 23 C8 16 4.5 12 1.1 11 L1.5 0Z');
const SEGMENT = P('M-5 1 C-8 -4 -8 -9 -4.5 -13 L4.5 -13 C8 -9 8 -4 5 1Z');
const STINGER = P('M-4 1 C-8 -3 -8 -9 -5 -12 C-1 -16 3 -22 11 -32 C10 -22 10 -5 4 1Z');
const VENOM = P('M2.6 -14 C5 -19 8 -25 11 -32 C10 -24 9 -17 6 -11Z');
const LIMB = P('M-2.4 1 C-3.6 -5 -2.8 -13 -1.5 -20 L1.5 -20 C2.8 -13 3.6 -5 2.4 1Z');
const BOLT = P('M34 20 L40 28 L35 31 L43 40 L39 42 L45 52 M40 28 L47 31');

const NAMES = ['竹葉螳螂', '潭影鬼魚', '火鴉', '紫霄蝠', '赤砂蠍', '隕星妖', '霜狼魂', '金鈴傀儡', '雷雲獸', '心魔'];

export const MONSTERS = NAMES.map((name, i) => withPicture('monster', i, {
  name,
  draw(ctx, { time, hurt = 0, colors }) {
    hurt = clamp(hurt);
    ctx.save();
    ctx.translate(0, wave(time, 4.6, i * 0.13) * 2.6 - hurt * 13);
    ctx.scale(1 + hurt * 0.13, 1 - hurt * 0.2);
    DRAW[i](stage(ctx, time, hurt, colors));
    ctx.restore();
  },
}));

// A killed monster is eaten away from below with burning edges; dark flakes burst off, catch the color
// of qi one after the other and stream down to the cultivator.
//   part: 0..1 (about 0.7 s)
//   index, time: which monster and its clock at the kill; without index only the flakes are drawn
const HOME = 212; // how far below the monster the cultivator's chest is
const HALF = 84;
let corpse; // one canvas for the body that is being eaten away, painted anew each time
function dissolve(ctx, { part, colors, seed, index, time }) {
  corpse ??= layer(HALF * 2, HALF * 2);
  const body = corpse.ctx;
  body.clearRect(0, 0, HALF * 2, HALF * 2);
  body.save();
  body.translate(HALF, HALF);
  MONSTERS[index].draw(body, { time, hurt: 1 - part, colors });
  const cut = (operation, color, extra) => {
    const random = seeded(seed + 0.5);
    body.globalCompositeOperation = operation;
    body.fillStyle = color;
    for (let i = 0; i < 40; i += 1) {
      const [x, y, turn, late] = [(i % 8 - 3.5) * 19 + (random() - 0.5) * 14, 52 - Math.floor(i / 8) * 26 + (random() - 0.5) * 20, random() * TAU, random()];
      const size = clamp((part - late * 0.09 - (52 - y) / 1100) / 0.2) ** 1.6 * 4 + extra;
      if (size <= extra) continue;
      body.save();
      body.translate(x, y);
      body.rotate(turn);
      body.scale(size, size);
      body.fill(SHARD);
      body.restore();
    }
  };
  cut('source-atop', colors.qi, 0.3);
  cut('destination-out', '#000', 0);
  body.restore();
  ctx.save();
  ctx.globalAlpha *= 1 - easeIn((part - 0.2) / 0.16);
  ctx.drawImage(corpse.canvas, -HALF, -HALF, HALF * 2, HALF * 2);
  ctx.restore();
}

export function drawRemains(ctx, { part, colors, seed = 1, index, time = 0 }) {
  const shade = shades(colors);
  const strength = shade.bright ? 0.35 : 0.8; // light on a bright sky would only make white clouds
  part = clamp(part);
  if (index !== undefined && part < 0.36) dissolve(ctx, { part, colors, seed, index, time });
  glow(ctx, 0, 0, 40 + part * 110, colors.light, (1 - clamp(part / 0.35)) * 0.55);
  const random = seeded(seed);
  for (let i = 0; i < 46; i += 1) {
    const [a, reach, big, late, side, spin] = Array.from({ length: 6 }, random);
    const angle = (a + i * 0.382) * TAU;
    const [x0, y0] = [Math.cos(angle) * Math.sqrt(reach) * 46, Math.sin(angle) * Math.sqrt(reach) * 38];
    const size = 0.3 + big ** 2.2 * 0.95;
    const start = late * 0.28 + clamp((40 - y0) / 80) * 0.14; // the lowest flakes go first
    const u = clamp((part - start) / 0.58);
    if (u <= 0 || u >= 1) continue;
    const burst = easeOut(u * 2) * (5 + reach * 20);
    const place = (v) => {
      const fall = v * v * (0.35 + 0.65 * v);
      return [
        (x0 + Math.cos(angle) * burst) * (1 - fall) + Math.sin(fall * PI) * (side - 0.5) * 46,
        mix(y0 + Math.sin(angle) * burst - Math.sin(Math.min(v * 2.4, 1) * PI) * 7, HOME, fall),
      ];
    };
    const [x, y] = place(u);
    const lit = clamp((u - 0.2) / 0.3); // from flake to light
    ctx.save();
    if (lit < 1) {
      ctx.save();
      ctx.globalAlpha *= (1 - lit ** 2) * clamp(u * 14);
      ctx.translate(x, y);
      ctx.rotate(angle + (spin - 0.5) * 11 * u);
      ctx.scale(size * 0.8 * Math.cos(u * 7 * spin), size * 1.35); // turns in the air like a thin plate
      ctx.fillStyle = blend(shade.ink, colors.qi, lit);
      ctx.fill(SHARD);
      ctx.restore();
    }
    if (lit > 0) {
      ctx.globalAlpha *= lit * (1 - clamp((u - 0.9) / 0.1));
      const [mx, my] = place(u - 0.06);
      const [bx, by] = place(u - 0.13);
      ctx.fillStyle = shade.bright ? colors.qiDeep : colors.qi;
      ctx.fill(ribbon([[x, y], [mx, my], [bx, by]], 1 + size * 1.3));
      glow(ctx, x, y, 6 + 8 * size, shade.bright ? colors.qiDeep : colors.qi, strength);
    }
    ctx.restore();
  }
  // the light arrives at the cultivator
  glow(ctx, 0, HOME, 46, colors.qi, Math.sin(clamp((part - 0.5) / 0.5) * PI) * 0.6);
}
