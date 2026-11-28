// `sanitize` (design 9; requirements 7.1, 7.4, 7.5, 7.7, 7.8, 7.9): the text of a session or stream file in, sanitized text
// and a report of counts out. Pure: the same text gives the same result, and a sanitized text is returned unchanged.
//
// A bug here would return unsanitized text, so nothing is caught: an unexpected error is an error, not a quiet pass-through.

import { MAX_JSON_DEPTH } from '../contract/json.js';
import { MAX_LINE_LENGTH, inspectJson } from '../adapters/lines.js';
import { createRootTable, redactPaths } from './paths.js';
import type { RootTable } from './paths.js';
import { BEGIN_PRIVATE_KEY, SIGNATURE_KEY, SIGNATURE_PLACEHOLDER, END_PRIVATE_KEY, accountIdSpans, createAllocator, redactSecrets, redactValueOfSecretKey } from './patterns.js';
import type { Allocator, SanitizeCategory } from './patterns.js';

export type { SanitizeCategory } from './patterns.js';

export interface SanitizeOptions {
  // Workspace roots that the caller knows, learned before the roots that the text names.
  readonly knownRoots?: readonly string[];
}

// Numbers and category names only (7.8).
export interface SanitizeReport {
  // Replacements made, per category.
  readonly categories: Readonly<Record<SanitizeCategory, number>>;
  // Distinct original values replaced, per category.
  readonly distinctValues: Readonly<Record<SanitizeCategory, number>>;
  readonly linesChanged: number;
  readonly linesTotal: number;
}

export interface SanitizeResult {
  readonly text: string;
  readonly report: SanitizeReport;
}

// How far from a BEGIN marker its END marker may be and still make one block (design 9.5).
const MAX_BLOCK_LINES = 1000;

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

// --- text ---

// Every replacement for a piece of text, secrets and then paths, repeated while the text changes (7.5).
function cleanText(text: string, alloc: Allocator, roots: RootTable, accountIds: boolean): string {
  let current = text;
  for (let round = 0; round < 16; round++) {
    const next = redactPaths(redactSecrets(current, alloc, { accountIds }), alloc, roots);
    if (next === current) return next;
    current = next;
  }
  return current;
}

// --- JSON ---

function parseObjectLine(line: string): { [key: string]: Json } | null {
  if (line.length > MAX_LINE_LENGTH || !line.trimStart().startsWith('{')) return null;
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  // Too deep, or a number that does not survive being written again: read the line as text instead.
  if (inspectJson(value, MAX_JSON_DEPTH) !== 'ok') return null;
  return value as { [key: string]: Json };
}

// The string values of the members named `workspaceRoot`, at any depth, in document order.
function collectRoots(value: Json, out: string[]): void {
  const stack: Json[] = [value];
  for (let top = stack.pop(); top !== undefined; top = stack.pop()) {
    if (Array.isArray(top)) {
      for (let i = top.length - 1; i >= 0; i--) stack.push(top[i] as Json);
    } else if (typeof top === 'object' && top !== null) {
      const entries = Object.entries(top);
      for (const [key, member] of entries) if (key === 'workspaceRoot' && typeof member === 'string') out.push(member);
      for (let i = entries.length - 1; i >= 0; i--) stack.push((entries[i] as [string, Json])[1]);
    }
  }
}

interface Walked {
  readonly value: Json;
  readonly changed: boolean;
}

// Replaces in every string value and every key. A member whose key names a secret has the leading run of its value
// replaced. Depth is at most MAX_JSON_DEPTH (parseObjectLine), so the recursion is at most that many frames.
function walk(value: Json, alloc: Allocator, roots: RootTable): Walked {
  if (typeof value === 'string') {
    const next = cleanText(value, alloc, roots, false);
    return { value: next, changed: next !== value };
  }
  if (Array.isArray(value)) {
    let changed = false;
    const items = value.map((item) => {
      const w = walk(item, alloc, roots);
      changed ||= w.changed;
      return w.value;
    });
    return { value: changed ? items : value, changed };
  }
  if (typeof value === 'object' && value !== null) {
    let changed = false;
    const out: { [key: string]: Json } = {};
    for (const [key, member] of Object.entries(value)) {
      // The field rule (7.12): the value is replaced whole, before it is walked, so nothing in it is counted elsewhere.
      if (key === SIGNATURE_KEY && member !== SIGNATURE_PLACEHOLDER && (typeof member === 'string' || (typeof member === 'object' && member !== null))) {
        alloc.take('opaque-signature', typeof member === 'string' ? member : JSON.stringify(member));
        changed = true;
        Object.defineProperty(out, key, { value: SIGNATURE_PLACEHOLDER, enumerable: true, writable: true, configurable: true });
        continue;
      }
      const newKey = cleanText(key, alloc, roots, false);
      const w = walk(member, alloc, roots);
      let next = w.value;
      if (typeof next === 'string') {
        const named = redactValueOfSecretKey(key, next, alloc);
        if (named !== next) next = named;
      }
      changed ||= newKey !== key || next !== member;
      // defineProperty, so that a key named __proto__ is a member and not the prototype.
      Object.defineProperty(out, newKey, { value: next, enumerable: true, writable: true, configurable: true });
    }
    return { value: changed ? out : value, changed };
  }
  return { value, changed: false };
}

// Replaces the account ids of a finished JSON line: the scan finds `account` and the number across a key and a value,
// so the line is searched as text. A number inside a string becomes the placeholder; a bare number (with its sign,
// fraction and exponent) becomes the placeholder as a string, so the line stays valid JSON.
function redactAccountIdsInJson(raw: string, alloc: Allocator): string {
  const spans = accountIdSpans(raw);
  if (spans.length === 0) return raw;
  let out = '';
  let position = 0;
  let inString = false;
  let escaped = false;
  let scanned = 0;
  for (const [start, stop] of spans) {
    for (; scanned < start; scanned++) {
      const c = raw[scanned];
      if (escaped) escaped = false;
      else if (c === '\\') escaped = inString;
      else if (c === '"') inString = !inString;
    }
    const placeholder = alloc.take('aws-account-id', raw.slice(start, stop));
    if (inString) {
      out += raw.slice(position, start) + placeholder;
      position = stop;
    } else {
      let from = start;
      let to = stop;
      while (from > position && /[-+0-9.eE]/.test(raw[from - 1] as string)) from--;
      while (to < raw.length && /[-+0-9.eE]/.test(raw[to] as string)) to++;
      out += `${raw.slice(position, from)}"${placeholder}"`;
      position = to;
    }
  }
  return out + raw.slice(position);
}

function sanitizeJsonLine(line: string, value: { [key: string]: Json }, alloc: Allocator, roots: RootTable): string {
  const walked = walk(value, alloc, roots);
  const raw = walked.changed ? JSON.stringify(walked.value) : line;
  return redactAccountIdsInJson(raw, alloc);
}

// --- private key blocks that span lines of plain text ---

interface Block {
  // Where the BEGIN marker starts on the first line, and where the END marker ends on the last line.
  readonly beginAt: number;
  readonly endLine: number;
  readonly endAt: number;
}

// A BEGIN marker on line `i` whose END marker is not on the same line but within MAX_BLOCK_LINES lines after it.
function findBlock(lines: readonly string[], i: number): Block | null {
  const line = lines[i] as string;
  if (!line.includes('PRIVATE KEY')) return null;
  const begin = new RegExp(BEGIN_PRIVATE_KEY.source, 'g').exec(line);
  if (begin === null) return null;
  const end = new RegExp(END_PRIVATE_KEY.source, 'g');
  end.lastIndex = begin.index + begin[0].length;
  if (end.exec(line) !== null) return null;
  const last = Math.min(lines.length - 1, i + MAX_BLOCK_LINES);
  for (let j = i + 1; j <= last; j++) {
    const text = lines[j] as string;
    if (!text.includes('PRIVATE KEY')) continue;
    const e = new RegExp(END_PRIVATE_KEY.source, 'g').exec(text);
    if (e !== null) return { beginAt: begin.index, endLine: j, endAt: e.index + e[0].length };
  }
  return null;
}

// --- the whole text ---

const startOf = (text: string): { bom: string; body: string } => (text.charCodeAt(0) === 0xfeff ? { bom: '\ufeff', body: text.slice(1) } : { bom: '', body: text });

export function sanitize(text: string, options: SanitizeOptions = {}): SanitizeResult {
  const { bom, body } = startOf(typeof text === 'string' ? text : '');
  const segments = body.split('\n');
  // The segment after a final newline is empty and is not a line.
  const lineCount = body === '' ? 0 : body.endsWith('\n') ? segments.length - 1 : segments.length;
  const eols: string[] = [];
  const lines: string[] = [];
  for (let i = 0; i < lineCount; i++) {
    const segment = segments[i] as string;
    const cr = segment.endsWith('\r');
    lines.push(cr ? segment.slice(0, -1) : segment);
    eols.push(cr ? '\r' : '');
  }

  const parsed = lines.map((line) => parseObjectLine(line));
  const candidates: string[] = [];
  const known: unknown = typeof options === 'object' && options !== null ? options.knownRoots : undefined;
  if (Array.isArray(known)) for (const root of known as unknown[]) if (typeof root === 'string') candidates.push(root);
  for (const value of parsed) if (value !== null) collectRoots(value, candidates);

  const alloc = createAllocator();
  const roots = createRootTable(candidates, alloc);

  const out: string[] = new Array<string>(lineCount);
  let linesChanged = 0;
  for (let i = 0; i < lineCount; i++) {
    const line = lines[i] as string;
    const value = parsed[i] ?? null;
    if (value !== null) {
      out[i] = sanitizeJsonLine(line, value, alloc, roots);
      continue;
    }
    const block = findBlock(lines, i);
    if (block === null) {
      out[i] = cleanText(line, alloc, roots, true);
      continue;
    }
    // One block over several lines: the text before the BEGIN marker and after the END marker is kept.
    const original = [line.slice(block.beginAt), ...lines.slice(i + 1, block.endLine), (lines[block.endLine] as string).slice(0, block.endAt)].join('\n');
    const placeholder = alloc.take('private-key', original);
    out[i] = cleanText(line.slice(0, block.beginAt), alloc, roots, true) + placeholder;
    for (let k = i + 1; k < block.endLine; k++) out[k] = placeholder;
    out[block.endLine] = placeholder + cleanText((lines[block.endLine] as string).slice(block.endAt), alloc, roots, true);
    i = block.endLine;
  }

  for (let i = 0; i < lineCount; i++) if (out[i] !== lines[i]) linesChanged++;
  const rebuilt = segments.map((segment, i) => (i < lineCount ? `${out[i] as string}${eols[i] as string}` : segment));
  const report: SanitizeReport = { categories: alloc.counts(), distinctValues: alloc.distinct(), linesChanged, linesTotal: lineCount };
  return { text: bom + rebuilt.join('\n'), report };
}
