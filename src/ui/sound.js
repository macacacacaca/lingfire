// The sounds of the panel, see CREDITS.md. They play only while it is open. A few seconds after the last
// one the audio of the computer rests again, so that an open panel does not keep it busy or awake.
const LOUDNESS = { off: 0, low: 0.5, medium: 1, high: 1.7 };
const REST_AFTER_MS = 3000;
const FORGET_AFTER_MS = 60_000;
const LATE_MS = 250; // a sound that is ready later than this no longer fits to the picture
const VOICES = 12;
const FADE = 0.03; // seconds
const LIMIT = { threshold: -8, knee: 6, ratio: 20, attack: 0.002, release: 0.15 };
const AFTER_LIMIT = 0.61; // the browser makes everything louder by what the limit could take away
const RUN = 0.5; // seconds; stones that follow each other faster than this climb the scale
const HIGHEST = 8; // steps

// again: ms until the same sound may come once more. takes: how many recordings to choose from.
// change: up to how many semitones higher or lower it may be. stays: never cut off to make room.
const SOUNDS = {
  'stone-1': { again: 60 },
  'stone-2': { again: 60 },
  'stone-3': { again: 60 },
  'stone-4': { again: 60 },
  swish: { again: 240, takes: 2, change: 1.5 },
  cut: { again: 55, takes: 3, change: 1 },
  kill: { again: 200, change: 1 },
  gain: { again: 200 },
  rise: { stays: true },
  boss: { stays: true },
  warning: {},
  parry: { change: 0.5 },
  weak: { again: 100, takes: 3, change: 1 },
  hurt: { change: 0.5 },
  rain: { stays: true },
  'rain-end': { stays: true },
  fall: { stays: true },
  burst: { stays: true },
  ascend: { stays: true },
  thunder: { change: 2 },
  'ascend-open': { stays: true },
  lose: { stays: true },
  tick: { again: 40, change: 0.5 },
  enter: {},
  tier: {},
  level: {},
  empty: {},
  refill: {},
};
export const FILES = Object.entries(SOUNDS).flatMap(([name, { takes }]) => (takes ? Array.from({ length: takes }, (_, i) => `${name}-${i + 1}`) : [name]));

// 宮商角徵羽, in semitones. mode: which of the five the melody comes home to. Step 0 is always the same note.
const FIVE = [0, 2, 4, 7, 9];
export function noteOf(step, mode = 0) {
  const place = step + mode;
  return 12 * Math.floor(place / 5) + FIVE[((place % 5) + 5) % 5] - FIVE[mode];
}

const between = (from, to) => from + Math.random() * (to - from);

export const SILENT = { play() {}, stone() {}, prepare() {} };

export function createSound(read = window.app.loop) {
  const loaded = new Map(); // file -> promise of its sound, or of null
  const playedAt = new Map();
  let context = null; // from the first sound on
  let output = null;
  let isOn = false;
  let volume = 0;
  let voices = [];
  let endsAt = 0;
  let timer = null;
  let stoneAt = -Infinity;
  let home = 0; // the step on which single stones play
  let step = 0;

  function load(file) {
    if (!loaded.has(file)) {
      const decode = async () => {
        const data = await read(`sounds/${file}`);
        return data && new OfflineAudioContext(1, 1, 48_000).decodeAudioData(new Uint8Array(data).buffer);
      };
      loaded.set(file, decode().catch(() => null)); // without its file, a moment is silent
    }
    return loaded.get(file);
  }

  function restSoon() {
    clearTimeout(timer);
    timer = setTimeout(() => context?.suspend(), Math.max(endsAt - performance.now(), 0) + REST_AFTER_MS);
  }

  function wake() {
    if (!context) {
      context = new AudioContext();
      output = new GainNode(context, { gain: volume });
      output.connect(new DynamicsCompressorNode(context, LIMIT)).connect(new GainNode(context, { gain: AFTER_LIMIT })).connect(context.destination);
    }
    if (context.state !== 'running') context.resume().catch(() => {});
  }

  function fadeOut({ source, level }) {
    level.gain.setTargetAtTime(0, context.currentTime, FADE);
    source.stop(context.currentTime + FADE * 6);
  }

  function begin(buffer, { gain = 1, pitch = 0, pan = 0, delay = 0, stays = false }) {
    wake();
    const source = new AudioBufferSourceNode(context, { buffer, playbackRate: 2 ** (pitch / 12) });
    const level = new GainNode(context, { gain });
    const voice = { source, level, stays };
    source.connect(level).connect(new StereoPannerNode(context, { pan })).connect(output);
    source.onended = () => (voices = voices.filter((one) => one !== voice));
    const short = voices.filter((one) => !one.stays);
    if (short.length >= VOICES) {
      fadeOut(short[0]);
      voices = voices.filter((one) => one !== short[0]);
    }
    voices.push(voice);
    source.start(context.currentTime + delay);
    endsAt = Math.max(endsAt, performance.now() + (delay + buffer.duration / source.playbackRate.value) * 1000);
    restSoon();
  }

  function play(name, { pitch = 0, ...rest } = {}) {
    if (!isOn) return;
    const { again = 90, takes, change = 0, stays } = SOUNDS[name];
    const now = performance.now();
    if (now - (playedAt.get(name) ?? -Infinity) < again) return;
    playedAt.set(name, now);
    const file = takes ? `${name}-${1 + Math.floor(Math.random() * takes)}` : name;
    load(file).then((buffer) => {
      if (buffer && isOn && performance.now() - now < LATE_MS) begin(buffer, { ...rest, stays, pitch: pitch + between(-change, change) });
    });
  }

  function forget() {
    loaded.clear();
    context?.close();
    [context, output, voices, endsAt] = [null, null, [], 0];
  }

  return {
    play,

    // A 靈石 opens. Stones that come close together climb the scale, single ones wander around its first note.
    stone(grade, { mode = 0, ...rest } = {}) {
      const now = performance.now() / 1000;
      if (now - stoneAt > RUN) step = home = Math.min(Math.max(home + [-2, -1, 1, 2][Math.floor(Math.random() * 4)], -2), 3);
      else step = step < HIGHEST ? step + 1 : home;
      stoneAt = now;
      play(`stone-${grade + 1}`, { ...rest, pitch: noteOf(step, mode) });
    },

    // Reads all sounds, so that each is there in time.
    prepare: () => isOn && FILES.forEach(load),

    set(loudness, isOpen) {
      const wasOn = isOn;
      volume = LOUDNESS[loudness];
      isOn = isOpen && volume > 0;
      if (context && (isOn || wasOn)) output.gain.setTargetAtTime(isOn ? volume : 0, context.currentTime, FADE);
      if (isOn === wasOn) return;
      if (isOn) {
        restSoon();
        return;
      }
      clearTimeout(timer);
      timer = setTimeout(() => {
        voices.forEach(({ source }) => source.stop());
        context?.suspend();
        timer = setTimeout(forget, FORGET_AFTER_MS);
      }, FADE * 6000);
    },
  };
}
