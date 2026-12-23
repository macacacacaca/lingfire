import crypto from 'node:crypto';
import { normalizeModel } from './pricing.js';

const ASSISTANT = Buffer.from('"type":"assistant"');

const MAX_LENGTH = { model: 100, effort: 20 }; // longer names are not synced

// Far above any single request. A larger number is a mistake, and would spoil every total.
export const MAX_COUNT = 1e9;

const isName = (text) => typeof text === 'string' && text !== '';
const count = (n) => (n > 0 && n <= MAX_COUNT ? Math.round(n) : 0);

// Message IDs are stored and synced only as a short hash.
const hashId = (id) => crypto.hash('sha256', id, 'base64url').slice(0, 16);

function toRecord(id, ts, model, usage, { effort, geo, speed }) {
  const cacheWrites = count(usage.cache_creation_input_tokens);
  const write1h = Math.min(count(usage.cache_creation?.ephemeral_1h_input_tokens), cacheWrites);
  return {
    id: hashId(id),
    ts,
    model: normalizeModel(model).slice(0, MAX_LENGTH.model),
    effort: typeof effort === 'string' ? effort.slice(0, MAX_LENGTH.effort) : '',
    fast: speed === 'fast' ? 1 : 0,
    us: geo === 'us' ? 1 : 0,
    input: count(usage.input_tokens),
    output: count(usage.output_tokens),
    write5m: cacheWrites - write1h,
    write1h,
    cacheRead: count(usage.cache_read_input_tokens),
    webSearch: count(usage.server_tool_use?.web_search_requests),
  };
}

// Reads one transcript line and returns the billable requests in it (usually none or one).
// One response is written as several lines that share a message ID, so callers must dedupe by `id`.
export function parseLine(line) {
  if (line.indexOf(ASSISTANT) < 0) return [];
  let entry;
  try {
    entry = JSON.parse(line.toString('utf8'));
  } catch {
    return [];
  }
  const message = entry.message;
  const usage = message?.usage;
  const ts = Date.parse(entry.timestamp);
  if (entry.type !== 'assistant' || !usage || !isName(message.id) || !Number.isFinite(ts)) return [];
  if (!isName(message.model) || message.model === '<synthetic>') return [];

  const settings = { effort: entry.effort, geo: usage.inference_geo, speed: usage.speed };
  const passes = Array.isArray(usage.iterations) ? usage.iterations : [];
  const answer = passes.findLast((pass) => pass?.type === 'fallback_message'); // set when the first model declined
  const records = [toRecord(message.id, ts, answer?.model ?? message.model, usage, settings)];

  // The top-level counts leave out these passes, which are billed as well: advisor, compaction, and
  // a model that declined partway. One that declined before writing anything is usually not billed.
  passes.forEach((pass, i) => {
    const declinedPartway = answer && pass?.type === 'message' && pass.output_tokens > 0;
    if (!declinedPartway && pass?.type !== 'advisor_message' && pass?.type !== 'compaction') return;
    records.push(toRecord(`${message.id}#${i}`, ts, pass.model ?? message.model, pass, settings));
  });
  return records;
}
