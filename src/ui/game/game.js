// The cultivation game: a second page of the panel. It only shows tokens that Claude Code has used
// anyway, read from the files on this computer. It asks nobody for anything and uses no tokens.
import { fullCount, shortCount } from '../format.js';
import { SILENT } from '../sound.js';
import { loadMonster, loadRealm, releaseArt } from './art.js';
import { BOSSES } from './bosses.js';
import { layer } from './paint.js';
import { PLACES } from './places.js';
import {
  finale,
  fullUpdate,
  gather,
  GATES,
  GRADES,
  GUARDS,
  liveUpdate,
  MONSTER_LIFE,
  powerOf,
  progress,
  REALMS,
  soFar,
  SPEEDS,
  speedStep,
  startFight,
  stepFight,
  stoneOf,
  TAP_DAMAGE,
  tapFight,
  totalPower,
} from './rules.js';
import { createStage, DANGER } from './stage.js';
import { forgetScenes } from './scene.js';
import { drawStone, loadStones, releaseStones, STONES } from './stones.js';

const NEW_GAME = { realm: 0, taps: 0, seenAt: 0, seenPower: 0 };
const AWAY_MS = 10 * 60_000; // after this long, coming back is worth a summary
const JUST_NOW_MS = 5_000;
const AT_ONCE = 5; // stones in one volley
const REACH = { danger: 44, core: 34 }; // px around the middle that still count as a hit
const SAVE_EVERY_MS = 20_000;
const ICON = 44; // px
const NUMBERS_AT = [[190, 178], [112, 151], [268, 151], [135, 124], [245, 124]]; // so that the numbers of one volley stay readable

const MARKUP = `
  <canvas aria-hidden="true"></canvas>
  <div class="game-top">
    <button class="icon-button" id="close-game" aria-label="返回用量" title="返回用量"><svg aria-hidden="true"><use href="#back"/></svg></button>
    <div class="game-realm"><strong></strong><span></span></div>
    <div class="game-flow"><strong></strong><span></span></div>
    <button class="icon-button" id="sound-game"><svg aria-hidden="true"><use/></svg></button>
    <button class="icon-button" id="pin-game" aria-pressed="false" aria-label="釘住面板" title="釘住：切到別的視窗也不會關"><svg aria-hidden="true"><use href="#pin"/></svg></button>
  </div>
  <button class="game-stone" id="open-stones" title="靈石品階" hidden><span><strong></strong><small></small></span><canvas></canvas></button>
  <div class="game-boss" hidden><strong></strong><span></span><div class="game-life"><i></i></div></div>
  <div class="game-title" aria-live="polite"><strong></strong><span></span></div>
  <div class="game-card" hidden><h2></h2><div class="game-stones"></div><p></p><div class="game-buttons"></div></div>
  <div class="game-say" role="status"></div>
  <div class="game-bottom">
    <div class="game-count"><span></span><strong></strong></div>
    <div class="game-side"><span></span><strong></strong></div>
    <button class="game-act" id="game-act" hidden><i></i><b></b><small></small></button>
    <div class="game-bar"><i></i></div>
  </div>`;

function timeAway(ms) {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return `${minutes} 分鐘`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours} 小時` : `${Math.floor(hours / 24)} 天`;
}

// A small still picture of a 靈石.
function stoneIcon({ grade, shine }) {
  const { canvas, ctx } = layer(ICON, ICON);
  ctx.translate(ICON / 2, ICON / 2);
  loadStones().then(() => drawStone(ctx, { grade, shine }));
  return canvas;
}

const sum = (numbers) => numbers.reduce((a, b) => a + b, 0);

// Several stones as one: the best of them, with the power of all.
const merge = (stones) => ({
  ...stones.reduce((best, stone) => ((stone.worth ?? 0) > (best.worth ?? 0) ? stone : best)),
  power: sum(stones.map(({ power }) => power)),
});

// save(game) keeps the game, pin(isOn) keeps the panel open while other windows are used, setLoudness(name)
// is for its sounds, close() goes back to the usage page.
export function createGame({ save, watch, pin, sound = SILENT, setLoudness, close }) {
  const node = document.createElement('section');
  node.id = 'game';
  node.hidden = true;
  node.tabIndex = -1; // takes the keyboard while playing
  node.innerHTML = MARKUP;
  const find = (selector) => node.querySelector(selector);
  const parts = Object.fromEntries(
    ['realm', 'flow', 'stone', 'boss', 'life', 'title', 'card', 'say', 'count', 'side', 'act', 'bar'].map((name) => [name, find(`.game-${name}`)]),
  );
  const canvas = find('canvas');
  const stage = createStage(canvas, sound);

  let game = null; // what is saved
  let known = null; // what was collected so far, see rules.js
  let total = 0; // its power
  let absorbed = 0; // the part of it that has arrived in the picture
  let counted = 0; // what the counter shows, on its way to `absorbed`
  let played = new Set(); // requests whose stones were already sent on their way
  let waiting = []; // stones that still have to be played: { power, grade, ... }, without a grade when they came some other way
  let flying = 0;
  let speed = 0; // power in the last minute
  let openedAt = 0;
  let savedAt = 0;
  let mode = 'closed'; // closed, card, calm, gather, entry, fight, rain, over
  let fight = null;
  let bossLife = 1; // as shown: the swords of the special attack have to land first
  let lostTries = 0;
  let hasBlocked = false; // knows how to block
  let numbers = 0;
  let hasWon = false; // the boss is beaten, but the promotion is still being shown
  let timer = null;
  let frame = null;
  let last = 0;
  let sayTimer = null;
  let titleTimer = null;
  let releaseTimer = null;

  const now = () => progress(absorbed, game);
  let prepared = -1; // the realm whose boss is ready to be drawn
  function prepareBoss() {
    if (prepared === game.realm || !now().canFight) return;
    prepared = game.realm;
    setTimeout(() => {
      stage.prepare(prepared);
      loadMonster(kindAt(now().monster, prepared + 1)); // the one that waits after the promotion
    }, 400);
  }
  const setText = (element, text) => element.textContent === text || (element.textContent = text);

  // A short jump of a number that has just changed.
  function pulse(element) {
    if (!isStill) element.animate([{ transform: 'scale(1.3)', filter: 'brightness(1.8)' }, {}], { duration: 420, easing: 'ease-out' });
  }

  function hush() {
    clearTimeout(sayTimer);
    parts.say.classList.remove('is-on');
  }

  function say(text, seconds = 3.2) {
    clearTimeout(sayTimer);
    setText(parts.say, text);
    parts.say.classList.add('is-on');
    sayTimer = setTimeout(() => parts.say.classList.remove('is-on'), seconds * 1000);
  }

  function title(text, small, seconds = 2.4, isHigh = false) {
    clearTimeout(titleTimer);
    const [strong, span] = parts.title.children;
    setText(strong, text);
    setText(span, small);
    parts.title.classList.remove('is-on');
    parts.title.classList.toggle('is-high', isHigh);
    void parts.title.offsetWidth; // starts the animation again
    parts.title.classList.add('is-on');
    titleTimer = setTimeout(() => parts.title.classList.remove('is-on'), seconds * 1000);
  }

  function card(heading, text, buttons, stones = []) {
    mode = 'card';
    parts.card.querySelector('.game-stones').replaceChildren(...stones);
    setText(parts.card.querySelector('h2'), heading);
    setText(parts.card.querySelector('p'), text);
    const row = parts.card.querySelector('.game-buttons');
    row.replaceChildren(
      ...buttons.map(([label, run]) => {
        const button = document.createElement('button');
        button.textContent = label;
        button.addEventListener('click', () => {
          parts.card.hidden = true;
          node.focus({ preventScroll: true });
          mode = 'calm';
          run?.();
        });
        return button;
      }),
    );
    parts.card.hidden = false;
    row.firstElementChild.focus({ preventScroll: true });
  }

  function keep() {
    savedAt = Date.now();
    Object.assign(game, { seenAt: savedAt, seenPower: absorbed });
    save({ ...game });
  }

  // Mostly the monster of this realm, now and then one of an earlier realm.
  const kindAt = (index, realm = game.realm) => (index % 3 === 2 ? (index * 7) % (realm + 1) : realm);
  const kind = (index) => {
    for (const near of [index, index + 1]) loadMonster(kindAt(near)); // so that the picture of the next one is there in time
    return kindAt(index);
  };

  /* 靈石 */

  // The stone that arrived last, in words.
  function showStone({ label, effort, grade, shine, worth }) {
    const [text, icon] = parts.stone.children;
    setText(text.firstElementChild, `${GRADES[grade].name}靈石・${worth} 倍`);
    setText(text.lastElementChild, [label, effort].filter(Boolean).join('・'));
    parts.stone.style.setProperty('--stone', STONES[grade].qi);
    const look = `${grade} ${shine}`;
    if (parts.stone.dataset.look !== look) icon.replaceWith(stoneIcon({ grade, shine }));
    parts.stone.dataset.look = look;
    parts.stone.hidden = false;
  }

  // One column per grade. counts: how many of them were collected so far.
  const stoneTable = (counts) =>
    GRADES.map(({ name, model, worth }, grade) => {
      const column = document.createElement('div');
      const lines = [['strong', name], ['span', model], ['span', worth], counts && ['span', `${fullCount(counts[grade])} 顆`]];
      column.append(
        stoneIcon({ grade, shine: 1 }),
        ...lines.filter(Boolean).map(([tag, text]) => Object.assign(document.createElement(tag), { textContent: text })),
      );
      return column;
    });

  function explainStones() {
    if (mode !== 'calm') return;
    const counts = GRADES.map((_, grade) => sum(soFar(known).filter((kind) => stoneOf(kind).grade === grade).map(({ requests }) => requests)));
    card(
      '靈石',
      '靈力 = token × 倍數。effort 越高，倍數越大；\nlow 和 medium 會降一品，最低是下品。',
      [['知道了']],
      stoneTable(counts),
    );
  }

  // Stones in the proportion in which they were collected, the most precious last.
  function sampleStones(count) {
    const stones = soFar(known).map((kind) => ({ ...kind, ...stoneOf(kind) })).sort((a, b) => a.worth - b.worth);
    const all = sum(stones.map(({ requests }) => requests));
    return Array.from({ length: count }, (_, i) => {
      let passed = 0;
      return stones.find(({ requests }) => (passed += requests) > (all * (i + 0.5)) / count);
    });
  }

  // Everything that arrived until now, for example while the panel was closed.
  function catchUp(power) {
    mode = 'gather';
    stage.swordRain(() => {
      mode = 'calm';
      land({ power }, 'final');
    });
    sampleStones(12).forEach((stone, i) => stage.absorbStone({ size: 1, stone, delay: i * 0.1, done: () => showStone(stone) }));
  }

  function showGain(kills) {
    sound.play('gain', { delay: 0.1 });
    stage.number(`+${fullCount(kills)} 攻擊`, 'gain', [318, 458], { delay: 0.1 });
    pulse(parts.side.lastElementChild);
  }

  // Never more than there really was, also when a request was already part of the total.
  const absorb = (power) => (absorbed = Math.min(absorbed + power, Math.max(total, absorbed)));

  function land({ power, grade }, look = power >= MONSTER_LIFE ? 'strong' : 'normal') {
    if (mode === 'card') return void waiting.unshift({ power, grade }); // once more when it can be seen
    const before = now();
    absorb(power);
    if (mode !== 'calm') return; // the boss has come in the meantime
    const after = now();
    const isMany = look === 'final';
    if (isMany) stage.number(`+${shortCount(power)}`, look, [190, 190]);
    else stage.number(shortCount(power), look, NUMBERS_AT[numbers++ % NUMBERS_AT.length], { grade });
    const kills = after.monster - before.monster;
    if (kills > 0) {
      stage.kill(kind(after.monster));
      showGain(kills);
    }
    if (after.stage !== before.stage) {
      // Waits until the number has faded, both stand at the same place.
      stage.after(isMany ? 1.5 : 0.6, () => {
        if (mode !== 'calm') return;
        const gate = after.gates > before.gates ? `・${GATES[after.gates - 1]}關開` : '';
        title(after.stage, after.canFight ? `可以${REALMS[after.realm + 1].act}` : after.name + gate, 1.8);
        stage.breakthrough();
      });
    }
  }

  function playWaiting() {
    if (!waiting.length || flying > 0) return;
    numbers = 0;
    const volley = waiting.splice(0, waiting.length > 2 ? AT_ONCE : 1);
    if (waiting.length > 10) volley.push(merge([volley.pop(), ...waiting.splice(0)]));
    flying = volley.length;
    const best = merge(volley);
    if (best.worth) {
      showStone(best);
      pulse(parts.stone.lastElementChild);
    }
    volley.forEach((stone, i) => {
      const { power, grade } = stone;
      const size = Math.min(Math.max(Math.log10(power / 5e4) / 2.4, 0.1), 1);
      const arrive = () => {
        if (fight) {
          gather(fight, grade);
          absorb(power);
          flying -= 1;
          return;
        }
        stage.strike({
          power: size,
          grade,
          hit: () => {
            flying -= 1;
            land(stone);
          },
        });
      };
      const way = { size, delay: i * 0.09, done: arrive };
      if (stone.worth) stage.absorbStone({ ...way, stone });
      else stage.absorb(way);
    });
  }

  /* The boss */

  function startBoss() {
    const boss = BOSSES[game.realm];
    mode = 'entry';
    stage.boss();
    hush();
    title(boss.name, boss.title, 1.5);
    stage.after(1.7, () => {
      fight = startFight(game.realm, now().attack, lostTries);
      mode = 'fight';
      say(lostTries ? '這次出手更重' : '點發光的弱點', 2.2);
    });
  }

  function promote() {
    hasWon = false;
    lostTries = 0;
    game.realm += 1;
    keep();
  }

  function win() {
    mode = 'over';
    hasWon = true;
    stage.fight({ warning: null, rage: 1, isOpen: 0 });
    stage.after(0.3, () =>
      stage.bossFalls(() => {
        fight = null;
        const next = REALMS[game.realm + 1];
        stage.after(2, () => title(next.name, `${next.rise}・${PLACES[game.realm + 1].name}`, 2.3, true));
        stage.ascend(() => {
          promote();
          stage.monster(kind(now().monster));
          mode = 'calm';
          const { formation, swords } = REALMS[game.realm];
          say(`${formation}劍陣・飛劍 ${swords} 把`);
        });
      }),
    );
  }

  function lose() {
    mode = 'over';
    lostTries += 1;
    hush();
    stage.bossLeaves(() => {
      fight = null;
      stage.monster(kind(now().monster));
      card('差一點', '根基未損，修為一點都沒少。\n下一次出手會更重。', [['再戰', startBoss], ['先修煉']]);
    });
  }

  function special() {
    const event = finale(fight);
    if (!event) return;
    mode = 'rain';
    stage.fight({ warning: null, rage: 0, isOpen: 0 });
    fight.warning = null;
    say('萬劍齊發', 2);
    stage.swordRain(() => {
      bossLife = fight.life;
      stage.number(shortCount(event.damage), 'final', [190, 180]);
      stage.after(0.5, () => (mode = 'fight'));
    });
  }

  function stepBoss(seconds) {
    for (const { type, damage, place } of stepFight(fight, seconds)) {
      if (type === 'sword') stage.strike({ power: 0.35, hit: ([x, y]) => stage.number(shortCount(damage), 'normal', [x, y - 30]) });
      if (type === 'hurt') {
        stage.bossStrikes(place, false);
        pulse(parts.count.firstElementChild);
        if (fight.guards === 1) say('最後一層護體', 1.6);
      }
      if (type === 'warning' && !hasBlocked) say('點「！」反擊', 1.6);
    }
    const { warning, life, time } = fight;
    stage.fight({
      warning: warning && { place: warning.place, part: (time - warning.from) / (warning.until - warning.from) },
      rage: life < 0.35 ? 1 : 0,
      isOpen: Math.min(time / 0.6, 1),
    });
    if (fight.result === 'won') win();
    if (fight.result === 'lost') lose();
  }

  /* The player */

  const isNear = ([x, y], [a, b], reach) => Math.hypot(x - a, y - b) <= reach;

  function tap(place) {
    if (mode === 'calm') {
      if (!isNear(place, stage.enemyAt, 80)) return;
      const before = now().monster;
      game.taps += 1;
      stage.slash(place, 0.25);
      stage.number(shortCount(TAP_DAMAGE), 'normal', [place[0], place[1] - 24]);
      hush();
      if (now().monster > before) {
        stage.kill(kind(now().monster));
        showGain(1);
      }
    } else if (mode === 'fight') {
      const danger = fight.warning && DANGER[fight.warning.place];
      const target = danger && isNear(place, danger, REACH.danger) ? 'warning' : isNear(place, stage.currentCore(), REACH.core) ? 'weak' : 'boss';
      const event = tapFight(fight, target);
      if (!event) return;
      if (event.type === 'counter') {
        stage.bossStrikes(event.place, true);
        hasBlocked = true;
        hush();
      }
      if (event.type !== 'counter') stage.slash(place, event.type === 'weak' ? 0.8 : 0.2);
      const at = event.type === 'counter' ? [190, 200] : [place[0], place[1] - 24];
      stage.number(shortCount(event.damage), event.type === 'tap' ? 'normal' : 'strong', at);
    }
  }

  const placeOf = ({ clientX, clientY }) => {
    const box = canvas.getBoundingClientRect();
    return [((clientX - box.left) * 380) / box.width, ((clientY - box.top) * 548) / box.height];
  };
  canvas.addEventListener('pointerdown', (event) => tap(placeOf(event)));
  canvas.addEventListener('pointermove', (event) => {
    const canHit = mode === 'fight' || (mode === 'calm' && isNear(placeOf(event), stage.enemyAt, 80));
    canvas.style.cursor = canHit ? 'pointer' : '';
  });
  // The space bar does the most useful thing: block, else hit the weak spot.
  node.addEventListener('keydown', (event) => {
    if (event.key !== ' ' || event.target.closest('button') || event.repeat) return;
    event.preventDefault();
    if (mode === 'fight') tap(fight.warning ? DANGER[fight.warning.place] : stage.currentCore());
    else tap(stage.enemyAt);
  });
  // Escape closes a card before it closes the game.
  node.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || mode !== 'card' || !game.seenPower) return;
    event.stopPropagation();
    parts.card.querySelector('.game-buttons').lastElementChild.click();
  });
  parts.act.addEventListener('click', () => {
    if (mode === 'fight') special();
    else if (mode === 'calm' && now().canFight) startBoss();
    node.focus({ preventScroll: true });
  });
  find('#close-game').addEventListener('click', close);
  parts.stone.addEventListener('click', explainStones);

  // The panel can also be pinned by dragging it somewhere.
  let isPinned = false;
  function showPin(isOn, isOpen) {
    if (isOn === isPinned) return;
    isPinned = isOn;
    find('#pin-game').setAttribute('aria-pressed', String(isOn));
    if (isOpen && mode !== 'closed') say(isOn ? '已釘住，切到別的視窗也看得到' : '已取消釘住', 2.4);
  }
  find('#pin-game').addEventListener('click', () => {
    pin(!isPinned);
    node.focus({ preventScroll: true });
  });

  let loudness = null;
  let lastLoudness = 'medium'; // comes back when the sounds are turned on again
  function showLoudness(name) {
    if (name === loudness) return;
    loudness = name;
    if (name !== 'off') lastLoudness = name;
    const label = name === 'off' ? '打開音效' : '關掉音效';
    const button = find('#sound-game');
    button.title = label;
    button.setAttribute('aria-label', label);
    button.querySelector('use').setAttribute('href', name === 'off' ? '#silent' : '#sound');
  }
  find('#sound-game').addEventListener('click', () => {
    setLoudness(loudness === 'off' ? lastLoudness : 'off');
    node.focus({ preventScroll: true });
  });
  node.addEventListener('click', (event) => event.target.closest('button') && sound.play('tick'));

  /* Texts and numbers around the picture */

  function showNumbers(seconds) {
    const state = now();
    const inFight = Boolean(fight) || mode === 'entry';
    counted = isStill ? absorbed : counted + (absorbed - counted) * Math.min(seconds * 8, 1);
    if (Math.abs(absorbed - counted) < 1000) counted = absorbed; // nobody sees the last digits roll
    stage.setLife(state.life);
    stage.setGates(state.gates);

    const [name, step] = parts.realm.children;
    setText(name, state.name);
    setText(step, `${state.stage}・${PLACES[state.realm].name}`);
    const [flow, perMinute] = parts.flow.children;
    const isShower = mode === 'gather';
    setText(flow, isShower ? SPEEDS.at(-1) : SPEEDS[speedStep(speed)]);
    setText(perMinute, isShower ? '靈石湧入' : speed > 0 ? `每分鐘 ${shortCount(speed)}` : '等待靈石');
    parts.stone.classList.toggle('is-away', inFight || mode === 'over');
    parts.stone.classList.toggle('is-idle', speed === 0 && !isShower);

    parts.boss.hidden = !fight;
    if (fight) {
      if (mode !== 'rain') bossLife = fight.life;
      const boss = BOSSES[game.realm];
      const [bossName, share] = parts.boss.children;
      setText(bossName, boss.name);
      setText(share, `${Math.ceil(bossLife * 100)}%`);
      parts.life.firstElementChild.style.transform = `scaleX(${bossLife})`;
    }

    const [label, count] = parts.count.children;
    const guards = fight?.guards ?? GUARDS;
    setText(label, inFight ? `護體 ${'◆'.repeat(guards)}${'◇'.repeat(GUARDS - guards)}` : '修為');
    label.classList.toggle('is-guard', inFight);
    setText(count, fullCount(Math.round(counted)));
    const canAct = (inFight && mode !== 'over') || (state.canFight && mode === 'calm');
    parts.act.hidden = !canAct;
    parts.side.hidden = canAct;
    if (canAct) {
      const [gauge, text, small] = parts.act.children;
      const share = inFight ? (fight?.focus ?? 0) : 1;
      gauge.style.transform = `scaleX(${share})`;
      parts.act.classList.toggle('is-ready', share === 1);
      parts.act.disabled = share < 1;
      setText(text, inFight ? '萬劍齊發' : REALMS[state.realm + 1].act);
      setText(small, inFight ? (share === 1 ? '可以出手' : '蓄力中') : `迎戰${BOSSES[state.realm].name}`);
    } else {
      const [missing, attack] = parts.side.children;
      setText(missing, state.canFight ? '修為圓滿' : REALMS[state.realm + 1] ? `距${REALMS[state.realm + 1].name} ${shortCount(state.missing)}` : '仙路方啟');
      setText(attack, `攻擊 ${fullCount(state.attack)}`);
    }
    parts.bar.firstElementChild.style.transform = `scaleX(${state.share})`;
    node.dataset.realm = String(state.realm);
  }

  let isStill = false;

  function step(seconds) {
    const passed = stage.tick(seconds);
    if (mode === 'fight') stepBoss(passed);
    if (mode === 'calm' || mode === 'fight') playWaiting();
    if (mode === 'calm' && !waiting.length && !flying && total !== absorbed) {
      const [before, after] = [now(), progress(total, game)];
      const isWorthShowing = total > absorbed && (after.monster !== before.monster || after.stage !== before.stage);
      if (isWorthShowing) waiting.push({ power: total - absorbed });
      else absorbed = total;
    }
    showNumbers(seconds);
    if (mode !== 'card' && Date.now() - savedAt > SAVE_EVERY_MS) keep(); // the first card has to be read first
    if (mode === 'calm') prepareBoss();
  }

  // Draws more often while something happens. A closed or hidden panel draws nothing at all.
  function loop(time) {
    const perSecond = isStill ? 12 : mode !== 'calm' && mode !== 'card' ? 60 : flying || waiting.length || stage.isMoving() ? 50 : speed > 0 ? 30 : 20;
    timer = setTimeout(() => (frame = requestAnimationFrame(loop)), 1000 / perSecond - 6);
    const seconds = Math.min((time - last) / 1000, 0.1);
    last = time;
    step(seconds);
  }

  function begin() {
    openedAt = Date.now();
    played = new Set();
    [waiting, flying, fight, counted, speed] = [[], 0, null, game.seenPower, 0];
    absorbed = game.seenPower;
    parts.card.hidden = true;
    parts.title.classList.remove('is-on');
    hush();
    sound.prepare();
    canvas.classList.add('is-loading'); // it fades in as soon as its pictures are there
    Promise.race([Promise.all([loadStones(), loadRealm(game.realm), loadMonster(kindAt(now().monster))]), new Promise((go) => setTimeout(go, 900))]).finally(() => canvas.classList.remove('is-loading'));
    stage.show(game.realm);
    stage.monster(kind(now().monster));
    mode = 'calm';
    node.focus({ preventScroll: true });
    const usual = (known.today.length ? known.today : known.all).toSorted((a, b) => b.tokens - a.tokens)[0];
    if (usual) showStone({ ...usual, ...stoneOf(usual) });
    const [gained, away] = [total - game.seenPower, openedAt - game.seenAt];
    if (!game.seenPower) {
      card(
        '以 token 修仙',
        'Claude Code 每用 token，就飛來一顆靈石。\n模型越高級、effort 越高，靈力越多。\n靈力填滿境界，打贏 boss 就能晉升。\n這裡只讀已經寫好的紀錄，不會多用 token。',
        [['開始修仙', () => gained > 0 && catchUp(gained)]],
        stoneTable(),
      );
    } else if (gained >= MONSTER_LIFE && away > AWAY_MS) {
      say(`閉關 ${timeAway(away)}，吸收 ${shortCount(gained)} 靈力`, 5);
      catchUp(gained);
    } else if (gained > 0) {
      waiting.push({ power: gained });
    }
    if (game.seenAt && !game.taps && !waiting.length && mode === 'calm') stage.after(4, () => mode === 'calm' && !now().canFight && say('點妖物也能出手'));
  }

  return {
    node,

    update(view, still) {
      isStill = still;
      stage.setStill(still);
      showPin(view.isPinned, view.isOpen);
      showLoudness(view.settings.sound);
      game ??= { ...NEW_GAME, ...view.settings.game };
      if (!view.state?.periods) return;
      const updated = fullUpdate(known, view.state);
      if (updated === known) return;
      known = updated;
      total = totalPower(known.all); // may be less than before, when another computer is no longer counted
    },

    live({ at, today, requests }) {
      if (!known || mode === 'closed') return;
      known = liveUpdate(known, today);
      total = Math.max(total, totalPower(soFar(known)));
      const stones = requests.map((request) => ({ ...request, ...stoneOf(request), power: powerOf(request) }));
      speed = sum(stones.map(({ power }) => power));
      stage.setEnergy(speedStep(speed) / (SPEEDS.length - 1));
      waiting.push(...stones.filter(({ id, ts, power }) => power > 0 && !played.has(id) && ts > openedAt - JUST_NOW_MS && at - ts < 60_000));
      played = new Set(requests.map(({ id }) => id));
    },

    // Only an open game draws and reads new records.
    setOpen(isOpen) {
      const canOpen = isOpen && game && known;
      if (Boolean(canOpen) === (mode !== 'closed')) return;
      watch(Boolean(canOpen));
      clearTimeout(releaseTimer);
      if (canOpen) {
        begin();
        last = performance.now();
        frame = requestAnimationFrame(loop);
      } else {
        clearTimeout(timer);
        cancelAnimationFrame(frame);
        if (hasWon || fight?.result === 'won') promote();
        else if (game.seenAt || mode !== 'card') keep();
        mode = 'closed';
        fight = null;
        releaseTimer = setTimeout(() => {
          forgetScenes();
          releaseArt();
          releaseStones();
        }, 60_000);
      }
    },
  };
}
