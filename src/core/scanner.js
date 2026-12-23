import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseLine } from './parser.js';

const CHUNK_BYTES = 8 * 1024 * 1024;
const TAIL_BYTES = 4096; // enough to cover the unique IDs and times in the last lines
const NEWLINE = 10;
const EMPTY = Buffer.alloc(0);

// The size and modification time of a file, or null when it is gone or no ordinary file.
function look(file) {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile()) return null; // reading a pipe or a device might never end
    return { path: file, size: stat.size, mtime: stat.mtimeMs };
  } catch {
    return null;
  }
}

export const lookAgain = (files) => files.map(({ path: file }) => look(file)).filter(Boolean);

// Every .jsonl file below the given folders, with its size and modification time.
export function listTranscripts(roots) {
  const found = new Map();
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return; // missing, or not readable
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.jsonl')) found.set(full, look(full));
    }
  };
  roots.forEach(walk);
  return [...found.values()].filter(Boolean);
}

function hashTail(fd, offset) {
  const length = Math.min(TAIL_BYTES, offset);
  const tail = Buffer.alloc(length);
  fs.readSync(fd, tail, 0, length, offset - length);
  return crypto.hash('sha256', tail, 'base64url');
}

// Calls onLine for each complete line added since `saved`, and returns the new position.
// Starts over when the file was replaced: the bytes before the saved position no longer match.
export function readNewLines(file, saved, onLine) {
  const fd = fs.openSync(file, 'r');
  try {
    const { size, mtimeMs } = fs.fstatSync(fd);
    const resumes = saved && saved.offset <= size && hashTail(fd, saved.offset) === saved.tail;
    let position = resumes ? saved.offset : 0;
    let unfinished = EMPTY;
    const buffer = Buffer.allocUnsafe(Math.min(CHUNK_BYTES, Math.max(size - position, 1)));

    for (;;) {
      const length = fs.readSync(fd, buffer, 0, buffer.length, position);
      if (length === 0) break;
      position += length;
      const chunk = buffer.subarray(0, length);
      let start = 0;
      for (let end; (end = chunk.indexOf(NEWLINE, start)) >= 0; start = end + 1) {
        const part = chunk.subarray(start, end);
        onLine(unfinished.length ? Buffer.concat([unfinished, part]) : part);
        unfinished = EMPTY;
      }
      if (start < length) unfinished = Buffer.concat([unfinished, chunk.subarray(start)]);
    }

    const offset = position - unfinished.length;
    return { size: position, mtime: mtimeMs, offset, tail: hashTail(fd, offset) };
  } finally {
    fs.closeSync(fd);
  }
}

// Reads everything new in the given transcripts into the store.
export async function scan(store, files, onProgress = () => {}) {
  const pending = [];
  let totalBytes = 0;
  for (const file of files) {
    const saved = store.fileState(file.path);
    if (saved && saved.size === file.size && saved.mtime === file.mtime) continue;
    const bytes = Math.max(file.size - (saved?.offset ?? 0), 0);
    pending.push({ path: file.path, saved, bytes });
    totalBytes += bytes;
  }

  let changed = 0;
  let doneBytes = 0;
  const failed = [];
  for (const file of pending) {
    try {
      store.transaction(() => {
        const state = readNewLines(file.path, file.saved, (line) => {
          for (const record of parseLine(line)) if (store.add(record)) changed += 1;
        });
        store.saveFileState(file.path, state);
      });
    } catch (error) {
      failed.push({ path: file.path, message: error.message });
    }
    doneBytes += file.bytes;
    onProgress(totalBytes ? doneBytes / totalBytes : 1);
    await new Promise(setImmediate); // let other messages through between files
  }
  return { read: pending.length, changed, failed };
}
