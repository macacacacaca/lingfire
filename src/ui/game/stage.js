// Draws the game and plays its moments. It knows nothing about rules or tokens.
import { SILENT } from '../sound.js';
import { loadBoss, loadRealm } from './art.js';
import { BOSSES } from './bosses.js';
import { drawCultivator, drawSword, swordPlaces } from './cultivator.js';
import {
  drawAscension,
  drawAura,
  drawHit,
  drawLightning,
  drawNumber,
  drawParry,
  drawQi,
  drawSwordRain,
  drawSwordTrail,
  drawWarning,
  drawWeakSpot,
  swordRainHits,
} from './effects.js';
import { drawRemains, MONSTERS } from './monsters.js';
import { at, clamp, easeIn, easeInOut, easeOut, layer, mix, seeded, wave } from './paint.js';
import { PLACES } from './places.js';
import { createScene, prepareScene } from './scene.js';
import { drawStoneAbsorb, OPEN, STONES } from './stones.js';

export const WIDTH = 380;
export const HEIGHT = 548;
const ENEMY = [190, 212];
const SEAT = [190, 438];
const BELLY = [190, 396];
export const DANGER = [[70, 326], [310, 326], [78, 404], [302, 404]]; // where a boss may strike
// Where a 靈石 stops before it opens, and where it comes from: around the cultivator, never across the enemy.
const STONE_WAYS = [
  { via: [84, 372], from: [-30, 300] },
  { via: [296, 372], from: [410, 300] },
  { via: [118, 310], from: [-30, 190] },
  { via: [262, 310], from: [410, 190] },
  { via: [190, 298], from: [-30, 110] },
];
const SIDE_WAYS = STONE_WAYS.slice(0, 4); // for the best stones, which need room, and while a boss is there

// Seconds
const STONE = [0.7, 0.78, 0.88, 1.25]; // by grade
const STONE_STOP = 0.05; // the best stone holds up time for a blink when it opens
const WIND_UP = 0.12;
const FLIGHT = 0.17;
const SWORD_IS_BACK = 0.3;
const ENTRY = { monster: 0.5, boss: 1.5 };
const ASCENSION = 4.5;
const NEW_PLACE = 0.4; // share of the ascension at which the new place appears
const RAIN = 2.4;
const CORE_MOVES_EVERY = 4;
const NUMBER_TOP = 124; // px; higher up a rising number would cover the name and the life of the boss
const LUNGE_IS_OVER = 0.35;
const LIFE = { radius: 62, from: Math.PI * 0.72, to: Math.PI * 0.28 }; // the arc under a monster
const HURT = { monster: 0.4, boss: 0.28 };

const side = (x) => clamp((x - WIDTH / 2) / WIDTH, -0.5, 0.5); // left or right, for a sound

export function createStage(canvas, sound = SILENT) {
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = WIDTH * scale;
  canvas.height = HEIGHT * scale;
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.scale(scale, scale);

  const random = seeded(7);
  const clock = { game: 0, real: 0 }; // hit stop and slow motion only hold up the game clock
  let moments = [];
  let stopped = 0;
  let slowed = 0;
  let trauma = 0;
  let isStill = false;

  let realm = 0;
  let energy = 0;
  let energyGoal = 0;
  let gates = 1;
  let cast = 0;
  let castUntil = 0;
  let hurt = 0;
  let rise = 0;
  let dim = 0;
  let life = 1; // of the monster, as shown
  let lifeGoal = 1;
  let enemy = null; // { type, kind, draw, born, hurt, windup, rage, leaving, isOpen }
  let ascension = null; // { part, to }
  let warning = null; // { place, part }
  let nextSword = 0;
  const freeAt = new Map(); // when the last stone at a place is gone
  let stoppedAt = -Infinity; // when a stone last did that
  const swordsBackAt = new Map();

  const colors = (grade) => (grade === undefined ? PLACES[realm] : { ...PLACES[realm], ...STONES[grade] }); // of this place, or of a 靈石
  const scene = (which) => createScene(which, WIDTH, HEIGHT); // kept by the scene itself

  // Plays draw(part) from now + delay on; `real` moments also go on while the game is stopped.
  // depth: 0 behind the cultivator, 1 in front of everything, 2 numbers, which must stay readable.
  function play({ delay = 0, length = 0, draw, end, real = false, depth = 1 }) {
    const now = clock[real ? 'real' : 'game'];
    moments.push({ start: now + delay, length, draw, end, clock: real ? 'real' : 'game', depth });
  }
  const after = (delay, end) => play({ delay, end });

  // A number that would cover one of the last moment moves to its side.
  let latest = [];
  function number(text, kind, [x, y], { delay = 0, grade } = {}) {
    const length = { gain: 1, normal: 0.85, strong: 1.1, final: 1.6 }[kind];
    const c = colors(grade);
    latest = latest.filter((n) => clock.real - n.at < 0.5);
    const isFree = ([left, top]) => latest.every((n) => Math.abs(n.x - left) > 84 || Math.abs(n.y - top) > 26);
    const spots = [[0, 0], [58, -27], [-58, -27], [0, -54], [66, 27], [-66, 27], [0, 54]]
      .map(([dx, dy]) => [clamp(x + dx, 60, WIDTH - 60), Math.max(y, NUMBER_TOP) + dy])
      .filter(([, height]) => height >= NUMBER_TOP);
    const [left, top] = spots.find(isFree) ?? spots.at(-1);
    latest.push({ x: left, y: top, at: clock.real });
    play({ delay, length, real: true, depth: 2, draw: (part) => drawNumber(ctx, { part, x: left, y: top, text, colors: c, kind }) });
  }

  function hitAt([x, y], power, angle = -0.6, c = colors()) {
    const seed = Math.floor(random() * 1e6);
    play({ length: 0.35, real: true, draw: (part) => drawHit(ctx, { part, x, y, angle, colors: c, power: mix(0.4, 1, power), seed }) });
    if (enemy) enemy.hurt = Math.max(enemy.hurt, enemy.type === 'boss' ? mix(0.25, 1, power) : mix(0.7, 1, power));
    stopped = isStill ? 0 : Math.max(stopped, mix(0.03, 0.09, power));
  }

  function curve(from, to, bend) {
    const [mx, my] = [(from[0] + to[0]) / 2 + bend, (from[1] + to[1]) / 2 + Math.abs(bend) * 0.4];
    return (t) => [0, 1].map((i) => (1 - t) ** 2 * from[i] + 2 * (1 - t) * t * [mx, my][i] + t ** 2 * to[i]);
  }

  // One flying sword leaves its place, hits the target and comes back. hit() runs when it lands.
  function strike({ target = ENEMY, power = 0.3, delay = 0, grade, hit }) {
    const c = colors(grade);
    const which = realm;
    play({
      delay,
      end: () => {
        const places = swordPlaces(which, clock.game);
        const index = nextSword++ % places.length;
        const place = places[index];
        const from = [SEAT[0] + place.x, SEAT[1] + place.y];
        const to = [target[0] + (random() - 0.5) * 36, target[1] + (random() - 0.5) * 30];
        const path = curve(from, to, (index % 2 ? 1 : -1) * (26 + random() * 60));
        const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
        const angle = Math.atan2(dx, -dy);
        const back = Math.hypot(dx, dy) / 11;
        swordsBackAt.set(index, Infinity);
        castUntil = clock.game + WIND_UP + FLIGHT + 0.12;
        play({
          length: WIND_UP,
          draw: (part) => {
            const pull = easeOut(part);
            at(ctx, from[0] - (dx / back) * pull, from[1] - (dy / back) * pull, () => drawSword(ctx, { realm: which, glow: part }), {
              turn: mix(place.turn, angle, pull),
              scale: place.scale,
            });
          },
          end: () => {
            sound.play('swish', { pan: side(from[0]) });
            play({
              length: FLIGHT,
              draw: (part) => {
                const points = Array.from({ length: 8 }, (_, i) => path(easeIn(Math.max(part - i * 0.055, 0)) * 0.6 + Math.max(part - i * 0.055, 0) * 0.4));
                drawSwordTrail(ctx, { points, colors: c, power });
                const [[x, y], [px, py]] = points;
                at(ctx, x, y, () => drawSword(ctx, { realm: which, glow: 1 }), {
                  turn: part < 0.1 ? angle : Math.atan2(x - px, py - y),
                  scale: 1,
                });
              },
              end: () => {
                hitAt(to, power, angle - 0.9, c);
                sound.play('cut', { gain: mix(0.6, 1, power), pan: side(to[0]) });
                hit?.(to);
                after(0.25, () => swordsBackAt.set(index, clock.game));
              },
            });
          },
        });
      },
    });
  }

  // A 靈石 flies in, opens, and its energy flows into the cultivator. done() runs when it has been absorbed.
  function absorbStone({ size, stone, delay = 0, done }) {
    const { grade, shine } = stone;
    const isBest = grade === STONES.length - 1;
    const inFight = enemy?.type === 'boss';
    const danger = warning && DANGER[warning.place];
    const ways = (isBest || inFight ? SIDE_WAYS : STONE_WAYS).filter(({ via }) => !danger || Math.hypot(via[0] - danger[0], via[1] - danger[1]) > 75);
    const way = ways.reduce((a, b) => ((freeAt.get(b) ?? 0) < (freeAt.get(a) ?? 0) ? b : a)); // free for longest, or soonest
    freeAt.set(way, clock.real + delay + STONE[grade]);
    const { via, from } = way;
    const [seed, start] = [Math.floor(random() * 1e6), from.map((v) => v + (random() - 0.5) * 50)];
    const length = STONE[grade];
    if (isBest && !inFight && !isStill && clock.real - stoppedAt > 2) { // once per volley
      stoppedAt = clock.real;
      after(delay + length * OPEN, () => (stopped = Math.max(stopped, STONE_STOP)));
    }
    after(delay + length * OPEN, () => sound.stone(grade, { mode: realm % 5, gain: mix(0.65, 1, size), pan: side(via[0]) }));
    play({ delay, length, end: done, draw: (part) => drawStoneAbsorb(ctx, { part, from: start, via, to: BELLY, grade, shine, size, seed, rings: !inFight }) });
  }

  // 靈氣 without a stone flows in from outside the picture.
  function absorb({ size, delay = 0, done }) {
    const side = random() * Math.PI * 1.3 - Math.PI * 1.15;
    const from = [190 + Math.cos(side) * 300, 250 + Math.sin(side) * 330];
    const [seed, c] = [Math.floor(random() * 1e6), colors()];
    play({ delay, length: 0.6, end: done, draw: (part) => drawQi(ctx, { part, from, to: BELLY, colors: c, seed, size }) });
  }

  function newEnemy(type, kind) {
    const { draw: paint } = (type === 'boss' ? BOSSES : MONSTERS)[kind];
    enemy = { type, kind, draw: paint, born: clock.game, hurt: 0, windup: 0, rage: 0, rageGoal: 0, leaving: 0, isOpen: 0 };
  }

  // What is left of a monster burns up and flows to the cultivator. A boss leaves many pieces.
  function monsterRemains({ kind }) {
    const [c, seed, time] = [colors(), Math.floor(random() * 1e6), clock.game];
    play({ length: 0.75, draw: (part) => at(ctx, ...ENEMY, () => drawRemains(ctx, { part, colors: c, seed, index: kind, time })) });
  }
  function bossRemains() {
    sound.play('burst');
    const c = colors();
    for (let i = 0; i < 9; i += 1) {
      const [seed, x, y] = [Math.floor(random() * 1e6), (random() - 0.5) * 190, (random() - 0.5) * 130];
      play({ delay: i * 0.06, length: 0.75, draw: (part) => at(ctx, ENEMY[0] + x, ENEMY[1] + y, () => drawRemains(ctx, { part, colors: c, seed }), { scale: 1.5 }) });
    }
  }

  function drawEnemy() {
    if (!enemy) return;
    const entry = clamp((clock.game - enemy.born) / ENTRY[enemy.type]);
    const isBoss = enemy.type === 'boss';
    const size = mix(isBoss ? 0.72 : 0.6, 1, easeOut(entry)) * mix(1, 1.12, enemy.leaving);
    const y = ENEMY[1] + (1 - easeOut(entry)) * (isBoss ? 70 : -30);
    const state = { time: clock.game, hurt: enemy.hurt, windup: enemy.windup, rage: enemy.rage, colors: colors() };
    at(ctx, ENEMY[0], y, () => enemy.draw(ctx, state), { scale: size, opacity: easeOut(entry) * (1 - enemy.leaving) });
  }

  // How much life the monster has left: quiet, brighter for a moment after each hit.
  function drawLife() {
    if (enemy?.type !== 'monster') return;
    const entry = clamp((clock.game - enemy.born) / ENTRY.monster);
    const arc = (share, color, opacity) => {
      ctx.globalAlpha = opacity * entry;
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.arc(...ENEMY, LIFE.radius, LIFE.from, mix(LIFE.from, LIFE.to, share), true);
      ctx.stroke();
    };
    ctx.save();
    ctx.lineWidth = 3;
    arc(1, '#05070d', 0.7);
    if (life > 0.01) arc(life, colors().light, mix(0.75, 1, enemy.hurt));
    ctx.restore();
  }

  function drawHero(which) {
    at(ctx, ...SEAT, () => {
      const lift = -46 * rise + wave(clock.game, 4.4) * (which > 2 ? 2.5 : 0.6);
      swordPlaces(which, clock.game).forEach((place, i) => {
        const opacity = clamp((clock.game - (swordsBackAt.get(i) ?? -1)) / SWORD_IS_BACK) * (1 - rise * 0.4);
        if (opacity > 0) at(ctx, place.x, place.y + lift, () => drawSword(ctx, { realm: which, glow: energy * 0.6 }), { ...place, opacity });
      });
      ctx.translate(0, lift);
      drawCultivator(ctx, { realm: which, time: clock.game, energy, cast, hurt, rise, gates });
    });
  }

  const currentCore = () => {
    const { cores } = BOSSES[realm];
    const [x, y] = cores[Math.floor(clock.game / CORE_MOVES_EVERY) % cores.length];
    return [ENEMY[0] + x, ENEMY[1] + y];
  };

  function drawPlace(which) {
    const look = { time: isStill ? 0 : clock.game, energy };
    scene(which).back(ctx, look);
    if (dim > 0) {
      ctx.fillStyle = `rgb(0 0 0 / ${dim * 0.38})`;
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
    }
  }

  function draw() {
    ctx.save();
    if (trauma > 0 && !isStill) {
      const push = 7 * trauma ** 2;
      ctx.translate(wave(clock.real, 0.071) * push, wave(clock.real, 0.053, 0.3) * push);
    }
    const isNew = ascension && ascension.part >= NEW_PLACE;
    drawPlace(realm);
    if (isNew) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(SEAT[0], SEAT[1] - 60, 640 * easeInOut((ascension.part - NEW_PLACE) / 0.22), 0, Math.PI * 2);
      ctx.clip();
      drawPlace(ascension.to);
      ctx.restore();
    }
    const which = isNew ? ascension.to : realm;
    drawAura(ctx, { time: clock.game, energy: Math.max(energy, rise), colors: PLACES[which], realm: which });
    drawEnemy();
    drawLife();
    drawMoments(0);
    drawHero(which);
    if (enemy?.type === 'boss' && enemy.isOpen) {
      const [x, y] = currentCore();
      drawWeakSpot(ctx, { time: clock.game, x, y, colors: colors(), open: enemy.isOpen });
    }
    scene(which).front(ctx, { time: isStill ? 0 : clock.game, energy });
    drawMoments(1);
    if (warning) { // in front of the stones, because it has to be hit
      const [x, y] = DANGER[warning.place];
      drawWarning(ctx, { part: warning.part, x, y, colors: colors(), time: clock.game });
    }
    drawMoments(2);
    ctx.restore();
  }

  function drawMoments(wanted) {
    for (const { start, length, draw: paint, clock: which, depth } of moments) {
      const part = (clock[which] - start) / length;
      if (paint && depth === wanted && part >= 0 && part <= 1) paint(part);
    }
  }

  return {
    enemyAt: ENEMY,
    currentCore,
    strike,
    slash(place, power) {
      hitAt(place, power, -0.9 + random() * 0.6);
      sound.play(power > 0.5 ? 'weak' : 'cut', { pan: side(place[0]) });
    },
    absorb,
    absorbStone,
    number,
    after,

    setStill: (value) => (isStill = value),
    setEnergy: (value) => (energyGoal = value),
    setGates: (count) => (gates = count),

    // Paints the boss, the next place and the next clothes ahead of time, so that nothing halts later.
    prepare(which) {
      const { ctx: hidden } = layer(1, 1, 1);
      BOSSES[which].draw(hidden, { time: 0, hurt: 1, windup: 0, rage: 1, colors: PLACES[which] });
      loadBoss(which);
      loadRealm(which + 1).then(() => prepareScene(which + 1));
      setTimeout(() => {
        for (const up of [0, 1]) drawCultivator(hidden, { realm: which + 1, time: 0, energy: 1, cast: 0, hurt: 0, rise: up });
        drawSword(hidden, { realm: which + 1, glow: 1 });
        MONSTERS[which + 1].draw(hidden, { time: 0, hurt: 0, colors: PLACES[which + 1] });
      }, 150);
    },
    isMoving: () => moments.length > 0,
    setLife: (share) => (lifeGoal = share),

    show(which) {
      realm = which;
      moments = [];
      swordsBackAt.clear();
      [enemy, ascension, warning, dim, rise, trauma, stopped, slowed] = [null, null, null, 0, 0, 0, 0, 0];
    },

    monster(kind) {
      newEnemy('monster', kind);
    },

    kill(nextKind) {
      if (enemy) monsterRemains(enemy);
      sound.play('kill');
      enemy = null;
      life = 1;
      trauma = Math.max(trauma, 0.35);
      if (!isStill) stopped = Math.max(stopped, 0.12);
      after(0.4, () => enemy ?? newEnemy('monster', nextKind));
    },

    boss() {
      newEnemy('boss', realm);
      sound.play('boss');
    },

    // Every frame of a fight: how the boss feels and where it is about to strike.
    fight({ warning: next, rage, isOpen }) {
      if (next && !warning) sound.play('warning', { pan: side(DANGER[next.place][0]) });
      warning = next;
      if (!enemy) return;
      if (next) enemy.windup = next.part;
      enemy.rageGoal = rage;
      enemy.isOpen = isOpen;
    },

    bossStrikes(place, isBlocked) {
      const c = colors();
      const [seed, from, danger] = [Math.floor(random() * 1e6), [ENEMY[0], ENEMY[1] + 30], DANGER[place]];
      const to = isBlocked ? danger : BELLY;
      sound.play(isBlocked ? 'parry' : 'hurt');
      play({ length: 0.35, real: true, draw: (part) => drawLightning(ctx, { part, from, to, colors: c, seed, power: isBlocked ? 0.5 : 1 }) });
      if (isBlocked) {
        play({ length: 0.45, real: true, draw: (part) => drawParry(ctx, { part, x: danger[0], y: danger[1], colors: c, seed }) });
        play({ delay: 0.08, length: 0.35, real: true, draw: (part) => drawLightning(ctx, { part, from: danger, to: ENEMY, colors: c, seed: seed + 1, power: 1 }) });
        enemy.hurt = 1;
        trauma = Math.max(trauma, 0.55);
        stopped = isStill ? 0 : 0.11;
      } else {
        hurt = 1;
        trauma = Math.max(trauma, 0.8);
      }
    },

    // A small step up inside a realm.
    breakthrough() {
      sound.play('rise');
      for (let i = 0; i < 6; i += 1) absorb({ size: 0.9, delay: i * 0.07 });
      const [c, seed] = [colors(), Math.floor(random() * 1e6)];
      play({ delay: 0.5, length: 0.6, depth: 0, draw: (part) => at(ctx, ...BELLY, () => drawParry(ctx, { part, x: 0, y: 0, colors: c, seed }), { scale: 2.2 }) });
    },

    // The special attack. land() runs when the last sword hits.
    swordRain(land) {
      const [c, which, seed] = [colors(), realm, Math.floor(random() * 1e6)];
      castUntil = clock.game + RAIN * 0.9;
      const paintSword = (context, { glow }) => drawSword(context, { realm: which, glow });
      const count = 10 + which * 3;
      play({ length: RAIN, draw: (part) => drawSwordRain(ctx, { part, to: ENEMY, colors: c, seed, count, drawSword: paintSword }) });
      sound.play('rain');
      for (const part of swordRainHits(count)) {
        after(RAIN * part, () => {
          if (enemy) enemy.hurt = Math.max(enemy.hurt, 0.45);
          sound.play('cut', { gain: 0.6, pan: random() - 0.5 });
        });
      }
      after(RAIN * 0.86, () => {
        hitAt(ENEMY, 1);
        sound.play('rain-end');
        trauma = 1;
        land();
      });
    },

    // The boss breaks apart in slow motion. done() runs when it is gone.
    bossFalls(done) {
      [warning, enemy.rageGoal, enemy.hurt, enemy.isOpen] = [null, 1, 1, 0];
      trauma = 1;
      if (!isStill) [stopped, slowed] = [0.2, 0.9];
      sound.play('fall');
      hitAt(ENEMY, 1, 0.5);
      hitAt(ENEMY, 1, -0.7);
      play({ length: 0.8, draw: (part) => enemy && ([enemy.leaving, enemy.hurt] = [easeInOut(part), 0.7 - part * 0.5]), end: () => (enemy = null) });
      after(0.2, bossRemains);
      after(1.5, done);
    },

    // The boss turns away after it has won.
    bossLeaves(done) {
      warning = null;
      sound.play('lose');
      play({ length: 0.9, draw: (part) => enemy && (enemy.leaving = easeInOut(part)), end: () => ((enemy = null), done()) });
    },

    ascend(done) {
      const [c, next, to] = [colors(), PLACES[realm + 1], realm + 1];
      scene(to);
      ascension = { part: 0, to };
      sound.play('ascend');
      after(ASCENSION * NEW_PLACE, () => sound.play('ascend-open'));
      play({
        length: ASCENSION,
        draw: (part) => {
          ascension.part = part;
          rise = easeInOut((part - 0.12) / 0.26) * (1 - easeInOut((part - 0.84) / 0.16));
          drawAscension(ctx, { part, colors: c, next, width: WIDTH, height: HEIGHT });
        },
        end: () => {
          [realm, rise, ascension] = [to, 0, null];
          swordsBackAt.clear();
          done();
        },
      });
      for (const [share, seed] of [[0.1, 1], [0.2, 2], [0.29, 3]]) {
        after(ASCENSION * share, () => {
          sound.play('thunder', { gain: 0.6 + seed * 0.13, pan: (seed - 2) * 0.35 });
          play({ length: 0.35, real: true, draw: (part) => drawLightning(ctx, { part, from: [190 + (seed - 2) * 70, -10], to: BELLY, colors: c, seed, power: 0.7 + seed * 0.1 }) });
          trauma = Math.max(trauma, 0.4 + seed * 0.1);
        });
      }
    },

    // Moves everything on by `seconds` of real time and paints one picture.
    tick(seconds) {
      clock.real += seconds;
      const pace = stopped > 0 ? 0 : slowed > 0 ? 0.25 : 1;
      stopped = Math.max(stopped - seconds, 0);
      if (pace > 0) slowed = Math.max(slowed - seconds, 0);
      const step = seconds * pace;
      clock.game += step;

      const isOver = ({ start, length, clock: which }) => clock[which] >= start + length;
      const over = moments.filter(isOver);
      moments = moments.filter((moment) => !isOver(moment));
      for (const { draw: paint, end } of over) {
        paint?.(1);
        end?.();
      }

      energy += (energyGoal - energy) * Math.min(seconds * 1.6, 1);
      cast += ((clock.game < castUntil ? 1 : 0) - cast) * Math.min(step * 14, 1);
      hurt = Math.max(hurt - step / 0.6, 0);
      trauma = Math.max(trauma - seconds * 2.5, 0);
      dim += ((enemy?.type === 'boss' ? 1 : 0) - dim) * Math.min(seconds * 3, 1);
      if (enemy) {
        life += (lifeGoal - life) * Math.min(step * 12, 1);
        enemy.hurt = Math.max(enemy.hurt - step / HURT[enemy.type], 0);
        enemy.rage += (enemy.rageGoal - enemy.rage) * Math.min(step * 3, 1);
        if (!warning) enemy.windup = Math.max(enemy.windup - step / LUNGE_IS_OVER, 0);
      }
      draw();
      return step;
    },
  };
}
