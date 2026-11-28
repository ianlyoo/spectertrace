// Source helpers for the apps (design 5.6; requirements 10.5, 10.6). `lineAt` and `detectFormat`.

import type { SourcePointer } from '../contract/source.js';
import { MAX_LINE_LENGTH, splitLines } from './lines.js';

export type Format = 'session-jsonl' | 'acp-stream' | 'approval-log' | 'unknown';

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

const APPROVAL_TYPES: ReadonlySet<string> = new Set(['submitted', 'review_requested', 'decided']);
// An approval-log record has no `payload`, a string `type` of the three record types and a string `itemId` (13.6).
function isApprovalShaped(record: object): boolean {
  const type = read(record, 'type');
  return typeof type === 'string' && APPROVAL_TYPES.has(type) && read(record, 'payload') === undefined && typeof read(record, 'itemId') === 'string';
}
// What the content of a text is, never from a file name. It reads the first 200 physical lines, skips every line that is
// not a JSON object (blank lines, bracketed log lines, junk, a cut last line), and judges the first 20 objects. Only
// session-shaped records give `session-jsonl`, only ACP-shaped records give `acp-stream`, only approval-log-shaped
// records give `approval-log`, and none or a mix give `unknown`. Never throws.
export function detectFormat(text: string): Format {
  try {
    if (typeof text !== 'string') return 'unknown';
    let session = false;
    let acp = false;
    let approval = false;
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
      if (isApprovalShaped(value)) approval = true;
    }
    if (session && !acp && !approval) return 'session-jsonl';
    if (acp && !session && !approval) return 'acp-stream';
    return approval && !session && !acp ? 'approval-log' : 'unknown';
  } catch {
    return 'unknown';
  }
}

const field = (o: object, key: string): unknown => (Object.hasOwn(o, key) ? (o as Record<string, unknown>)[key] : undefined);

// The full text of the source line that a source pointer names, split as the readers split (a leading byte order mark
// removed, lines end at `\n`, one `\r` before it removed, no empty segment after a final newline). Numbering is from 1 for
// the unit `line` and from 0 for `stream-index`. `null` when the pointer is not a well-formed pointer or names no line.
// The label of the pointer is not checked: the caller passes the text that the label names. Never throws.
export function lineAt(text: string, pointer: SourcePointer): string | null {
  try {
    if (typeof text !== 'string' || typeof pointer !== 'object' || pointer === null) return null;
    const unit = field(pointer, 'unit');
    const position = field(pointer, 'position');
    if (typeof field(pointer, 'label') !== 'string' || (unit !== 'line' && unit !== 'stream-index')) return null;
    if (typeof position !== 'number' || !Number.isSafeInteger(position)) return null;
    const index = unit === 'line' ? position - 1 : position;
    if (index < 0) return null;
    const lines = splitLines(text);
    return index < lines.length ? (lines[index] as string) : null;
  } catch {
    return null;
  }
}
