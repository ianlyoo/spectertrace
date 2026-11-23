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
export type WarningCode = 'bad-timestamp' | 'unknown-operation-type' | 'malformed-record' | 'malformed-option';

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

// True when an array or object nests more than `max` levels (the root object is level 1). Iterative, so depth
// cannot overflow the stack.
export function exceedsDepth(root: unknown, max: number): boolean {
  const stack: [unknown, number][] = [[root, 1]];
  for (let top = stack.pop(); top !== undefined; top = stack.pop()) {
    const [value, depth] = top;
    if (typeof value !== 'object' || value === null) continue;
    if (depth > max) return true;
    const children: unknown[] = Array.isArray(value) ? value : Object.values(value);
    for (const child of children) {
      if (typeof child === 'object' && child !== null) stack.push([child, depth + 1]);
    }
  }
  return false;
}

function isPlainRecord(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Reads text as one JSON object per line.
//  - A leading byte order mark is removed. Lines end at \n; one \r before it is removed.
//  - The empty segment after a final newline is not a line. Empty text has no lines.
//  - The last line may lack its newline (a file still being written). It is read if it parses (2.11), and
//    otherwise rejected as `truncated-final-line`.
//  - Lines are numbered by physical position, and blank lines count.
export function readLines(text: string, label: string, options: ReadLinesOptions): LineRead {
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const segments = body.split('\n');
  const endsWithNewline = body.endsWith('\n');
  const count = body === '' ? 0 : endsWithNewline ? segments.length - 1 : segments.length;
  const unterminatedLast = count > 0 && !endsWithNewline;

  const parsed: ParsedLine[] = [];
  const rejected: Rejected[] = [];

  for (let i = 0; i < count; i++) {
    let line = segments[i] ?? '';
    if (line.endsWith('\r')) line = line.slice(0, -1);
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
    if (exceedsDepth(value, MAX_JSON_DEPTH)) {
      reject('too-deep', 'malformed');
      continue;
    }
    parsed.push({ source, record: value, excerpt });
  }

  return { parsed, rejected, recordsRead: count };
}
