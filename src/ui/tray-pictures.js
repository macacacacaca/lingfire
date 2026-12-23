// Turns the menu bar icon into PNG pictures for the main process, which cannot draw.
import { EFFECT_SECONDS, drawTray } from './tray.js';

const GRID = 18;
const FRAMES_PER_SECOND = 12;

function picture(pixels, state) {
  const canvas = document.createElement('canvas');
  canvas.width = pixels;
  canvas.height = pixels;
  const context = canvas.getContext('2d');
  context.scale(pixels / GRID, pixels / GRID);
  drawTray(context, state);
  return canvas.toDataURL();
}

// Returns the frames of the effect, if there is one, and then the icon at rest. Each frame is a
// list with one picture per size.
export function trayFrames({ used, tier, level }, { sizes, dark }, effect) {
  const frame = (time) => {
    const state = { used, tier, level, dark, effect: time === null ? null : effect, time };
    return sizes.map((pixels) => picture(pixels, state));
  };
  const count = effect ? Math.round(EFFECT_SECONDS[effect] * FRAMES_PER_SECOND) : 0;
  return [...Array.from({ length: count }, (_, i) => frame(i / FRAMES_PER_SECOND)), frame(null)];
}
