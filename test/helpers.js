import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStore } from '../src/core/store.js';

const cleanups = new WeakMap();

// Undoes things after the test, the last one first. Windows cannot delete a folder with an open database.
export function cleanUp(t, action) {
  if (!cleanups.has(t)) {
    const actions = [];
    cleanups.set(t, actions);
    t.after(async () => {
      while (actions.length) await actions.pop()();
    });
  }
  cleanups.get(t).push(action);
}

export function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lingfire-'));
  cleanUp(t, () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  return dir;
}

// Makes a link. Windows allows that only to some people, so the test is skipped there.
export function linkOrSkip(t, target, file) {
  try {
    fs.symlinkSync(target, file);
    return true;
  } catch {
    t.skip('this computer does not allow links');
    return false;
  }
}

export function tempStore(t, name = 'usage.db') {
  const store = openStore(path.join(tempDir(t), name));
  cleanUp(t, () => store.close());
  return store;
}

// One transcript line, shaped like the ones Claude Code writes.
export function line({ id = 'msg_1', at = '2026-12-22T04:00:00.000Z', model = 'claude-opus-5-6', usage = {}, ...rest } = {}) {
  return JSON.stringify({
    parentUuid: null,
    message: {
      model,
      id,
      type: 'message',
      role: 'assistant',
      content: [{ type: 'text', text: 'hi' }],
      usage: {
        input_tokens: 10,
        output_tokens: 20,
        cache_creation_input_tokens: 300,
        cache_read_input_tokens: 4000,
        cache_creation: { ephemeral_1h_input_tokens: 200, ephemeral_5m_input_tokens: 100 },
        ...usage,
      },
    },
    type: 'assistant',
    timestamp: at,
    ...rest,
  });
}

export function record(overrides = {}) {
  return {
    id: 'aaaaaaaaaaaaaaaa',
    ts: Date.parse('2026-12-22T04:00:00Z'),
    model: 'claude-opus-5-6',
    effort: 'high',
    fast: 0,
    us: 0,
    input: 1,
    output: 2,
    write5m: 0,
    write1h: 3,
    cacheRead: 4,
    webSearch: 0,
    ...overrides,
  };
}

export const rowsOf = (store) => store.db.prepare('SELECT * FROM usage ORDER BY id').all().map((r) => ({ ...r }));
