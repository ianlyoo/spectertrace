// Shared line reader for both adapters (design 5.1) and the result types they return.
//
// One physical line gives exactly one outcome: a parsed JSON object, or a rejected record. Nothing is merged and
// nothing is dropped, so `parsed.length + rejected.length === recordsRead` always holds (the partition in 9.5).
// The reader never throws, whatever text it is given (2.9, 3.12).

import type { Event } from '../contract/event.js';
import type { JsonObject } from '../contract/json.js';
import { MAX_JSON_DEPTH } from '../contract/json.js';
import type { SourcePointer } from '../contract/source.js';

// Lines longer than this (UTF-16 code units) are never parsed.
export const MAX_LINE_LENGTH = 4 * 1024 * 1024;
// Rejected records keep the start of the line, so a reader can see what was rejected without keeping everything.
export const EXCERPT_LENGTH = 200;

// blank: nothing to read. malformed: not usable as a record. diagnostic: a log line mixed into a stream.
// unsupported: valid records that this reader does not support (an ACP run with another payload schema).
export type RejectClass = 'blank' | 'malformed' | 'diagnostic' | 'unsupported';

export type RejectReason =
  | 'blank-line'
  | 'line-too-long'
  | 'invalid-json'
  | 'truncated-final-line'
  | 'not-object'
  | 'too-deep'
  | 'number-out-of-range'
  | 'bad-envelope'
  | 'unsupported-schema'
  | 'diagnostic-line';

// 2.8, 3.9: the line number (or stream index) is in `source`; the reason says why.
export interface Rejected {
  source: SourcePointer;
  reason: RejectReason;
  class: RejectClass;
  // The first 200 characters of the line.
  excerpt: string;
}

// Codes grow as the adapters gain behaviour.
export type WarningCode =
  | 'bad-timestamp'
  | 'unknown-operation-type'
  | 'malformed-record'
  | 'malformed-option'
  | 'request-without-tool-call'
  | 'outcome-without-request'
  | 'outcome-without-tool-call';

export interface Warning {
  source: SourcePointer;
  code: WarningCode;
  message: string;
}

// 2.1: Events in file order, the rejected records, warnings, and the count of lines read.
export interface ParseResult {
  events: Event[];
  rejected: Rejected[];
  warnings: Warning[];
  recordsRead: number;
}

// 3.1: how an ACP run ended. `incomplete` means the stream ended with neither runFinished nor runError (or no
// supported run was seen).
export type RunStatus = 'finished' | 'error' | 'incomplete';

// 3.3: the first run whose payloadSchema is not `acp`.
export interface UnsupportedSchema {
  // What payloadSchema held: a string as it is, any other value as its JSON text (cut at 100 characters), and null
  // when the field is missing.
  found: string | null;
  // The runStarted record.
  source: SourcePointer;
}

export interface AcpParseResult extends ParseResult {
  runStatus: RunStatus;
  unsupportedSchema: UnsupportedSchema | null;
}

export interface ReadLinesOptions {
  // 'line': 1-based line numbers (session file). 'stream-index': 0-based indexes (ACP stream).
  unit: 'line' | 'stream-index';
  // Reject lines that start with a bracketed log level, such as [INFO], with the class `diagnostic` (3.14).
  diagnostics: boolean;
}

export interface ParsedLine {
  source: SourcePointer;
  record: JsonObject;
  excerpt: string;
}

export interface LineRead {
  parsed: ParsedLine[];
  rejected: Rejected[];
  // The number of physical lines classified. A blank line counts; the empty segment after a final newline does not.
  recordsRead: number;
}

const DIAGNOSTIC_PREFIX = /^\s*\[(?:INFO|WARN|ERROR|DEBUG|TRACE)\]/;

// The first 200 characters, without cutting a surrogate pair in half.
export function excerptOf(line: string): string {
  if (line.length <= EXCERPT_LENGTH) return line;
  let end = EXCERPT_LENGTH;
  const last = line.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return line.slice(0, end);
}

export type JsonInspection = 'ok' | 'too-deep' | 'bad-number';

// Checks freshly parsed JSON so that every record the reader hands on satisfies the log contract's JSON rules (1.10):
//  - nesting is at most `max` levels (the root object is level 1), so `too-deep` otherwise;
//  - every number is finite (`1e999` parses to Infinity), so `bad-number` otherwise;
//  - negative zero is replaced by 0, in place. JSON.stringify writes -0 as 0, so it cannot survive a round trip, and
//    the sign of zero carries no meaning in these records.
// Iterative, so depth cannot overflow the stack. It changes only the value it is given, which the caller owns.
export function inspectJson(root: unknown, max: number): JsonInspection {
  const stack: [unknown, number][] = [[root, 1]];
  for (let top = stack.pop(); top !== undefined; top = stack.pop()) {
    const [value, depth] = top;
    if (typeof value !== 'object' || value === null) continue;
    if (depth > max) return 'too-deep';
    const container = value as Record<string, unknown>;
    for (const key of Object.keys(container)) {
      const child = container[key];
      if (typeof child === 'number') {
        if (!Number.isFinite(child)) return 'bad-number';
        if (Object.is(child, -0)) container[key] = 0;
      } else if (typeof child === 'object' && child !== null) {
        stack.push([child, depth + 1]);
      }
    }
  }
  return 'ok';
}

function isPlainRecord(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const stripBom = (text: string): string => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);

// The physical lines of a text, as the readers see them (design 5.6): a leading byte order mark removed, lines end at
// `\n`, one `\r` before the `\n` removed, and the empty segment after a final newline is not a line. Empty text has no
// lines. Blank lines count.
export function splitLines(text: string): string[] {
  const body = stripBom(text);
  if (body === '') return [];
  const segments = body.split('\n');
  if (body.endsWith('\n')) segments.pop();
  return segments.map((line) => (line.endsWith('\r') ? line.slice(0, -1) : line));
}

// Reads text as one JSON object per line.
//  - A leading byte order mark is removed. Lines end at \n; one \r before it is removed.
//  - The empty segment after a final newline is not a line. Empty text has no lines.
//  - The last line may lack its newline (a file still being written). It is read if it parses (2.11), and
//    otherwise rejected as `truncated-final-line`.
//  - Lines are numbered by physical position, and blank lines count.
export function readLines(text: string, label: string, options: ReadLinesOptions): LineRead {
  const lines = splitLines(text);
  const count = lines.length;
  const unterminatedLast = count > 0 && !stripBom(text).endsWith('\n');

  const parsed: ParsedLine[] = [];
  const rejected: Rejected[] = [];

  for (let i = 0; i < count; i++) {
    const line = lines[i] ?? '';
    const position = options.unit === 'line' ? i + 1 : i;
    const source: SourcePointer = { label, unit: options.unit, position };
    const excerpt = excerptOf(line);
    const reject = (reason: RejectReason, rejectClass: RejectClass): void => {
      rejected.push({ source, reason, class: rejectClass, excerpt });
    };

    if (line.length > MAX_LINE_LENGTH) {
      reject('line-too-long', 'malformed');
      continue;
    }
    if (line.trim() === '') {
      reject('blank-line', 'blank');
      continue;
    }
    if (options.diagnostics && DIAGNOSTIC_PREFIX.test(line)) {
      reject('diagnostic-line', 'diagnostic');
      continue;
    }

    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      reject(unterminatedLast && i === count - 1 ? 'truncated-final-line' : 'invalid-json', 'malformed');
      continue;
    }
    if (!isPlainRecord(value)) {
      reject('not-object', 'malformed');
      continue;
    }
    const inspection = inspectJson(value, MAX_JSON_DEPTH);
    if (inspection !== 'ok') {
      reject(inspection === 'too-deep' ? 'too-deep' : 'number-out-of-range', 'malformed');
      continue;
    }
    parsed.push({ source, record: value, excerpt });
  }

  return { parsed, rejected, recordsRead: count };
}
