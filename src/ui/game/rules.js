// The rules of the cultivation game. Everything grows from the tokens that Claude Code has used
// anyway. The game itself never uses any.

// Every request is one 靈石. The better the model and the higher its effort, the more 靈力 (power) each of
// its tokens holds. The power of all stones together is the cultivation.
const MODELS = { haiku: 1, sonnet: 2, opus: 4, fable: 8, mythos: 8 }; // what a token is worth: every better family doubles it
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']; // the highest doubles that

// from: the worth at which a grade starts      worth: everything that occurs in it      model: what it usually comes from
export const GRADES = [
  { name: '下品', from: 0, model: 'Haiku', worth: '1–2.5 倍' },
  { name: '中品', from: 3, model: 'Sonnet', worth: '3–5 倍' },
  { name: '上品', from: 6, model: 'Opus', worth: '6–10 倍' },
  { name: '極品', from: 12, model: 'Fable', worth: '12–16 倍' },
];

// shine: 0..1, how high the effort was. Unknown models count like Sonnet, an unknown effort like the usual one.
export function stoneOf({ model, effort }) {
  const family = Object.keys(MODELS).find((name) => model.includes(name)) ?? 'sonnet';
  const shine = EFFORTS.indexOf(EFFORTS.includes(effort) ? effort : 'high') / (EFFORTS.length - 1);
  const worth = MODELS[family] * (1 + shine);
  return { grade: GRADES.findLastIndex(({ from }) => worth >= from), shine, worth };
}

export const powerOf = (usage) => Math.round(usage.tokens * stoneOf(usage).worth);
export const totalPower = (kinds) => kinds.reduce((sum, kind) => sum + powerOf(kind), 0);

/* What has been collected so far, by model and effort: { all, today, live }
   Every half a minute everything is added up anew: `all`, and `today` as a part of it. In between comes only
   today's usage, every second: `live`. */

export function fullUpdate(known, { updatedAt, periods: { all, today } }) {
  if (known?.at === updatedAt) return known; // shown again for another reason; `live` may be newer by now
  return { at: updatedAt, day: today.from, all: all.kinds, today: today.kinds, live: today.kinds };
}

export function liveUpdate(known, { from, kinds }) {
  if (from === known.day) return { ...known, live: kinds };
  return { day: from, at: known.at, all: soFar(known), today: kinds, live: kinds }; // midnight. Usage of the new day was dated ahead.
}

export function soFar({ all, today, live }) {
  const kinds = new Map();
  const count = (list, sign) => {
    for (const { requests, tokens, ...kind } of list) {
      const key = `${kind.model} ${kind.effort}`;
      const sum = kinds.get(key) ?? { requests: 0, tokens: 0 };
      kinds.set(key, { ...kind, requests: sum.requests + sign * requests, tokens: sum.tokens + sign * tokens });
    }
  };
  count(all, 1);
  count(live, 1);
  count(today, -1);
  return [...kinds.values()];
}

// `at`: the power that fills the realm before it, so that its boss can be fought.
// `act`: what the step up to it is called. `rise`: what happens to the cultivator then. `swords`: how many fly around, and
// the name of their formation.
export const REALMS = [
  { name: '練氣', at: 0, swords: 1 },
  { name: '築基', at: 5e7, act: '築基', rise: '聚氣化液', swords: 2, formation: '兩儀' },
  { name: '金丹', at: 5e8, act: '結丹', rise: '凝液成丹', swords: 3, formation: '三才' },
  { name: '元嬰', at: 2.5e9, act: '結嬰', rise: '碎丹成嬰', swords: 5, formation: '五行' },
  { name: '化神', at: 1e10, act: '化神', rise: '元神出竅', swords: 7, formation: '七星' },
  { name: '煉虛', at: 3e10, act: '煉虛', rise: '煉神還虛', swords: 9, formation: '九宮' },
  { name: '合體', at: 1e11, act: '合體', rise: '天人合一', swords: 12, formation: '十二辰' },
  { name: '大乘', at: 2.5e11, act: '進階大乘', rise: '大道將成', swords: 24, formation: '二十四節氣' },
  { name: '渡劫', at: 6e11, act: '渡劫', rise: '天劫將至', swords: 28, formation: '二十八宿' },
  { name: '真仙', at: 2e12, act: '飛升', rise: '羽化飛升', swords: 36, formation: '天罡' },
];

const STAGES = ['初期', '中期', '後期'];
const LAYERS = [...'一二三四五六七八九'].map((n) => `${n}層`); // 練氣 is counted in layers
export const GATES = ['尾閭', '夾脊', '玉枕']; // 三關 on the back, from the waist to the head
export const MONSTER_LIFE = 5e6; // power per kill
export const TAP_DAMAGE = 125_000;

// Power per minute at which the energy gets stronger, and what that is called.
const SPEED_STEPS = [1, 2.5e6, 1e7, 2.5e7, 5e7];
export const SPEEDS = ['調息', '吐納', '周天', '聚靈', '奔湧', '灌頂'];
export const speedStep = (powerPerMinute) => SPEED_STEPS.filter((from) => powerPerMinute >= from).length;

// What to show for `power` in total. `saved` holds the realm that was reached and the damage done by hand.
export function progress(power, { realm, taps }) {
  const next = REALMS[realm + 1];
  const { name, at } = REALMS[realm];
  const share = next ? Math.min(Math.max((power - at) / (next.at - at), 0), 1) : 1;
  const damage = power + taps * TAP_DAMAGE;
  const steps = realm ? STAGES : LAYERS;
  return {
    realm,
    name,
    stage: share === 1 ? '圓滿' : steps[Math.floor(share * steps.length)],
    gates: Math.floor(share * GATES.length) + 1, // how many of them are open; one more at 圓滿: the crown
    share,
    missing: next ? Math.max(next.at - power, 0) : 0,
    canFight: Boolean(next) && share === 1,
    attack: Math.floor(damage / MONSTER_LIFE),
    monster: Math.floor(damage / MONSTER_LIFE), // which one, counted from the first
    life: 1 - (damage % MONSTER_LIFE) / MONSTER_LIFE,
  };
}

/* The fight against the boss that guards the next realm */

export const GUARDS = 5; // hits the player can take
const TAP_EVERY = 0.15; // seconds
const FIRST_WARNING = 2.4;

// Shares of the boss's life. Waiting alone is not enough: the boss lands five hits long before.
const DAMAGE = { sword: 0.012, tap: 0.014, weak: 0.026, counter: 0.05, finale: 0.22 };
const SWORD_EVERY = 0.9;
const FOCUS = { tap: 0.02, weak: 0.035, counter: 0.16, hurt: -0.1 };
const STONE_FOCUS = [0.03, 0.04, 0.06, 0.09]; // by grade

// attack: from progress(). Kills beyond the ones the realm needs make every strike stronger, up to double.
// Every lost try makes the next one easier as well.
export function startFight(realm, attack, lostTries = 0) {
  const { at } = REALMS[realm + 1];
  return {
    realm,
    life: 1,
    points: at, // the boss's life in numbers, for showing damage
    power: Math.min(Math.max(attack / (at / MONSTER_LIFE), 1), 2) * (1 + lostTries * 0.2),
    guards: GUARDS,
    focus: 0, // 1 allows the special attack
    time: 0,
    nextSword: 1,
    nextTap: 0,
    warning: null, // { place, from, until }: the boss is about to strike at a place
    nextWarning: FIRST_WARNING,
    result: null, // 'won' or 'lost'
  };
}

// Later bosses strike more often and leave less time to react.
const pauseBetween = (fight) => 3.1 - fight.realm * 0.13 - (fight.life < 0.35 ? 0.4 : 0);
const reactionTime = (fight) => 1.5 - fight.realm * 0.06;

function strike(fight, kind) {
  const share = DAMAGE[kind] * fight.power;
  fight.life = Math.max(fight.life - share, 0);
  fight.focus = Math.min(Math.max(fight.focus + (FOCUS[kind] ?? 0), 0), 1);
  if (fight.life === 0) fight.result = 'won';
  return { type: kind, damage: Math.round(share * fight.points) };
}

// Moves the fight on by `seconds` and returns what happened. random: 0..1, chooses the place of the next strike.
export function stepFight(fight, seconds, random = Math.random) {
  const events = [];
  if (fight.result) return events;
  fight.time += seconds;
  if (fight.time >= fight.nextSword) {
    fight.nextSword += SWORD_EVERY;
    events.push(strike(fight, 'sword'));
  }
  if (!fight.result && fight.warning && fight.time >= fight.warning.until) {
    events.push({ type: 'hurt', place: fight.warning.place });
    fight.warning = null;
    fight.guards -= 1;
    fight.focus = Math.max(fight.focus + FOCUS.hurt, 0);
    if (fight.guards === 0) fight.result = 'lost';
  }
  if (!fight.result && !fight.warning && fight.time >= fight.nextWarning) {
    const until = fight.time + reactionTime(fight);
    fight.warning = { place: Math.floor(random() * 4), from: fight.time, until };
    fight.nextWarning = until + pauseBetween(fight);
    events.push({ type: 'warning', place: fight.warning.place });
  }
  return events;
}

// The player taps: on the warning, on the boss's weak spot, or anywhere else. Returns what happened or null.
export function tapFight(fight, target) {
  if (fight.result || fight.time < fight.nextTap) return null;
  fight.nextTap = fight.time + TAP_EVERY;
  if (target === 'warning' && fight.warning) {
    const { place } = fight.warning;
    fight.warning = null;
    return { ...strike(fight, 'counter'), place };
  }
  return strike(fight, target === 'weak' ? 'weak' : 'tap');
}

// Stones that arrive during the fight bring the special attack closer.
export function gather(fight, grade = 0) {
  fight.focus = Math.min(fight.focus + STONE_FOCUS[grade], 1);
}

export function finale(fight) {
  if (fight.result || fight.focus < 1) return null;
  fight.focus = 0;
  return strike(fight, 'finale');
}
