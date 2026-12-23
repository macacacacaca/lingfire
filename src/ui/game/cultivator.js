// The cultivator, seen from behind, and the flying swords.
// 0,0 is the middle of the seat, up is negative y. The body is built from the waist: torso, head and
// arms sit on it, and `rise` lifts everything while the crossed legs turn into a long falling robe.
import { TAU, alpha, at, blend, clamp, easeInOut, figure, glow, layer, mix, ribbon, seeded, wave } from './paint.js';
import { PLACES } from './places.js';
import { REALMS } from './rules.js';
import { drawArt, drawSwordArt, hasArt } from './art.js';

const LIFT = 88; // px from sitting to standing
const DEG = Math.PI / 180;
const DARK = '#04060a';

// ---------- small helpers ----------

const sprites = new Map();
// Paints a part once and copies it afterwards. box: [left, top, right, bottom]
function sprite(ctx, key, box, draw, scale = 2.5) {
  if (!sprites.has(key)) {
    const made = layer(box[2] - box[0], box[3] - box[1], scale);
    made.ctx.translate(-box[0], -box[1]);
    draw(made.ctx);
    sprites.set(key, made.canvas);
  }
  ctx.drawImage(sprites.get(key), box[0], box[1], box[2] - box[0], box[3] - box[1]);
}

// The right half of an outline: a start point, then bezier steps of three points. The left half is its mirror image.
const asIs = (x, y) => [x, y];
function outline(points, warp = asIs) {
  const right = [];
  for (let i = 0; i < points.length; i += 2) right.push([points[i], points[i + 1]]);
  const all = [...right, ...right.slice(0, -1).reverse().map(([x, y]) => [-x, y])].map(([x, y]) => warp(x, y));
  const path = new Path2D();
  path.moveTo(...all[0]);
  for (let i = 1; i < all.length; i += 3) path.bezierCurveTo(...all[i], ...all[i + 1], ...all[i + 2]);
  path.closePath();
  return path;
}

// A stroke like one of a brush: pointed at both ends, thickest in the middle.
function brush(path, [ax, ay, cx, cy, bx, by], width) {
  const length = Math.hypot(bx - ax, by - ay) || 1;
  const [nx, ny] = [(-(by - ay) / length) * width, ((bx - ax) / length) * width];
  path.moveTo(ax, ay);
  path.quadraticCurveTo(cx + nx, cy + ny, bx, by);
  path.quadraticCurveTo(cx - nx, cy - ny, ax, ay);
}

const between = (a, b, share) => a.map((v, i) => mix(v, b[i], share));
const mirrored = (ctx, draw) => [1, -1].forEach((side) => { ctx.save(); ctx.scale(side, 1); draw(side); ctx.restore(); });

const looks = new Map();
function look(realm) {
  if (!looks.has(realm)) {
    const p = PLACES[realm];
    const white = realm === 9; // the immortal robe is the only light one
    looks.set(realm, {
      ...p,
      lit: white ? p.robe[0] : blend(p.robe[1], p.robe[2], 0.42),
      cloth: white ? blend(p.robe[1], p.robe[2], 0.3) : blend(p.robe[2], DARK, 0.4),
      shade: white ? blend(p.robe[2], p.sky[0], 0.3) : blend(p.robe[2], DARK, 0.74),
      sash: blend(p.trim, p.robe[2], white ? 0.1 : 0.58),
      metal: blend(realm > 7 ? p.trim : p.qi, p.robe[2], 0.25),
      hair: blend(p.ridges[2], DARK, 0.55),
      hairLit: blend(p.robe[2], p.light, 0.25),
      skin: blend(blend(p.light, '#c98f6b', 0.45), p.robe[2], 0.5),
    });
  }
  return looks.get(realm);
}

function clothFill(ctx, c, top, bottom) {
  const fill = ctx.createLinearGradient(0, top, 0, bottom);
  fill.addColorStop(0, c.lit);
  fill.addColorStop(0.45, c.cloth);
  fill.addColorStop(1, c.shade);
  return fill;
}

// Like figure(), but with one line of light only: for cloth that is painted anew in every frame.
function quickFigure(ctx, path, { fill, rim, box, width, strength = 1 }) {
  const light = ctx.createLinearGradient(0, box[1], 0, box[3]);
  light.addColorStop(0, alpha(rim, strength));
  light.addColorStop(0.85, alpha(rim, 0));
  ctx.fillStyle = fill;
  ctx.fill(path);
  ctx.strokeStyle = light;
  ctx.lineWidth = width;
  ctx.stroke(path);
}

// ---------- body ----------

const LEGS = {
  sit: [0, -34, 5, -34, 9, -34, 13, -34, 16, -26, 23, -20, 31, -18, 44, -16, 57, -11, 60, -2, 62, 6, 52, 9, 42, 9, 28, 10, 12, 12, 0, 12],
  stand: [0, -34, 5, -34, 9, -34, 13, -34, 20, -22, 21, -6, 22, 14, 24, 46, 32, 82, 49, 111, 43, 117, 34, 115, 26, 116, 17, 117, 8, 114, 0, 114],
};
const PANEL = {
  sit: [0, -33, 4, -33, 8, -33, 12.5, -33, 16, -20, 25, -5, 41, 10, 31, 15, 22, 10, 14, 14, 9, 16.5, 4, 13, 0, 15],
  stand: [0, -33, 4, -33, 8, -33, 12.5, -33, 19, -14, 15, 44, 27, 124, 22, 129, 16, 126, 11, 127, 7, 128, 4, 126, 0, 127],
};
// Folds of the cloth: start, bend, end; sitting and standing.
const LEG_FOLDS = [
  [[19, -21, 40, -15, 57, -2], [13, -26, 20, 40, 48, 112], 2.6],
  [[18, -18, 36, -6, 50, 7], [11, -20, 18, 44, 36, 98], 2.8],
  [[24, -14, 34, 0, 37, 9], [8, -20, 14, 44, 26, 92], 2],
];
const PANEL_FOLDS = [
  [[10, -28, 14, -6, 31, 11], [9, -28, 13, 40, 24, 120], 2],
  [[7, -26, 9, -4, 19, 11], [6, -26, 8, 40, 13, 102], 1.7],
  [[2.5, -26, 4, -6, 6, 13], [2, -26, 3, 40, 3, 106], 1.4],
];

function drawFolds(ctx, folds, rise, warp, dark, light) {
  const [low, high] = [new Path2D(), new Path2D()];
  for (const side of [1, -1]) folds.forEach(([sit, stand, width]) => {
    const f = between(sit, stand, rise);
    const placed = (dx) => [0, 2, 4].flatMap((i) => warp((f[i] + dx) * side, f[i + 1]));
    brush(low, placed(0), width);
    brush(high, placed(1.7), width * 0.32);
  });
  ctx.fillStyle = dark;
  ctx.fill(low);
  ctx.fillStyle = light;
  ctx.fill(high);
}

function drawLegs(ctx, realm, rise, warp = asIs) {
  const c = look(realm);
  const paint = warp === asIs ? figure : quickFigure;
  const legs = outline(between(LEGS.sit, LEGS.stand, rise), warp);
  if (rise > 0.5) {
    const feet = new Path2D();
    for (const s of [1, -1]) {
      feet.moveTo(s * 2, 78);
      feet.bezierCurveTo(s * 1.5, 90, s * 2.5, 100, s * 4.5, 106);
      feet.bezierCurveTo(s * 8, 100, s * 9.5, 90, s * 9, 78);
    }
    ctx.save();
    ctx.globalAlpha *= clamp(rise * 4 - 2);
    figure(ctx, feet, { fill: c.shade, rim: c.light, box: [-9, 70, 9, 106], strength: 0.4, width: 0.6 });
    ctx.restore();
  }
  paint(ctx, legs, { fill: clothFill(ctx, c, mix(-24, -34, rise), mix(12, 100, rise)), rim: c.light, box: [-60, mix(-20, -34, rise), 60, mix(16, 110, rise)], width: 0.9 });
  ctx.save();
  ctx.clip(legs);
  drawFolds(ctx, LEG_FOLDS, rise, warp, alpha(c.shade, 0.85), alpha(c.light, 0.3));
  ctx.restore();

  const panel = outline(between(PANEL.sit, PANEL.stand, rise), warp);
  paint(ctx, panel, { fill: clothFill(ctx, c, -34, mix(26, 130, rise)), rim: c.light, box: [-40, -34, 40, mix(18, 120, rise)], width: 0.6, strength: 0.45 });
  ctx.save();
  ctx.clip(panel);
  drawFolds(ctx, PANEL_FOLDS, rise, warp, alpha(c.shade, 0.9), alpha(c.light, 0.22));
  if (realm > 0) { // woven border along the hem
    ctx.strokeStyle = alpha(c.trim, 0.55);
    ctx.lineWidth = 1.6;
    ctx.stroke(panel);
  }
  ctx.restore();
}

function drawTorso(ctx, realm) {
  const c = look(realm);
  const neck = new Path2D('M-4.6 -80 C-4.4 -74 -5 -71 -8 -69 L8 -69 C5 -71 4.4 -74 4.6 -80 Z');
  figure(ctx, neck, { fill: blend(c.skin, c.shade, 0.45), rim: c.light, box: [-8, -82, 8, -68], from: [1, 0], width: 0.4, strength: 0.4 });
  const torso = outline([0, -70, 2, -70, 4, -70.5, 6, -71.5, 10, -68, 17, -66.5, 22.5, -63.5, 27, -60, 27.5, -54, 26, -47, 23, -41, 17, -37, 14.5, -31, 14, -26, 16, -19, 19, -13, 12, -9, 5, -8, 0, -8]);
  figure(ctx, torso, { fill: clothFill(ctx, c, -72, -14), rim: c.light, box: [-28, -72, 28, -30], width: 0.8, strength: 0.9 });
  ctx.save();
  ctx.clip(torso);
  const folds = [[[21, -56, 17, -44, 7, -31], null, 2], [[23, -48, 19, -38, 11, -31], null, 1.8], [[4, -62, 6, -46, 3, -32], null, 1]];
  drawFolds(ctx, folds.map(([f, , w]) => [f, f, w]), 0, asIs, alpha(c.shade, 0.8), alpha(c.light, 0.16));
  if (realm === 0) { // a patch, sewn on by hand
    ctx.fillStyle = alpha(c.lit, 0.55);
    ctx.fill(new Path2D('M8 -52 L16 -54 L17.5 -45 L10 -43 Z'));
    ctx.strokeStyle = alpha(c.light, 0.4);
    ctx.lineWidth = 0.5;
    ctx.setLineDash([1.2, 1.2]);
    ctx.stroke(new Path2D('M8 -52 L16 -54 L17.5 -45 L10 -43 Z'));
  }
  ctx.restore();
  // Collar
  const collar = new Path2D('M-7 -72.5 C-4 -68 4 -68 7 -72.5 L9.5 -69.5 C5 -63.5 -5 -63.5 -9.5 -69.5 Z');
  figure(ctx, collar, { fill: realm ? blend(c.trim, c.cloth, 0.62) : c.cloth, rim: c.light, box: [-10, -74, 10, -62], width: 0.5, strength: 0.8 });
}

function drawBelt(ctx, realm) {
  const c = look(realm);
  const wide = realm ? 4 : 1.6;
  const belt = new Path2D(`M-14.6 ${-31 - wide} C-6 ${-29 - wide} 6 ${-29 - wide} 14.6 ${-31 - wide} L14.6 -29.4 C6 -27 -6 -27 -14.6 -29.4 Z`);
  figure(ctx, belt, { fill: realm ? c.sash : c.shade, rim: realm ? c.trim : c.light, box: [-15, -36, 15, -26], width: 0.5, strength: 0.8 });
}

function drawCape(ctx, realm) { // right half
  const c = look(realm);
  const cape = new Path2D('M0 -71 C3 -71 5 -71.5 7 -73 C13 -69 25 -69 31.5 -59 C34 -54 35.5 -47 35 -41 C29 -46 23 -46 17 -39 C13 -45 6 -51 0 -52 Z');
  figure(ctx, cape, { fill: clothFill(ctx, { ...c, lit: blend(c.lit, c.robe[1], 0.35) }, -72, -34), rim: c.light, box: [-32, -74, 36, -36], width: 0.9 });
  ctx.save();
  ctx.clip(cape);
  ctx.strokeStyle = alpha(c.trim, 0.85);
  ctx.lineWidth = 0.7;
  ctx.stroke(new Path2D('M34 -46 C28 -49.5 22 -49 16.8 -43 C12 -48.5 6 -54.5 0 -55.5'));
  const folds = new Path2D();
  brush(folds, [9, -69, 15, -58, 17, -42], 1.4);
  brush(folds, [15, -68, 26, -60, 33, -44], 1.4);
  ctx.fillStyle = alpha(c.shade, 0.7);
  ctx.fill(folds);
  ctx.restore();
}

function drawHead(ctx, realm) {
  const c = look(realm);
  mirrored(ctx, () => figure(ctx, new Path2D('M8 -89 C10.6 -91 11.6 -88 10.8 -85.5 C10.2 -83.5 9.4 -82 8 -82 Z'), { fill: c.skin, rim: c.light, box: [6, -91, 12, -81], width: 0.4 }));
  const knot = new Path2D('M-3 -98 C-8 -101 -7.6 -109 -2.4 -111.4 C1 -113 6 -111.6 7 -107 C7.8 -103 5.4 -99.4 3 -98 Z');
  figure(ctx, knot, { fill: c.hair, rim: c.light, box: [-8, -113, 8, -97], width: 0.7 });
  const skull = outline([0, -99.5, 5, -99.5, 9.6, -95.5, 9.7, -88.5, 9.8, -83, 8.6, -78, 6.6, -74, 5, -72, 2, -71, 0, -71]);
  figure(ctx, skull, { fill: c.hair, rim: c.light, box: [-10, -100, 10, -76], width: 0.75 });
  // Combed strands that run up into the knot
  const strands = new Path2D();
  for (const x of [-8.4, -6, -3.2, 0.2, 3.4, 6.2, 8.5]) brush(strands, [x, -84 - Math.abs(x) * 0.2, x * 0.95, -94, x * 0.3, -98.6], 0.32);
  brush(strands, [-5.4, -103, -2, -109.5, 4, -108.6], 0.4);
  brush(strands, [-5, -100.6, 0, -105.5, 6, -104], 0.35);
  ctx.fillStyle = alpha(c.hairLit, 0.6);
  ctx.fill(strands);
  // Band and pin
  ctx.fillStyle = realm ? blend(c.trim, c.cloth, 0.35) : blend(c.robe[1], c.cloth, 0.4);
  ctx.fill(new Path2D('M-4.4 -100.6 C-1.4 -99 1.4 -99 4.4 -100.6 L4 -97.8 C1.4 -96.4 -1.4 -96.4 -4 -97.8 Z'));
  if (realm < 7) {
    ctx.fillStyle = realm ? c.trim : c.robe[1];
    const pin = new Path2D();
    brush(pin, [-13, -101.6, 0, -104.6, 12.6, -108.4], 1.1);
    pin.moveTo(15, -109.2);
    pin.arc(13, -108.5, realm > 1 ? 1.9 : 1.3, 0, TAU);
    ctx.fill(pin);
  } else { // crown
    mirrored(ctx, () => figure(ctx, new Path2D('M0 -98 L5.6 -99.4 C8 -101 10 -105.4 12.6 -107.2 C10.4 -107.6 8.4 -106.6 6.8 -104.8 C6.6 -108.6 5.4 -111.6 3.8 -113.4 C3.4 -111.4 2.6 -110 1.8 -109.6 C1.8 -113.4 1 -117.4 0 -120.6 Z'),
      { fill: blend(c.metal, c.robe[2], 0.45), rim: blend(c.metal, '#ffffff', 0.6), box: [-14, -125, 14, -98], width: 0.6 }));
    ctx.fillStyle = '#ffffff';
    ctx.fill(new Path2D('M0 -109 L1.6 -105.6 L0 -102.2 L-1.6 -105.6 Z'));
  }
}

// ---------- arms ----------

function drawHand(ctx, c, point) {
  const hand = new Path2D('M-3.4 15 C-3 10 -3 8 -3.1 5 C-3.8 1 -3.8 -3.4 -2.8 -6 C-1.4 -8 2 -8 3 -5.6 C3.8 -2 2.6 8 3.4 15 Z');
  const curled = new Path2D('M0.4 -5 C2.6 -6.6 4.6 -5 4.2 -2.6 C3.8 -0.6 1.6 0 0.6 -1 Z');
  const reach = mix(-9.5, -17.5, point);
  const fingers = new Path2D(`M-3.1 -5 L-2.4 ${reach + 0.8} C-2.2 ${reach - 0.8} -0.9 ${reach - 0.8} -0.6 ${reach + 0.6} C-0.4 ${reach - 1.4} 1.2 ${reach - 1.2} 1.2 ${reach + 1} L1.6 -5 Z`);
  const strength = mix(0.4, 0.9, point);
  for (const part of [fingers, hand, curled]) figure(ctx, part, { fill: c.skin, rim: c.light, box: [-4, reach, 5, 5], width: 0.4, strength });
}

// All angles count from straight down, outwards. The arm is drawn as a right arm.
//   hang: how far the lowest corner of the sleeve is from the wrist     point: 0 resting hand, 1 two fingers stretched
function drawArm(ctx, realm, { upper, fore, hang, point }) {
  const c = look(realm);
  const step = ([x, y], angle, length) => [x + Math.sin(angle * DEG) * length, y + Math.cos(angle * DEG) * length];
  const beside = ([x, y], angle, distance) => step([x, y], angle + 90, distance);
  const shoulder = [22.5, -57];
  const elbow = step(shoulder, upper, 26 + point * 2);
  const wrist = step(elbow, fore, 24 + point * 2);
  const cuff = step(elbow, fore, 20);
  const slim = realm ? 1 : 0.85;

  const reach = Math.round(point * 8);
  at(ctx, wrist[0], wrist[1], () => sprite(ctx, `hand${realm}${reach}`, [-6, -20, 7, 16], (h) => drawHand(h, c, reach / 8), 4), { turn: Math.PI - fore * DEG });

  const tip = [wrist[0] + hang[0], wrist[1] + hang[1]];
  const top = [20, -64.5];
  const [bend, over] = [beside(elbow, (upper + fore) / 2, 6.5 * slim), beside(cuff, fore, 4.6)];
  const bulge = beside(shoulder, upper, mix(8.5, 5, point));
  const inner = beside(cuff, fore, -4);
  const belly = [mix(tip[0], elbow[0], 0.62), Math.max(mix(tip[1], elbow[1], 0.3), elbow[1] + 6)];
  const sleeve = new Path2D();
  sleeve.moveTo(...top);
  sleeve.bezierCurveTo(...between(top, bulge, 0.75), ...between(bulge, bend, 0.35), ...bend);
  sleeve.bezierCurveTo(...between(bend, over, 0.35), ...between(bend, over, 0.7), ...over);
  // The opening goes around the wrist first and hangs down from there
  const mouth = [...between(over, beside(cuff, fore, -7), 0.25 + point * 0.75), mix(over[0], tip[0], 0.55) + 4, mix(over[1], tip[1], 0.55 - point * 0.2)];
  sleeve.bezierCurveTo(...mouth, ...tip);
  sleeve.bezierCurveTo(...between(tip, belly, 0.6), ...belly, 19, -36);
  sleeve.quadraticCurveTo(15, -50, ...top);
  sleeve.closePath();
  const xs = [top, bend, over, tip].map(([x]) => x);
  const ys = [top, bend, over, tip].map(([, y]) => y);
  const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  ctx.fillStyle = clothFill(ctx, c, box[1], box[3] + 6);
  ctx.fill(sleeve);
  ctx.save();
  ctx.clip(sleeve);
  const folds = new Path2D();
  brush(folds, [...between(shoulder, elbow, 0.55), ...between(elbow, belly, 0.35), ...between(belly, tip, 0.8)], 2.2);
  brush(folds, [...between(bend, elbow, 0.5), ...between(elbow, tip, 0.45), ...between(over, tip, 0.8)], 1.8);
  brush(folds, [...inner, ...between(inner, belly, 0.4), ...belly], 1.4);
  ctx.fillStyle = alpha(c.shade, 0.75);
  ctx.fill(folds);
  const edge = new Path2D(); // only the side that faces away from the body is lit
  edge.moveTo(...between(top, bulge, -0.6));
  edge.bezierCurveTo(...between(top, bulge, 0.75), ...between(bulge, bend, 0.35), ...bend);
  edge.bezierCurveTo(...between(bend, over, 0.35), ...between(bend, over, 0.7), ...over);
  for (const [width, opacity] of [[15, 0.1 - point * 0.06], [7, 0.2 - point * 0.1], [1.7, 0.95]]) {
    ctx.strokeStyle = alpha(c.light, opacity);
    ctx.lineWidth = width;
    ctx.stroke(edge);
  }
  const border = new Path2D();
  border.moveTo(...over);
  border.bezierCurveTo(...mouth, ...tip);
  ctx.strokeStyle = realm ? alpha(c.trim, 0.6) : alpha(c.shade, 0.8);
  ctx.lineWidth = realm ? 3 : 1.5;
  ctx.stroke(border);
  ctx.restore();
  return step(wrist, fore, 17);
}

// ---------- hair, ribbons, bands ----------

// A line that hangs from a point and moves in the wind like a wave from root to tip.
//   end: where the tip would be without wind      sway: how far the tip moves
function strand([x, y], end, time, { sway = 5, phase = 0, seconds = 5, count = 9, sag = 0 }) {
  const length = Math.hypot(...end) || 1;
  const [nx, ny] = [-end[1] / length, end[0] / length];
  return Array.from({ length: count }, (_, i) => {
    const s = i / (count - 1);
    const push = (wave(time, seconds, phase - s * 0.75) + 0.35 * wave(time, seconds / 2, phase * 1.7 - s * 1.1)) * sway * s ** 1.2;
    return [x + end[0] * s + nx * push, y + end[1] * s + ny * push + Math.sin(s * Math.PI) * sag];
  });
}

// Locks of hair: place at the head, length, phase, drift with the wind, thickness
const LOCKS = [[-6, 40, 0.1, -1, 6.5], [6, 47, 0.32, 13, 6.5], [-4, 52, 0.18, 2, 7.5], [3.4, 60, 0.42, 9, 8], [0, 66, 0.26, 5, 8.5], [5, 38, 0.6, 19, 2.6], [-5, 58, 0.05, -4, 2.4]];
function drawHair(ctx, realm, time, { energy, hurt, rise }) {
  const c = look(realm);
  const locks = LOCKS.map(([x, length, phase, drift, thick]) => {
    const end = [drift * (1 + energy * 0.7) + x * energy * 0.9 + hurt * 16 + rise * 6, length - energy * 9 * (1 - rise) - hurt * 16 + rise * 18];
    return [strand([x * 0.8, -88], end, time, { sway: 4 + energy * 2.5 + hurt * 5 + rise * 3, phase, count: 9 }), thick];
  });
  ctx.fillStyle = c.hair;
  for (const [points, thick] of locks) ctx.fill(ribbon(points, thick * 1.15, 0.3));
  ctx.fillStyle = alpha(c.hairLit, 0.4); // thin lit strands on the dark mass
  locks.slice(0, 5).forEach(([points, thick], i) => ctx.fill(ribbon(points.slice(2).map(([x, y], n) => [x + (i % 2 ? 0.26 : -0.26) * thick * (1 - n / 7), y]), 0.8, 0.1)));
}

function drawHeadRibbons(ctx, realm, time, { energy, hurt, rise }) {
  const c = look(realm);
  const color = realm ? c.trim : c.robe[1];
  [[0, 66, 14, 0.0], [1, 54, 34, 0.4]].forEach(([i, x, y, phase]) => {
    const end = [mix(x, 24 + i * 12, rise) + hurt * 10, mix(y, 118 - i * 16, rise) - energy * 14 * (1 - rise)];
    const points = strand([2, -99], end, time, { sway: 8 + energy * 3 + hurt * 5, phase, seconds: 6, count: 12, sag: mix(-5, 0, rise) });
    const band = ribbon(points, 3.4, 1.4);
    ctx.fillStyle = blend(color, c.robe[2], i ? 0.62 : 0.38);
    ctx.fill(band);
    ctx.fillStyle = alpha(blend(color, '#ffffff', 0.35), 0.8);
    ctx.fill(ribbon(points.map(([px, py]) => [px, py - 1.1]), 0.8, 0.4));
  });
}

function drawSashEnds(ctx, realm, time, { energy, hurt, rise }) {
  const c = look(realm);
  [[-1, 31, 0.1], [1, 39, 0.4]].forEach(([side, length, phase]) => {
    const end = [mix(side * 3 + 5, side * 13 + 8, rise) + hurt * 9, mix(length, 134 + side * 12, rise) - hurt * 6];
    const points = strand([side * 1.2, -30], end, time, { sway: 2 + energy * 1.5 + hurt * 5 + rise * 11, phase, count: 10, seconds: 5 });
    ctx.fillStyle = c.sash;
    ctx.fill(ribbon(points, 2.6, 3.4));
    ctx.fillStyle = alpha(c.trim, 0.8);
    ctx.fill(ribbon(points.map(([x, y]) => [x + 1.2, y]), 0.6, 0.6));
  });
  ctx.fillStyle = blend(c.trim, c.robe[2], 0.3);
  ctx.fill(new Path2D('M0 -35.4 L3.4 -31 L0 -26.6 L-3.4 -31 Z'));
}

// Loose layers of the robe that stream down while the figure stands in the air
function drawStreams(ctx, realm, time, rise) {
  const c = look(realm);
  [[-15, -46, 122, 0.1, 13], [15, 62, 116, 0.35, 14], [-9, -20, 146, 0.6, 10], [10, 38, 142, 0.8, 11]].forEach(([x, dx, dy, phase, wide]) => {
    const points = strand([x * 0.8, -26], [dx * rise, dy * rise], time, { sway: 11 * rise, phase, seconds: 6, count: 12, sag: 10 });
    const fill = ctx.createLinearGradient(0, -26, 0, -26 + dy);
    fill.addColorStop(0, alpha(c.cloth, rise));
    fill.addColorStop(0.5, alpha(c.lit, 0.7 * rise));
    fill.addColorStop(1, alpha(c.qi, 0.12 * rise));
    ctx.fillStyle = fill;
    ctx.fill(ribbon(points, wide, 2));
    ctx.fillStyle = alpha(realm ? c.trim : c.light, 0.6 * rise);
    ctx.fill(ribbon(points.map(([px, py], i) => [px + Math.sign(x) * wide * 0.45 * (1 - i / 12), py]), 0.5, 0.8));
  });
}

// 披帛: one floating band. It arches behind the head, runs through both elbows and flows out at the sides.
const BAND = [[-104, -40], [-90, -22], [-70, -16], [-50, -26], [-44, -48], [-56, -76], [-54, -108], [-30, -134], [4, -142], [38, -130], [58, -102], [56, -72], [44, -46], [52, -24], [74, -20], [96, -34], [116, -30]];
function drawCloudBand(ctx, realm, time, rise) {
  const c = look(realm);
  const last = BAND.length - 1;
  const points = BAND.map(([x, y], i) => {
    const end = Math.max(0, Math.abs(i / last - 0.5) - 0.26) / 0.24; // 0 at the elbows, 1 at both ends
    const flow = wave(time, 6, -Math.abs(i / last - 0.5) * 1.6 + (i > last / 2 ? 0.2 : 0));
    return [x * mix(1, 0.86, rise * end) + flow * 2, y + flow * (2.5 + end * 7) + rise * end * 74];
  });
  const fill = ctx.createLinearGradient(-110, 0, 116, 0);
  for (const [place, color, opacity] of [[0, c.trim, 0], [0.12, c.trim, 0.6], [0.35, c.qi, 0.32], [0.55, c.trim, 0.62], [0.75, c.qi, 0.34], [0.9, c.trim, 0.6], [1, c.trim, 0]]) fill.addColorStop(place, alpha(color, opacity));
  // The band turns in the wind: where it shows its edge it is thin
  const wide = points.map((_, i) => 1.2 + 3 * Math.abs(Math.sin(i * 0.62 + 0.6 + 0.35 * wave(time, 7))));
  const edge = (side) => points.map(([x, y], i) => {
    const [a, b] = [points[Math.max(i - 1, 0)], points[Math.min(i + 1, last)]];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [x - ((b[1] - a[1]) / length) * wide[i] * side, y + ((b[0] - a[0]) / length) * wide[i] * side];
  });
  const smooth = (path, list) => {
    for (let i = 1; i < list.length - 1; i += 1) path.quadraticCurveTo(...list[i], ...between(list[i], list[i + 1], 0.5));
    path.lineTo(...list.at(-1));
  };
  const [upper, lower] = [edge(-1), edge(1).reverse()];
  const [band, line] = [new Path2D(), new Path2D()];
  band.moveTo(...upper[0]);
  smooth(band, upper);
  band.lineTo(...lower[0]);
  smooth(band, lower);
  ctx.fillStyle = fill;
  ctx.fill(band);
  line.moveTo(...upper[0]);
  smooth(line, upper);
  ctx.strokeStyle = fill;
  ctx.lineWidth = 1;
  ctx.stroke(line);
}

// ---------- signs of power behind the back ----------

function ring(ctx, radius, width, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, TAU);
  ctx.stroke();
}
function ticks(ctx, count, from, to, every = 0, long = to) {
  ctx.beginPath();
  for (let i = 0; i < count; i += 1) {
    const [x, y] = [Math.cos((i / count) * TAU), Math.sin((i / count) * TAU)];
    const end = every && i % every === 0 ? long : to;
    ctx.moveTo(x * from, y * from);
    ctx.lineTo(x * end, y * end);
  }
  ctx.stroke();
}

function starChart(ctx, realm) {
  const c = look(realm);
  ring(ctx, 62, 0.9, alpha(c.trim, 0.9));
  ring(ctx, 58, 0.4, alpha(c.trim, 0.55));
  ring(ctx, 45, 0.5, alpha(c.qi, 0.7));
  ctx.strokeStyle = alpha(c.trim, 0.7);
  ctx.lineWidth = 0.6;
  ticks(ctx, 84, 58, 60, 7, 65.5);
  const random = seeded(11);
  const stars = Array.from({ length: 21 }, (_, i) => {
    const angle = ((i + random() * 0.6) / 21) * TAU;
    const radius = 47 + random() * 9;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius, random()];
  });
  ctx.strokeStyle = alpha(c.light, 0.5);
  ctx.lineWidth = 0.45;
  ctx.beginPath();
  stars.forEach(([x, y], i) => (i % 5 ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
  for (const [x, y, size] of stars) {
    ctx.fillStyle = c.light;
    ctx.beginPath();
    ctx.arc(x, y, 0.6 + size * 0.9, 0, TAU);
    ctx.fill();
  }
}

function halo(ctx, realm) {
  const c = look(realm);
  ring(ctx, 47, 6, alpha(c.trim, 0.12));
  ring(ctx, 47, 1.8, blend(c.qi, '#ffffff', 0.35));
  ring(ctx, 43.5, 0.5, alpha(c.trim, 0.8));
  ctx.fillStyle = c.qi;
  const rays = new Path2D();
  for (let i = 0; i < 24; i += 1) {
    const [x, y] = [Math.cos((i / 24) * TAU), Math.sin((i / 24) * TAU)];
    const long = i % 3 ? 55 : 64;
    brush(rays, [x * 49.5, y * 49.5, x * 52, y * 52, x * long, y * long], i % 3 ? 0.7 : 1.5);
  }
  ctx.fill(rays);
}

function orbit(ctx, realm) {
  const c = look(realm);
  ring(ctx, 72, 1.3, c.trim);
  ring(ctx, 68.5, 0.5, alpha(c.qi, 0.8));
  ctx.strokeStyle = alpha(c.trim, 0.8);
  ctx.lineWidth = 0.7;
  ticks(ctx, 60, 68.5, 70.5, 5, 75);
}

// Forked lightning that jumps between fixed places; it fades in and out several times a second at most.
function lightning(ctx, color, time, places) {
  places.forEach(([ax, ay, bx, by], i) => {
    const beat = time / (1.7 + i * 0.37) + i * 0.31;
    const phase = beat % 1;
    if (phase > 0.24) return;
    const random = seeded(Math.floor(beat) * 7 + i);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    for (let n = 1; n < 7; n += 1) ctx.lineTo(mix(ax, bx, n / 7) + (random() - 0.5) * 11, mix(ay, by, n / 7) + (random() - 0.5) * 11);
    ctx.lineTo(bx, by);
    for (const [width, opacity] of [[3, 0.25], [0.9, 1]]) {
      ctx.strokeStyle = alpha(color, opacity * (1 - phase / 0.24));
      ctx.lineWidth = width;
      ctx.stroke();
    }
  });
}

// One row of feathers of the right wing; the wing's root is at 0,0.
const FEATHERS = [
  { count: 9, from: -72, to: 34, long: 104, short: 58, width: 7 },
  { count: 8, from: -64, to: 26, long: 74, short: 44, width: 6 },
  { count: 6, from: -52, to: 10, long: 46, short: 28, width: 5 },
];
function feathers(ctx, realm, row) {
  const c = look(realm);
  const { count, from, to, long, short, width } = FEATHERS[row];
  for (let i = count - 1; i >= 0; i -= 1) {
    const s = i / (count - 1);
    const angle = mix(from, to, s) * DEG;
    const length = mix(long, short, s ** 1.3);
    ctx.save();
    ctx.translate(6 + 16 * Math.sin(s * 2), -6 + s * 12);
    ctx.rotate(angle);
    const fill = ctx.createLinearGradient(0, 0, length, 0);
    fill.addColorStop(0, alpha(c.qi, 0));
    fill.addColorStop(0.35, alpha(c.qi, 0.3));
    fill.addColorStop(0.8, alpha(c.light, 0.75));
    fill.addColorStop(1, alpha('#ffffff', 0.95));
    const feather = new Path2D(`M0 0 C${length * 0.35} ${-width} ${length * 0.8} ${-width} ${length} ${-width * 0.2 + 6} C${length * 0.8} ${width * 0.9} ${length * 0.4} ${width * 0.7} 0 0 Z`);
    ctx.fillStyle = fill;
    ctx.fill(feather);
    ctx.strokeStyle = fill;
    ctx.lineWidth = 0.6;
    ctx.stroke(feather);
    ctx.restore();
  }
}
function drawWings(ctx, realm, time, rise, energy) {
  mirrored(ctx, () => FEATHERS.forEach((_, row) => at(ctx, 7, -56, () =>
    sprite(ctx, `wing${realm}${row}`, [[-4, -116, 128, 52], [-4, -84, 100, 44], [-4, -54, 72, 26]][row], (c) => feathers(c, realm, row), 2),
    { turn: wave(time, 5, -row * 0.09) * 0.035 - rise * 0.16 + 0.05, scale: mix(0.84, 1.08, rise), opacity: 0.62 + energy * 0.25 + rise * 0.13 })));
}

// 元嬰: a small meditating child of light.
function drawChild(ctx, realm) {
  const c = look(realm);
  const fill = ctx.createLinearGradient(0, -15, 0, 10);
  fill.addColorStop(0, '#ffffff');
  fill.addColorStop(0.55, c.light);
  fill.addColorStop(1, c.qi);
  ctx.fillStyle = fill;
  const child = new Path2D('M0 -3.6 L1.6 -3.8 C4.6 -3 5.6 -0.6 6.4 2.6 L8.4 5 C11.8 5.4 13.4 7 12.4 8.6 C10 10.4 5 9.4 0 9.6 C-5 9.4 -10 10.4 -12.4 8.6 C-13.4 7 -11.8 5.4 -8.4 5 L-6.4 2.6 C-5.6 -0.6 -4.6 -3 -1.6 -3.8 Z');
  child.moveTo(3.9, -8);
  child.ellipse(0, -8, 3.9, 4.3, 0, 0, TAU);
  child.moveTo(1.5, -13.4);
  child.ellipse(0, -13.4, 1.5, 1.7, 0, 0, TAU);
  ctx.fill(child);
  ctx.strokeStyle = alpha(c.qiDeep, 0.75);
  ctx.lineWidth = 0.5;
  ctx.stroke(new Path2D('M-3.8 0 C-4.4 3 -3 5.6 -8 6.6 M3.8 0 C4.4 3 3 5.6 8 6.6 M-3 4.4 C-1 5.2 1 5.2 3 4.4 M0 5 L0 9.4'));
}

// Thin rising flames of energy; every one is born, climbs and fades within its own time.
function drawAura(ctx, realm, time, energy, rise) {
  const c = look(realm);
  const random = seeded(3);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 12; i += 1) {
    const [place, seconds, start] = [(i + random() * 0.7) / 12, 2.6 + random() * 1.6, random()];
    const life = (time / seconds + start) % 1;
    const x = mix(-56, 56, place) * mix(1, 0.55, rise);
    const y = mix(4, 10, rise) - (1 - Math.abs(place - 0.5) * 2) * 34 - life * 62;
    ctx.fillStyle = alpha(c.qi, Math.sin(life * Math.PI) * energy * 0.6);
    ctx.fill(ribbon(strand([x, y], [-x * 0.12, -20 - energy * 16], time, { sway: 4, phase: place * 3, seconds: 3, count: 6 }), 2, 0.1));
  }
  ctx.restore();
}

// Lines of light on the robe
function drawPatterns(ctx, realm, time, power) {
  const c = look(realm);
  ctx.save();
  ctx.globalAlpha *= 0.45 + 0.2 * wave(time, 4) * (1 - power) + power * 0.5;
  sprite(ctx, `pattern${realm}`, [-62, -70, 62, 20], (s) => mirrored(s, () => {
    s.strokeStyle = c.trim;
    s.lineCap = 'round';
    s.lineWidth = 0.7;
    s.stroke(realm >= 8
      ? new Path2D('M20 -16 L28 -12 L26 -9 L38 -5 L36 -2 L50 1 M10 -24 L14 -12 L11 -9 L20 2 L17 4 L25 10')
      : new Path2D('M20 -16 L30 -12 L38 -12 L46 -5 M22 -12 L30 -5 L42 1 M9 -24 L12 -10 L18 -2 L18 5 L24 10'));
    s.fillStyle = c.light;
    for (const [x, y] of realm >= 8 ? [[50, 1], [25, 10]] : [[46, -5], [42, 1], [24, 10]]) {
      s.beginPath();
      s.arc(x, y, 1.1, 0, TAU);
      s.fill();
    }
  }));
  ctx.restore();
}

// ---------- everything together ----------

export function drawCultivator(ctx, { realm = 0, time = 0, energy = 0, cast = 0, hurt = 0, rise = 0, gates = 0 } = {}) {
  const c = look(realm);
  const stand = easeInOut(rise);
  const breath = wave(time, 4.2);
  const still = rise === 0 && hurt === 0;
  const state = { energy, hurt, rise: stand };
  // The upper body breathes, and bends back (towards us) when it is hit
  const upperBody = (draw) => {
    ctx.save();
    ctx.translate(hurt * 5, -8 + hurt * 3);
    ctx.rotate(hurt * 0.13);
    ctx.scale(1 + breath * 0.004 + hurt * 0.05, 1 + breath * 0.009 - hurt * 0.1);
    ctx.translate(0, 8);
    draw();
    ctx.restore();
  };

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.translate(0, -LIFT * stand + stand * wave(time, 5) * 2);

  drawPower(ctx, realm, time, energy, stand, breath);
  if (stand > 0) drawStreams(ctx, realm, time, stand);
  if (hasArt(`figure-${realm}`)) {
    drawPicture(ctx, realm, { time, energy, cast, hurt, stand, gates });
    ctx.restore();
    return;
  }
  upperBody(() => sprite(ctx, `torso${realm}`, [-32, -84, 32, -4], (s) => drawTorso(s, realm)));

  // Legs and robe; the part near the hem moves most
  const flutter = (x, y) => {
    const low = clamp((y + 30) / 150) ** 1.4;
    const push = stand * (9 * wave(time, 5, -low * 0.6) + 9) * low * 1.6 + hurt * 3 * wave(time, 0.9, x / 60);
    return [x + push, y - hurt * Math.abs(x) * 0.07 * (1 + wave(time, 1.1, x / 80))];
  };
  if (still) sprite(ctx, `legs${realm}`, [-64, -38, 64, 20], (s) => drawLegs(s, realm, 0));
  else drawLegs(ctx, realm, stand, flutter);
  if (energy > 0) { // the hem glows, flat like light on the ground
    ctx.save();
    ctx.translate(stand * 14, mix(12, 104, stand));
    ctx.scale(1, 0.4);
    glow(ctx, 0, 0, mix(66, 50, stand), c.qi, energy * (0.6 - stand * 0.4));
    ctx.restore();
  }
  sprite(ctx, `belt${realm}`, [-16, -38, 16, -24], (s) => drawBelt(s, realm));
  if (realm >= 4 && stand < 0.5) at(ctx, 0, 0, () => drawPatterns(ctx, realm, time, energy), { opacity: 1 - stand * 2 });
  if (realm >= 1) drawSashEnds(ctx, realm, time, state);

  const up = easeInOut(cast);
  upperBody(() => {
    drawArms(ctx, realm, time, { cast, up, hurt, stand });
    if (realm >= 4) mirrored(ctx, (side) => { ctx.rotate(side > 0 ? -0.12 * up : 0); sprite(ctx, `cape${realm}`, [-2, -76, 38, -28], (s) => drawCape(s, realm)); });
    // The head tilts a little more than the back; the hair falls out from under the combed part
    ctx.translate(0, -72 + hurt * 4);
    ctx.rotate(hurt * 0.12 + wave(time, 8.4) * 0.008);
    ctx.translate(0, 72);
    drawHair(ctx, realm, time, state);
    sprite(ctx, `head${realm}`, [-18, -128, 18, -68], (s) => drawHead(s, realm));
    drawHeadRibbons(ctx, realm, time, state);
    drawInside(ctx, realm, { time, energy, gates });
    if (gates) at(ctx, 0, 0, () => drawGates(ctx, c, { gates, time, energy }), { opacity: 1 - stand });
  });

  if (realm === 4) {
    const y = -134 + 2.5 * wave(time, 5.5);
    glow(ctx, 0, y, 32 + energy * 10, c.qi, 0.6);
    at(ctx, 0, y, () => sprite(ctx, `child${realm}`, [-15, -17, 15, 12], (s) => drawChild(s, realm), 4), { scale: 0.9 });
  }
  if (realm === 8) lightning(ctx, blend(c.qi, '#ffffff', 0.5), time, [[-52, -2, -30, -46], [40, -30, 66, -84], [-60, -90, -34, -58], [20, 8, 58, -4]]);
  ctx.restore();
}

// The figure from Blender, with the light of the energy painted over it.
function drawPicture(ctx, realm, { time, energy, cast, hurt, stand, gates }) {
  const c = look(realm);
  glow(ctx, 0, 6, 70, c.qi, energy * 0.35 * (1 - stand));
  at(ctx, hurt * 5, hurt * 3, () => {
    drawArt(ctx, `figure-${realm}`, time, energy * 0.12 + easeInOut(cast) * 0.18 + hurt * 0.4);
    drawInside(ctx, realm, { time, energy, gates });
    if (gates) at(ctx, 0, 0, () => drawGates(ctx, c, { gates, time, energy }), { opacity: 1 - stand });
  }, { turn: hurt * 0.08 });
  if (realm === 4) {
    const y = -138 + 2.5 * wave(time, 5.5);
    glow(ctx, 0, y, 32 + energy * 10, c.qi, 0.6);
    at(ctx, 0, y, () => sprite(ctx, `child${realm}`, [-15, -17, 15, 12], (s) => drawChild(s, realm), 4), { scale: 0.9 });
  }
}

// Everything behind the back
function drawPower(ctx, realm, time, energy, stand, breath) {
  const c = look(realm);
  glow(ctx, 0, mix(-48, -20, stand), 88 + energy * 20 + stand * 44, c.qi, (0.2 + energy * 0.42 + stand * 0.2) * (realm === 9 ? 0.55 : 1));
  if (realm === 9) drawWings(ctx, realm, time, stand, energy);
  if (realm === 5 || realm === 6) at(ctx, 0, -66, () => sprite(ctx, `chart${realm}`, [-67, -67, 67, 67], (s) => starChart(s, realm)), { turn: time / 26, opacity: 0.62 + energy * 0.38, scale: 1 + stand * 0.16 });
  if (realm === 8) {
    for (const side of [1, -1]) {
      ctx.save();
      ctx.translate(0, -62);
      ctx.rotate(side * 0.62 + wave(time, 9) * 0.06);
      ctx.scale(1, 0.44 + side * 0.04 * wave(time, 7));
      ctx.rotate((side * time) / 9);
      ctx.globalAlpha *= 0.75 + energy * 0.25;
      sprite(ctx, `orbit${realm}`, [-76, -76, 76, 76], (s) => orbit(s, realm));
      ctx.restore();
    }
  }
  if (realm >= 7) {
    glow(ctx, 0, -88, 58, c.qi, 0.35 + energy * 0.3);
    at(ctx, 0, -88, () => sprite(ctx, `halo${realm}`, [-66, -66, 66, 66], (s) => halo(s, realm)), { turn: -time / 40, opacity: 0.85, scale: (realm === 7 ? 1.08 : 0.8) + breath * 0.012 });
  }
  if (energy > 0.02 && stand < 1) drawAura(ctx, realm, time, energy * (1 - stand), stand);
  if (realm === 6 || realm === 7) drawCloudBand(ctx, realm, time, stand);
}

// What has grown in the body, seen through the back: mist, liquid, 金丹, 元嬰. Later the child sits above the head
// and only its light stays.
function drawInside(ctx, realm, { time, energy, gates }) {
  const c = look(realm);
  const beat = 0.8 + 0.2 * wave(time, 4.2);
  if (realm === 0) {
    for (const [phase, high] of [[0, -47], [0.35, -41], [0.7, -44]]) glow(ctx, 7 * wave(time, 9, phase), high + 2 * wave(time, 6, phase), 15 + energy * 5, c.qi, (0.3 + energy * 0.3) * beat);
  } else if (realm === 1) {
    const top = -44 - Math.max(gates, 1) * 2.2; // it rises with every gate
    const sway = wave(time, 3.4) * 0.8;
    glow(ctx, 0, -46, 24 + energy * 8, c.qi, (0.5 + energy * 0.35) * beat);
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, -46, 7.6, 0, TAU);
    ctx.clip();
    const fill = ctx.createLinearGradient(0, top - 1, 0, -38);
    fill.addColorStop(0, '#ffffff');
    fill.addColorStop(0.18, c.light);
    fill.addColorStop(0.5, c.qi);
    fill.addColorStop(1, c.qiDeep);
    ctx.fillStyle = fill;
    ctx.fill(new Path2D(`M-9 ${top + sway} C-4 ${top - 1.4 + sway} 4 ${top + 1.4 - sway} 9 ${top - sway} L9 -36 L-9 -36 Z`));
    ctx.restore();
    at(ctx, 0, -46, () => ring(ctx, 7.6, 0.7, alpha(c.light, 0.75)));
  } else if (realm === 2) drawCore(ctx, c, time, energy);
  else if (realm === 3) {
    glow(ctx, 0, -42, 28 + energy * 10, c.qi, (0.6 + energy * 0.4) * beat);
    at(ctx, 0, -41, () => sprite(ctx, `child${realm}`, [-15, -17, 15, 12], (s) => drawChild(s, realm), 4), { scale: 0.86 });
  } else glow(ctx, 0, -43, 22 + energy * 9, c.qi, (0.5 + energy * 0.4) * beat);
}

// 金丹, with a small turning dial around it
function drawCore(ctx, c, time, energy) {
  const beat = 0.8 + 0.2 * wave(time, 4.2);
  glow(ctx, 0, -43, 26 + energy * 10, c.qi, (0.6 + energy * 0.4) * beat);
  glow(ctx, 0, -43, 8 + energy * 3, '#ffffff', 0.75 * beat);
  at(ctx, 0, -43, () => sprite(ctx, `dial${c.name}`, [-12, -12, 12, 12], (s) => {
    ring(s, 7.4, 0.6, c.qi);
    s.lineWidth = 0.6;
    s.strokeStyle = c.qi;
    ticks(s, 8, 7.4, 9.4, 2, 11);
  }), { turn: time / 8, opacity: 0.55 + energy * 0.4 });
}

// 三關: the way of the energy up the back, through 尾閭, 夾脊 and 玉枕 to the crown. As many are lit as were opened,
// and with every breath a light climbs up to the last of them.
const GATES = [[0, -20], [0, -66], [0, -96], [0, -123]]; // the last is the crown
function drawGates(ctx, c, { gates, time, energy }) {
  const [low, high] = [GATES[0][1], GATES[gates - 1][1]];
  const breath = (time / 4.2) % 1;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const way = ctx.createLinearGradient(0, low, 0, high - 0.1);
  way.addColorStop(0, alpha(c.qi, 0));
  way.addColorStop(1, alpha(c.light, 0.45 + energy * 0.35));
  ctx.fillStyle = way;
  ctx.fillRect(-0.5, high, 1, low - high);
  const climb = easeInOut(breath * 2);
  if (gates > 1) glow(ctx, 0, mix(low, high, climb), 7 + energy * 3, c.light, Math.sin(Math.min(breath * 2, 1) * Math.PI) * 0.9);
  GATES.slice(0, gates).forEach(([x, y], i) => {
    const passed = clamp(1 - Math.abs(climb - (low - y) / Math.max(low - high, 1)) * 4) * (breath < 0.5 ? 1 : 1 - (breath - 0.5) * 2);
    glow(ctx, x, y, 8 + passed * 5, c.qi, 0.6 + passed * 0.4);
    ctx.fillStyle = '#ffffff';
    ctx.fill(new Path2D(`M${x} ${y - 2.6} L${x + 1.7} ${y} L${x} ${y + 2.6} L${x - 1.7} ${y} Z`));
    if (i === 3) glow(ctx, x, y - 3, 20 + 3 * wave(time, 4.2), c.light, 0.75);
  });
  ctx.restore();
}

function drawArms(ctx, realm, time, { cast, up, hurt, stand }) {
  const wide = realm ? 1 : 0.6;
  const rest = {
    upper: mix(24, 47, stand) + hurt * 16,
    fore: mix(36, 60, stand) + hurt * 26,
    hang: [mix(-7, -4, stand) * wide, mix(19, 38, stand) * wide + stand * 3 * wave(time, 4)],
    point: 0,
  };
  const late = easeInOut(cast * 1.25 - 0.25); // the forearm follows the upper arm
  const swing = Math.sin(cast * Math.PI) * 8;
  mirrored(ctx, (side) => {
    if (side > 0 && cast > 0) {
      const finger = drawArm(ctx, realm, {
        upper: mix(rest.upper, 139, up), fore: mix(rest.fore, 186, late), point: late,
        hang: [mix(rest.hang[0], 25 * wide, up) + swing + up * 1.5 * wave(time, 3), mix(rest.hang[1], 54 * wide, up) - swing * 0.6],
      });
      if (cast > 0.4) glow(ctx, finger[0], finger[1], 16, look(realm).qi, (cast - 0.4) * 1.5);
    } else if (hurt === 0 && stand === 0) sprite(ctx, `arm${realm}`, [8, -70, 66, 16], (s) => drawArm(s, realm, rest));
    else drawArm(ctx, realm, rest);
  });
}

// ---------- swords ----------

export function swordPlaces(realm, time) {
  const count = REALMS[realm].swords;
  const spread = [40, 46, 52, 74, 88, 98, 106, 112, 116, 120][realm]; // degrees to each side
  return Array.from({ length: count }, (_, i) => {
    const s = count === 1 ? 1 : (i / (count - 1)) * 2 - 1;
    const angle = s * spread * DEG;
    const far = count > 7 && i % 2 ? 1 : 0; // every other one stands farther out
    const radius = 100 + far * 14 + wave(time, 4.6, i * 0.17) * 2.2 + (realm === 4 ? 22 * (1 - Math.abs(s)) ** 2 : 0); // room for the child
    return {
      x: Math.sin(angle) * radius,
      y: -46 - Math.cos(angle) * radius,
      turn: angle + wave(time, 6.2, i * 0.23) * 0.02,
      scale: count > 7 ? 0.74 - far * 0.08 : 0.86,
    };
  });
}

const BLADES = [
  'M0 -25 L2 -20 L2 9 L-2 9 L-2 -20 Z',
  'M0 -25 L2.1 -19 L1.8 9 L-1.8 9 L-2.1 -19 Z',
  'M0 -25 C2 -21 2.8 -17 2.4 -12 L1.9 9 L-1.9 9 L-2.4 -12 C-2.8 -17 -2 -21 0 -25 Z',
  'M0 -25 C1.4 -20 3 -16 2.2 -8 C1.8 -2 2.6 4 2.4 9 L-2.4 9 C-2.6 4 -1.8 -2 -2.2 -8 C-3 -16 -1.4 -20 0 -25 Z',
  'M0 -25 C1 -21 3.4 -19 2 -14 C1.2 -10 3.4 -8 2.4 -3 C1.6 1 3.2 4 2.4 9 L-2.4 9 C-3.2 4 -1.6 1 -2.4 -3 C-3.4 -8 -1.2 -10 -2 -14 C-3.4 -19 -1 -21 0 -25 Z',
  'M0 -25 L2.8 -17 L2 -14 L2.6 9 L-2.6 9 L-2 -14 L-2.8 -17 Z',
  'M0 -25 C3.4 -19 3.2 -10 2.2 -4 C1.8 1 2.8 5 3 9 L-3 9 C-2.8 5 -1.8 1 -2.2 -4 C-3.2 -10 -3.4 -19 0 -25 Z',
  'M0 -25 L3 -18 L2.4 -13 L3 9 L-3 9 L-2.4 -13 L-3 -18 Z',
  'M0 -25 L3 -16 L1.9 -14.5 L3 -4 L2 -2.5 L3 9 L-3 9 L-2 -2.5 L-3 -4 L-1.9 -14.5 L-3 -16 Z',
  'M0 -25 C3.6 -18 3.6 -8 2.6 0 L3.2 9 L-3.2 9 L-2.6 0 C-3.6 -8 -3.6 -18 0 -25 Z',
];
const GUARDS = [ // right halves
  'M0 8.6 L4.6 9 L4.6 10.8 L0 11.2 Z',
  'M0 8.4 L6 8.6 C6.8 9.6 6.4 11 5.4 11.4 L0 11.4 Z',
  'M0 7.6 C3 9 5.4 8.4 7.4 6.8 C7.2 10 5 12 0 12 Z',
  'M0 7.4 C4 9.4 5.4 6 8 5 C7.6 7 8.6 8 7.4 10 C5.6 12.4 3 12 0 12.2 Z',
  'M0 7 C3 9 5 7 6 3.6 C7.6 6 9 7.4 8 10 C6 12.8 3 12 0 12.4 Z',
  'M0 6.6 L3.4 8.6 L9.4 6.4 L7 9.6 L8.4 12.4 L3 11.6 L0 13.4 Z',
  'M0 6.6 C4 9 7 8 10 3.4 C10.4 8 8.4 11.6 4 11.6 C6 12.6 7 13.8 7 15 C4 14.6 2 13 0 13 Z',
  'M0 6 C3 9 6 7.6 10.6 1.6 C10.6 5 10 7 8.8 8.4 L10 9 C8 12.4 4 12.6 0 13.4 Z',
  'M0 6 L4 8.4 L7 3 L7.6 6.6 L11.4 3.6 L9 10 L5 12 L0 13.6 Z',
  'M0 5.4 C3 8.4 6 6.4 12.4 -2.6 C12.6 2 11.6 4.6 10 6.4 L11.6 6.6 C10 9.4 8.6 10 7.4 10.4 L8.4 11.4 C5 13 3 13 0 13.6 Z',
];

function paintSword(ctx, realm) {
  const c = look(realm);
  const metal = realm ? blend(c.trim, c.robe[2], 0.2) : '#7d776a';
  const blade = new Path2D(BLADES[realm]);
  const box = [-3, -25, 3, 9];
  const steel = ctx.createLinearGradient(-3, 0, 3, 0);
  const [bright, dim] = realm ? [blend(c.light, '#ffffff', 0.3), blend(c.qiDeep, c.robe[2], realm === 5 ? 0.6 : 0.25)] : ['#d8d6cc', '#6f7472'];
  steel.addColorStop(0, bright);
  steel.addColorStop(0.49, blend(bright, dim, 0.45));
  steel.addColorStop(0.51, dim);
  steel.addColorStop(1, blend(dim, bright, 0.35));
  ctx.save();
  ctx.translate(0, -25);
  ctx.scale(0.86, 1.1);
  ctx.translate(0, 25);
  figure(ctx, blade, { fill: steel, rim: '#ffffff', box, width: 0.35, strength: 0.9 });
  // What is written into the blade
  ctx.strokeStyle = ctx.fillStyle = realm >= 5 ? '#ffffff' : c.qi;
  ctx.lineWidth = 0.6;
  if (realm >= 1 && realm !== 5 && realm !== 8) ctx.stroke(new Path2D('M0 -17 L0 6'));
  if (realm === 5) for (const [x, y, r] of [[0, -18, 0.7], [0.9, -13, 0.5], [-0.8, -9, 0.7], [0.6, -4, 0.5], [-0.4, 1, 0.8], [0.8, 5, 0.5]]) { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); }
  if (realm === 8) ctx.stroke(new Path2D('M0 -19 L1 -13 L-0.9 -10 L0.9 -5 L-0.9 -1 L0 6'));
  if (realm === 4 || realm === 7 || realm === 9) for (let y = -12; y < 7; y += 4.5) ctx.stroke(new Path2D(`M-1.2 ${y + 1} L0 ${y} L1.2 ${y + 1}`));
  ctx.restore();

  if (realm >= 3) { // tassel
    const threads = new Path2D();
    for (const x of [-1.6, 0, 1.8]) brush(threads, [0, 24, x * 0.2 + 1, 29, x + 1.2, 36], 0.7);
    ctx.fillStyle = alpha(c.trim, 0.85);
    ctx.fill(threads);
  }
  ctx.translate(0, 2.6);
  mirrored(ctx, () => {
    ctx.scale(0.74, 0.86);
    figure(ctx, new Path2D(GUARDS[realm]), { fill: blend(metal, c.robe[2], 0.25), rim: blend(metal, '#ffffff', 0.55), box: [-12, 0, 12, 13], width: 0.4 });
  });
  figure(ctx, new Path2D('M-1.5 9.6 L1.5 9.6 L1.3 19 L-1.3 19 Z'), { fill: realm ? blend(c.robe[2], DARK, 0.3) : '#4a3a2c', rim: c.light, box: [-2, 8, 2, 24], from: [1, 0], width: 0.3 });
  ctx.strokeStyle = alpha(metal, 0.8);
  ctx.lineWidth = 0.5;
  for (let y = 11.2; y < 18; y += 1.6) ctx.stroke(new Path2D(`M-1.4 ${y} L1.4 ${y + 0.9}`));
  ctx.fillStyle = metal;
  ctx.fill(new Path2D(realm < 2 ? 'M-1.8 18.6 L1.8 18.6 L1.4 22 L-1.4 22 Z' : 'M0 18 L2.2 20.2 L0 22.6 L-2.2 20.2 Z'));
  if (realm >= 2) { // jewel
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 8.8, 1.1, 0, TAU);
    ctx.fill();
  }
}

export function drawSword(ctx, { realm = 0, glow: shine = 0 } = {}) {
  const c = look(realm);
  const light = clamp(shine) * (0.5 + realm * 0.05) + realm * 0.02;
  if (light > 0) { // long and narrow, like the blade
    ctx.save();
    ctx.scale(0.5, 1);
    glow(ctx, 0, -6, 38, c.qi, light);
    ctx.restore();
  }
  if (hasArt('swords')) drawSwordArt(ctx, realm);
  else sprite(ctx, `sword${realm}`, [-14, -27, 14, 38], (s) => paintSword(s, realm), 5);
}
