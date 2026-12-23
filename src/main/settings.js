import fs from 'node:fs';

const DEFAULTS = {
  trayText: 'tokens',
  weekStart: 1, // 0 Sunday, 1 Monday
  syncFolder: null,
  effects: true,
  sound: 'medium', // 'off', 'low', 'medium' or 'high'
  spot: null, // where the panel was dragged to, else it opens next to the icon
  game: null, // how far the cultivation game got
};

const isCount = (v) => Number.isFinite(v) && v >= 0;

const isValid = {
  trayText: (v) => ['tokens', 'cost', 'weekly', 'none'].includes(v),
  weekStart: (v) => v === 0 || v === 1,
  syncFolder: (v) => v === null || (typeof v === 'string' && v !== ''),
  effects: (v) => typeof v === 'boolean',
  sound: (v) => ['off', 'low', 'medium', 'high'].includes(v),
  spot: (v) => v === null || (Number.isInteger(v?.x) && Number.isInteger(v?.y)),
  game: (v) => v === null || (Number.isInteger(v?.realm) && v.realm >= 0 && v.realm < 10),
};

// A damaged number costs only that number, not the realm that was reached.
const repairedGame = ({ realm, ...rest }) => ({
  realm,
  ...Object.fromEntries(['taps', 'seenAt', 'seenPower'].map((name) => [name, isCount(rest[name]) ? rest[name] : 0])),
});

function onlyValid(values) {
  const valid = Object.fromEntries(Object.entries(values).filter(([key, value]) => Object.hasOwn(isValid, key) && isValid[key](value)));
  if (valid.game) valid.game = repairedGame(valid.game);
  return valid;
}

export function loadSettings(file) {
  try {
    return { ...DEFAULTS, ...onlyValid(JSON.parse(fs.readFileSync(file, 'utf8'))) };
  } catch {
    return { ...DEFAULTS };
  }
}

// Returns the settings with the valid changes applied, after writing them to the file.
export function saveSettings(file, settings, changes) {
  const next = { ...settings, ...onlyValid(changes) };
  fs.writeFileSync(`${file}.tmp`, `${JSON.stringify(next, null, 2)}\n`);
  fs.renameSync(`${file}.tmp`, file);
  return next;
}
