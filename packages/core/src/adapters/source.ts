// Source helpers for the apps (design 5.6; requirements 10.5, 10.6). `detectFormat` is here; `lineAt` joins it in task 29a.

import { MAX_LINE_LENGTH, splitLines } from './lines.js';

export type Format = 'session-jsonl' | 'acp-stream' | 'unknown';

// How much of a text is looked at: the physical lines that are read, and the JSON objects among them that are judged.
const MAX_LINES = 200;
const MAX_RECORDS = 20;

const ACP_TYPES: ReadonlySet<string> = new Set(['runStarted', 'runFinished', 'runError', 'sessionUpdate']);

// The records are fresh results of JSON.parse, so a plain read finds only what the line holds.
const read = (o: object, key: string): unknown => (o as Record<string, unknown>)[key];

// A session record has a `payload` that is an object with a string `type`.
function isSessionShaped(record: object): boolean {
  const payload = read(record, 'payload');
  return typeof payload === 'object' && payload !== null && typeof read(payload, 'type') === 'string';
}

// An ACP record has a string `type` that names a run or update record, and no `payload`.
function isAcpShaped(record: object): boolean {
  const type = read(record, 'type');
  return typeof type === 'string' && ACP_TYPES.has(type) && read(record, 'payload') === undefined;
}

// What the content of a text is, never from a file name. It reads the first 200 physical lines, skips every line that is
// not a JSON object (blank lines, bracketed log lines, junk, a cut last line), and judges the first 20 objects. Only
// session-shaped records give `session-jsonl`, only ACP-shaped records give `acp-stream`, and none or both give
// `unknown`. Never throws.
export function detectFormat(text: string): Format {
  try {
    if (typeof text !== 'string') return 'unknown';
    let session = false;
    let acp = false;
    let objects = 0;
    for (const line of splitLines(text).slice(0, MAX_LINES)) {
      if (objects >= MAX_RECORDS) break;
      if (line.length > MAX_LINE_LENGTH || line.trim() === '') continue;
      let value: unknown;
      try {
        value = JSON.parse(line);
      } catch {
        continue;
      }
      if (typeof value !== 'object' || value === null || Array.isArray(value)) continue;
      objects++;
      if (isSessionShaped(value)) session = true;
      if (isAcpShaped(value)) acp = true;
    }
    return session && !acp ? 'session-jsonl' : acp && !session ? 'acp-stream' : 'unknown';
  } catch {
    return 'unknown';
  }
}
