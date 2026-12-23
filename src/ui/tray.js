// The menu bar icon, drawn on an 18 x 18 grid: a flame that sinks as the plan is used.
// `time` is the number of seconds since `effect` began; both are null at rest.
export const EFFECT_SECONDS = { tier: 1.2, level: 1.8, refill: 2, empty: 2 };

// For each tier the flame from its tips to its foot, the bright inside, and the contour that keeps
// it visible when the bar is not as dark or light as expected.
const TRAY_DARK = {
  tip: ['#2450ff', '#0a9a92', '#f58a00', '#e23c00', '#b3102e', '#c2c4cb'],
  foot: ['#48bdff', '#2fe3b2', '#ffd23c', '#ff9c30', '#ff5240', '#c2c4cb'],
  inside: ['#b4eeff', '#c4ffe9', '#fff3b4', '#ffdca2', '#ffbfa6'],
  contour: ['#07164f', '#04332f', '#4d2b00', '#4d1400', '#42040f', '#3a3b40'],
  heart: '#ffffff',
};
const TRAY_LIGHT = {
  tip: ['#0d2fc4', '#04655f', '#b35b00', '#b32c00', '#8a0a20', '#6a6b72'],
  foot: ['#2585f2', '#0aa688', '#eaa000', '#f06a10', '#dc2b2b', '#6a6b72'],
  inside: ['#a5dcff', '#a9f2da', '#ffe58a', '#ffc98a', '#ffab98'],
  contour: ['#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff', '#ffffff'],
  heart: '#ffffff',
};

// Flames that stand on y = 0, with their height: an outer flame, a brighter one inside, a white heart.
// Every tier loses something: height, a tongue, the heart. The last one is a heap of embers.
const TRAY_FLAMES = [
  { height: 13.4, d: 'M0 0C-3.4 0-6-1.6-6.2-4.3C-6.3-5.9-5.3-6.7-5.8-8.7C-4.4-7.9-3.6-6.8-3.3-5.6C-3.2-8.3-0.3-9.5-0.9-13.4C2.1-11.8 3.5-9.2 2.9-6.4C3.9-7.1 4.7-8.1 4.7-9.8C6.6-7.8 7-5.1 6-3C5.2-1 3 0 0 0Z', inside: 'M0-0.5C-2.6-0.5-4.1-1.8-4-3.7C-3.9-5.2-2.5-5.9-1.8-7.1C-1.3-8-0.9-8.7-0.9-10.2C0.9-9 2-7.2 1.7-5.2C2.5-5.6 3.1-6.1 3.4-7C4.3-5.7 4.5-4 3.8-2.7C3.1-1.2 1.9-0.5 0-0.5Z', heart: 'M0-0.9C-1.6-0.9-2.5-1.8-2.3-3C-2.1-4.1-0.8-4.7-0.7-6.4C0.9-5.5 2.2-4 2.1-2.6C2-1.5 1.2-0.9 0-0.9Z' },
  { height: 10.6, d: 'M0 0C-3.1 0-5.4-1.4-5.5-3.7C-5.5-5-4.7-5.7-5.1-7.3C-3.9-6.7-3.3-5.8-3-4.8C-2.9-6.9-0.4-7.8-0.8-10.6C1.8-9.3 3-7.3 2.5-5.2C3.3-5.7 4-6.5 4-7.8C5.5-6.2 5.9-4.1 5.2-2.5C4.5-0.8 2.7 0 0 0Z', inside: 'M0-0.4C-2.3-0.4-3.6-1.5-3.5-3.1C-3.4-4.3-2.2-4.9-1.5-5.8C-1-6.5-0.8-7.1-0.8-8.2C0.8-7.2 1.7-5.8 1.5-4.2C2.2-4.5 2.7-4.9 3-5.6C3.8-4.6 3.9-3.3 3.3-2.2C2.7-1 1.6-0.4 0-0.4Z', heart: 'M0-0.7C-1.5-0.7-2.2-1.5-2-2.5C-1.8-3.4-0.7-3.9-0.6-5.2C0.8-4.5 1.9-3.3 1.8-2.1C1.7-1.2 1-0.7 0-0.7Z' },
  { height: 8, d: 'M0 0C-2.8 0-4.7-1.2-4.7-3.1C-4.7-5-2.5-5.5-2.4-8C-0.6-7.1-0.1-6-0.1-4.9C1-5.4 1.9-6.3 1.9-7.6C3.7-6.3 5-4.6 4.8-2.8C4.6-1 2.8 0 0 0Z', inside: 'M0-0.4C-2-0.4-3.2-1.3-3.1-2.6C-3-3.8-1.9-4.3-1.8-5.6C-0.8-5-0.3-4.2-0.3-3.4C0.7-3.7 1.5-4.3 1.8-5.2C2.9-4.3 3.4-3.2 3.1-2C2.8-1 1.7-0.4 0-0.4Z', heart: 'M0-0.7C-1.2-0.7-1.9-1.3-1.8-2C-1.7-2.7-0.9-3-0.6-3.8C0.6-3.3 1.8-2.6 1.7-1.7C1.6-1 0.9-0.7 0-0.7Z' },
  { height: 6, d: 'M0 0C-1.9 0-3.1-0.9-3.1-2.4C-3.1-4-1.2-4.2-1.2-6C0.9-5.2 3.1-3.9 3.1-2.1C3.1-0.7 1.9 0 0 0Z', inside: 'M0-0.4C-1.2-0.4-1.9-1-1.8-1.9C-1.7-2.7-0.9-3-0.8-4.1C0.6-3.5 1.9-2.6 1.8-1.6C1.8-0.8 1.1-0.4 0-0.4Z' },
  { height: 3.4, d: 'M-4.3 0C-4.5-1.1-3.6-1.8-2.7-1.6C-2-2.5-1.3-2.6-1.1-3.4C0.2-2.9 1.4-2.4 1.8-1.7C3.1-2.1 4.5-1.2 4.3 0Z', inside: 'M-2.4 0C-2.4-0.7-1.6-0.9-1.1-1C-0.7-1.3-0.6-1.5-0.5-1.9C0.3-1.6 0.9-1.3 1.1-0.9C1.8-1 2.5-0.6 2.4 0Z' },
];
const BASE = 15;
// A little star next to the flame, on days of a high level.
const STAR = 'M0-1.9C.3-.5.5-.3 1.9 0C.5 .3.3 .5 0 1.9C-.3 .5-.5 .3-1.9 0C-.5-.3-.3-.5 0-1.9Z';
const SMOKE = 'M9 13.6C6.2 11.6 11.8 9.4 9 7C7.2 5.2 8.4 3.2 9.4 1.8';

const ease = (t) => Math.min(1, Math.max(0, t)) ** 2 * (3 - 2 * Math.min(1, Math.max(0, t)));
const swing = (t, times) => Math.sin(t * Math.PI * 2 * times) * (1 - t);

// How the flame looks during an effect. t: the part of the effect that has passed.
const TRAY_MOTION = {
  tier: (t) => ({ size: 1 + 0.45 * (1 - ease(t * 2)), lean: 0.25 * swing(t, 2), lick: t }),
  level: (t) => ({ size: 1 - 0.55 * ease(t * 5) + 0.95 * ease(t * 5 - 1) - 0.4 * ease(t * 2.5 - 1.2), lean: 0.2 * swing(t, 3), hop: Math.max(0, Math.sin((t - 0.18) * 9)) * (t < 0.53 && t > 0.18), sparks: t * 1.7 - 0.35 }),
  refill: (t) => ({ size: 1.12 * ease((t - 0.34) * 4) - 0.12 * ease((t - 0.6) * 4), lean: 0.2 * swing(t, 3), seed: t / 0.34, sparks: t * 1.6 - 0.6 }),
  empty: (t) => ({ size: 0, ember: t < 0.45 ? 0.6 + 0.4 * Math.cos(t * 28) : 0, smoke: ease((t - 0.35) / 0.6) }),
};

export function drawTray(ctx, { used, tier, level, dark, effect, time }) {
  const colors = dark ? TRAY_DARK : TRAY_LIGHT;
  const t = effect ? Math.min(1, time / EFFECT_SECONDS[effect]) : 1;
  const { size = 1, lean = 0, hop = 0, ember = 0, smoke = 1, lick, seed, sparks } = effect ? TRAY_MOTION[effect](t) : {};
  const flameColor = colors.foot[tier ?? 5];

  function flame(index, x, y, scale, slant = 0, hue = tier ?? 5, palette = colors) {
    if (scale <= 0.02) return;
    const { d, inside, heart, height } = TRAY_FLAMES[index];
    const wide = Math.min(1, scale) ** 0.5;
    const place = new DOMMatrix([wide, 0, -slant * scale, scale, x, y]);
    const shape = (path) => {
      const placed = new Path2D();
      placed.addPath(new Path2D(path), place);
      return placed;
    };
    const body = ctx.createLinearGradient(0, y - height * scale, 0, y - height * scale * 0.1);
    body.addColorStop(0, palette.tip[hue]);
    body.addColorStop(0.75, palette.foot[hue]);
    ctx.strokeStyle = colors.contour[hue];
    ctx.lineWidth = 1.1;
    ctx.lineJoin = 'round';
    ctx.stroke(shape(d));
    for (const [path, color] of [[d, body], [inside, palette.inside[hue]], [heart, palette.heart]]) {
      if (!path) continue;
      ctx.fillStyle = color;
      ctx.fill(shape(path));
    }
  }

  function star(x, y) {
    const path = new Path2D();
    path.addPath(new Path2D(STAR), new DOMMatrix([1, 0, 0, 1, x, y]));
    ctx.strokeStyle = colors.contour[tier];
    ctx.lineWidth = 0.9;
    ctx.stroke(path);
    ctx.fillStyle = flameColor;
    ctx.fill(path);
  }

  ctx.save();
  ctx.translate(0, -hop);
  if (tier === null) {
    // Nothing is known yet: an empty outline of a flame.
    ctx.translate(9, BASE - 1);
    ctx.scale(1.25, 1.9);
    ctx.strokeStyle = flameColor;
    ctx.lineWidth = 1;
    ctx.lineJoin = 'round';
    ctx.stroke(new Path2D(TRAY_FLAMES[3].d));
  } else if (tier === 5) {
    if (ember) flame(4, 9, BASE, ember, 0, 4, TRAY_DARK);
    ctx.beginPath();
    ctx.rect(0, BASE - 15 * smoke, 18, 15);
    ctx.clip();
    ctx.lineCap = 'round';
    for (const [color, width] of [[colors.contour[5], 2.6], [flameColor, 1.7]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke(new Path2D(SMOKE));
    }
  } else {
    // The height follows what is left; 3 units more keep an ember visible.
    const height = 3 + (100 - used) / 9.4;
    flame(tier, 9, BASE, (height / TRAY_FLAMES[tier].height) * size, lean);
    if (level >= 5) star(15.4, Math.max(2.6, BASE - height - 1.6));
    if (level >= 6 && tier < 2) star(2.6, Math.max(3.4, BASE - height - 0.6));
    if (lick < 1) {
      ctx.globalAlpha = 1 - lick;
      flame(3, 9.5, BASE - height - 1.5 - lick * 2.5, 0.5);
    }
    if (seed < 1) flame(3, 13 - 4 * seed, 7 + (BASE - 7) * seed * seed, 1.1);
    if (sparks > 0 && sparks < 1) {
      ctx.globalAlpha = 1 - sparks;
      ctx.fillStyle = flameColor;
      for (const [side, high] of [[-1, 9], [1, 7.5]]) {
        ctx.beginPath();
        ctx.arc(9 + side * (3 + sparks * 5), BASE - 3 - high * Math.sin(sparks * 2.4) * 0.9, 1, 0, 7);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}
