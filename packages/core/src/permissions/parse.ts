// `permissions.yaml` parser (design 7.2; requirements 5.13, 5.14, 5.19).
//
// The only file of the package that imports `yaml`. It parses text at the boundary into the types of rules.ts and
// never throws. Principles: nothing is dropped silently (every top-level key and every item of `rules` ends up as a
// rule, an invalid rule, unmodelled content, or part of an error), nothing is guessed (a form that no recording shows
// Kiro accepting is reported as invalid, with the probe that would settle it), and a malformed document gives no rules.

import { Document, LineCounter, isAlias, isMap, isScalar, isSeq, parseDocument, visit } from 'yaml';
import { parseGlob } from './glob.js';
import type { GlobOptions } from './glob.js';
import { EFFECTS } from './rules.js';
import type { Effect, InvalidRule, Rule, RuleSet, UnmodelledItem } from './rules.js';

export interface ParseError {
  // From 1.
  readonly line: number;
  readonly message: string;
  // True when a recording shows that Kiro refuses a file with this defect and denies every tool call until it is fixed
  // (CT-FILE rows). False when it is not recorded what Kiro does with it.
  readonly kiroRefuses: boolean;
  // Set for the errors that an app may need to tell apart without reading the message.
  readonly code?: ParseErrorCode;
}

// `text-too-large`: the text is longer than MAX_PERMISSIONS_TEXT. Not recorded, so Kiro's behaviour is not claimed.
export type ParseErrorCode = 'text-too-large';

export interface PermissionsParse {
  readonly ruleSet: RuleSet;
  readonly errors: readonly ParseError[];
}

// Larger text is refused with the error code `text-too-large` (the limit is in UTF-16 code units).
export const MAX_PERMISSIONS_TEXT = 2 * 1024 * 1024;

// Aliases are accepted (CT-FILE-011), at most this many in one file: the walk reads each reference of an anchored rule
// again, so the count bounds the work (the default limit of the `yaml` package).
export const MAX_ALIASES = 100;

// The capabilities that Core evaluates.
const MODELLED: ReadonlySet<string> = new Set(['fs_read', 'fs_write']);

// Names from the vendor documentation read on 2026-11-23. They are names from a document, not observations: what
// Kiro does with an unknown name is probe PR-24.
const DOCUMENTED: ReadonlySet<string> = new Set([
  'fs_read', 'fs_write', 'shell', 'web_fetch', 'web_search', 'mcp', 'subagent', 'skill', 'power', 'context', 'diagnostics', 'sandbox_network',
]);
const META: ReadonlySet<string> = new Set(['all', 'builtin', 'filesystem']);

// Glob validity is a question of syntax only, judged with the syntax that the vendor documentation names for
// filesystem patterns (`*`, `**`, `[abc]`, braces). Escapes are off so that a backslash is never an error. How a
// pattern matches stays pending (P3), and none of the matching options is read from here.
const VALIDITY: GlobOptions = {
  caseSensitive: true,
  dot: false,
  braces: true,
  classes: true,
  question: true,
  escapes: false,
  implicitChildren: false,
  trailingSlash: 'children',
  unanchored: false,
  dropDotSegments: false,
};

const RULE_KEYS: ReadonlySet<string> = new Set(['capability', 'match', 'exclude', 'effect']);

const EMPTY: RuleSet = { rules: [], invalid: [], unmodelled: [] };

function lineOf(node: unknown, counter: LineCounter): number {
  const range = (node as { range?: readonly number[] | null } | null | undefined)?.range;
  const start = range?.[0];
  return typeof start === 'number' ? counter.linePos(start).line : 1;
}

// What the readers share: the line counter, and the way to see through an alias to the node that it names. Each alias is
// resolved once.
interface Ctx {
  readonly counter: LineCounter;
  deref(node: unknown): unknown;
}

function makeCtx(doc: Document, counter: LineCounter): Ctx {
  const resolved = new Map<unknown, unknown>();
  return {
    counter,
    deref(node) {
      if (!isAlias(node)) return node;
      if (!resolved.has(node)) resolved.set(node, node.resolve(doc) ?? node);
      return resolved.get(node);
    },
  };
}

const firstLine = (message: string): string => (message.split('\n')[0] ?? message).replace(/:\s*$/, '');

interface Problem {
  readonly line: number;
  readonly text: string;
  // A recording shows that Kiro refuses the whole file for this defect (CT-FILE).
  readonly refuses?: boolean;
}

// The patterns of a `match` or `exclude` list, with a problem for each item that is not usable.
function readPatterns(field: 'match' | 'exclude', value: unknown, ctx: Ctx, problems: Problem[]): string[] | null {
  const node = ctx.deref(value);
  const counter = ctx.counter;
  const line = lineOf(node, counter);
  if (node === null || (isScalar(node) && node.value === null)) {
    problems.push({ line, text: `${field} has no value; write a list of patterns, or leave the field out` });
    return null;
  }
  if (isScalar(node)) {
    problems.push({
      line,
      text:
        typeof node.value === 'string'
          ? field === 'match'
            ? `match is a single string; write a list. Kiro refuses a file with one and denies every tool call (CT-FILE-001)`
            : `exclude is a single string; write a list (what Kiro does with one is not recorded)`
          : `${field} must be a list of patterns`,
      ...(field === 'match' && typeof node.value === 'string' ? { refuses: true } : {}),
    });
    return null;
  }
  if (!isSeq(node)) {
    problems.push({ line, text: `${field} must be a list of patterns` });
    return null;
  }
  const out: string[] = [];
  let ok = true;
  node.items.forEach((entry, index) => {
    const item = ctx.deref(entry);
    const at = lineOf(item, counter);
    if (!isScalar(item) || typeof item.value !== 'string') {
      problems.push({ line: at, text: `${field} item ${index + 1} is not text (quote it)` });
      ok = false;
      return;
    }
    const parsed = parseGlob(item.value, VALIDITY);
    if (!parsed.ok) {
      problems.push({ line: at, text: `${field} item ${index + 1} is not a valid pattern: ${parsed.reason}` });
      ok = false;
      return;
    }
    out.push(item.value);
  });
  return ok ? out : null;
}

type RuleResult =
  | { readonly kind: 'rule'; readonly rule: Rule }
  | { readonly kind: 'refused'; readonly problems: readonly Problem[] }
  | { readonly kind: 'invalid'; readonly invalid: InvalidRule }
  | { readonly kind: 'unmodelled'; readonly item: UnmodelledItem };

function readRule(entry: unknown, scope: string, ctx: Ctx): RuleResult {
  const counter = ctx.counter;
  const item = ctx.deref(entry);
  const start = lineOf(item, counter);
  const invalid = (problems: readonly Problem[]): RuleResult => ({
    kind: 'invalid',
    invalid: { line: problems[0]?.line ?? start, reason: problems.map((p) => p.text).join('; ') },
  });
  if (!isMap(item)) return invalid([{ line: start, text: 'a rule must be a mapping with the keys capability, match, exclude and effect' }]);

  const fields = new Map<string, unknown>();
  const problems: Problem[] = [];
  for (const pair of item.items) {
    const key = pair.key;
    if (!isScalar(key) || typeof key.value !== 'string') {
      problems.push({ line: lineOf(key, counter), text: 'a key of a rule must be plain text' });
    } else if (!RULE_KEYS.has(key.value)) {
      problems.push({ line: lineOf(key, counter), text: `unknown key "${key.value}" in a rule. Kiro refuses a file with one and denies every tool call (CT-FILE-009)`, refuses: true });
    } else {
      fields.set(key.value, pair.value);
    }
  }

  // The capability decides whether the rest is read at all: the patterns of other capabilities have another syntax.
  const capabilityNode = ctx.deref(fields.get('capability'));
  if (!fields.has('capability')) {
    problems.push({ line: start, text: 'missing capability. Kiro refuses a file with a rule that has none and denies every tool call (CT-FILE-005)', refuses: true });
  } else if (!isScalar(capabilityNode) || typeof capabilityNode.value !== 'string' || capabilityNode.value === '') {
    problems.push({ line: lineOf(capabilityNode, counter), text: 'capability must be a non-empty name' });
  } else {
    const name = capabilityNode.value;
    const line = lineOf(capabilityNode, counter);
    if (META.has(name)) {
      return { kind: 'unmodelled', item: { kind: 'meta-capability', line, key: name, reason: `"${name}" is a meta-capability that covers several capabilities; Core does not expand it, so this rule is not evaluated` } };
    }
    if (DOCUMENTED.has(name) && !MODELLED.has(name)) {
      return { kind: 'unmodelled', item: { kind: 'capability', line, key: name, reason: `the capability "${name}" is not modelled by Core yet, so this rule is not evaluated` } };
    }
    if (!MODELLED.has(name)) {
      problems.push({ line, text: `unknown capability "${name}" (documented: ${[...DOCUMENTED].join(', ')}, and ${[...META].join(', ')}). Kiro does not refuse the file for it and the rule has no effect (CT-FILE-004)` });
    }
  }

  let effect: Effect | null = null;
  const effectNode = ctx.deref(fields.get('effect'));
  if (!fields.has('effect')) {
    problems.push({ line: start, text: 'missing effect' });
  } else if (isScalar(effectNode) && typeof effectNode.value === 'string' && (EFFECTS as readonly string[]).includes(effectNode.value)) {
    effect = effectNode.value as Effect;
  } else {
    const found = isScalar(effectNode) ? JSON.stringify(effectNode.value) : 'a non-text value';
    const text = isScalar(effectNode) && typeof effectNode.value === 'string';
    problems.push({
      line: lineOf(effectNode, counter),
      text: `effect must be allow, ask, deny or evaluate (found ${found})${text ? '. Kiro refuses a file with another effect and denies every tool call (CT-FILE-003)' : ''}`,
      ...(text ? { refuses: true } : {}),
    });
  }

  const match = fields.has('match') ? readPatterns('match', fields.get('match'), ctx, problems) : null;
  const exclude = fields.has('exclude') ? readPatterns('exclude', fields.get('exclude'), ctx, problems) : [];

  const refusing = problems.filter((p) => p.refuses === true);
  if (refusing.length > 0) return { kind: 'refused', problems: refusing };
  if (problems.length > 0 || effect === null || exclude === null || (fields.has('match') && match === null)) {
    return invalid(problems.length > 0 ? problems : [{ line: start, text: 'the rule could not be read' }]);
  }
  const capability = (capabilityNode as { value: string }).value;
  return { kind: 'rule', rule: { scope, capability, match, exclude, effect, position: { line: start } } };
}

const byLine = <T extends { readonly line: number }>(a: T, b: T): number => a.line - b.line;

// The library error codes that are not a syntax error of the file: no recording shows what Kiro does with them.
const NOT_SYNTAX: ReadonlySet<string> = new Set(['DUPLICATE_KEY', 'MULTIPLE_DOCS']);

// The result for a file that Kiro refuses: no rules, and the first refusing error carried on the rule set, so that the
// evaluator denies every call as Kiro does (CT-FILE rows, design 7.2). `errors` is sorted by line.
function refusedFile(errors: readonly ParseError[]): PermissionsParse {
  const first = errors.find((e) => e.kiroRefuses);
  return { ruleSet: first === undefined ? EMPTY : { ...EMPTY, refusal: { line: first.line, message: first.message } }, errors };
}

const refuseNote = ' (Kiro refuses a file like this and denies every tool call until it is fixed: CT-FILE)';

function parseText(text: string, scope: string): PermissionsParse {
  const fail = (line: number, message: string, kiroRefuses = false): PermissionsParse => refusedFile([{ line, message, kiroRefuses }]);
  if (text.length > MAX_PERMISSIONS_TEXT) {
    return { ruleSet: EMPTY, errors: [{ line: 1, message: `the text is larger than ${MAX_PERMISSIONS_TEXT} characters`, kiroRefuses: false, code: 'text-too-large' }] };
  }
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const counter = new LineCounter();
  const doc = parseDocument(source, { version: '1.2', schema: 'core', uniqueKeys: true, merge: false, strict: true, prettyErrors: true, lineCounter: counter });
  const ctx = makeCtx(doc, counter);

  const errors: ParseError[] = [];
  for (const e of doc.errors) {
    const kiroRefuses = !NOT_SYNTAX.has(e.code);
    errors.push({ line: e.linePos?.[0]?.line ?? 1, message: firstLine(e.message) + (kiroRefuses ? refuseNote : ''), kiroRefuses });
  }
  for (const w of doc.warnings) errors.push({ line: w.linePos?.[0]?.line ?? 1, message: firstLine(w.message), kiroRefuses: false });
  // The library checks aliases only when a document is converted to plain data, which this parser never does, so the
  // walk checks them. An alias must name an anchor that comes before it (an unquoted pattern that starts with `*` is an
  // alias in standard YAML, and Kiro refuses it: CT-FILE-013), and a file has at most MAX_ALIASES of them. Anchors are
  // accepted (CT-FILE-011). Explicit tags are not: no recording shows what Kiro does with one.
  let aliases = 0;
  visit(doc, {
    Alias(_key, node) {
      aliases++;
      if (node.resolve(doc) === undefined) {
        errors.push({ line: lineOf(node, counter), message: `the alias *${node.source} names no anchor before it; quote a pattern that starts with *${refuseNote}`, kiroRefuses: true });
      }
    },
    Node(_key, node) {
      if (node.tag) errors.push({ line: lineOf(node, counter), message: `a tag (${node.tag}) is not supported`, kiroRefuses: false });
    },
  });
  if (aliases > MAX_ALIASES) errors.push({ line: 1, message: `the file has ${aliases} aliases; at most ${MAX_ALIASES} are read`, kiroRefuses: false });
  if (errors.length > 0) return refusedFile(errors.sort(byLine));

  const root = doc.contents;
  if (root === null) return { ruleSet: EMPTY, errors: [] };
  if (!isMap(root)) {
    const what = isSeq(root) ? 'a list' : 'a single value';
    return fail(lineOf(root, counter), `the top level is ${what}; it must be a mapping with a "rules" list${refuseNote}`, true);
  }

  const rules: Rule[] = [];
  const invalid: InvalidRule[] = [];
  const unmodelled: UnmodelledItem[] = [];
  const refused: ParseError[] = [];
  for (const pair of root.items) {
    const line = lineOf(pair.key, counter);
    const name = isScalar(pair.key) && typeof pair.key.value === 'string' ? pair.key.value : null;
    if (name === 'rules') {
      const list = ctx.deref(pair.value);
      if (list === null || (isScalar(list) && list.value === null)) continue;
      if (!isSeq(list)) return fail(lineOf(list, counter), '"rules" must be a list of rules');
      for (const item of list.items) {
        const result = readRule(item, scope, ctx);
        if (result.kind === 'refused') for (const p of result.problems) refused.push({ line: p.line, message: p.text, kiroRefuses: true });
        else if (result.kind === 'rule') rules.push(result.rule);
        else if (result.kind === 'invalid') invalid.push(result.invalid);
        else unmodelled.push(result.item);
      }
    } else if (name === 'policies') {
      unmodelled.push({ kind: 'policies', line, key: name, reason: 'policies adds rules (the approve-for-me preset also adds an evaluate rule) that Core does not expand, so the verdicts do not cover them' });
    } else if (name === 'workspaceTrusted') {
      unmodelled.push({ kind: 'workspace-trusted', line, key: name, reason: 'workspaceTrusted records whether the workspace is trusted, which changes some built-in asks for .kiro directories; Core does not model it' });
    } else {
      const shown = name ?? (isScalar(pair.key) ? String(pair.key.value) : null);
      unmodelled.push({ kind: 'unknown-key', line, key: shown, reason: shown === null ? 'this key is not plain text, so Core does not evaluate it' : `Core does not know the top-level key "${shown}", so it is not evaluated (probe PR-30)` });
    }
  }
  // A rule that Kiro refuses the file for: the file gives no rules, and every such defect is an error.
  if (refused.length > 0) return refusedFile(refused.sort(byLine));
  return { ruleSet: { rules, invalid: invalid.sort(byLine), unmodelled: unmodelled.sort(byLine) }, errors: [] };
}

// Parses the text of a `permissions.yaml` into a rule set. `scope` labels every rule. Never throws.
export function parsePermissions(text: string, scope: string): PermissionsParse {
  if (typeof text !== 'string') return { ruleSet: EMPTY, errors: [{ line: 1, message: 'the text is not a string', kiroRefuses: false }] };
  try {
    return parseText(text, scope);
  } catch {
    return { ruleSet: EMPTY, errors: [{ line: 1, message: 'the text could not be read', kiroRefuses: false }] };
  }
}

// A text that a YAML reader may take for something else than text. The library quotes what YAML 1.2 would read as a
// number, boolean or null; this adds what only YAML 1.1 reads that way (`yes`, `on`, `y`, `2026-11-23`, `1:30`, a
// leading zero), because the version that Kiro reads is not recorded (decision P7), and a quoted text is read as text
// by every version.
const AMBIGUOUS = /^(?:[-+.]?[0-9].*|y|n|yes|no|on|off|true|false|null|~|<<)$/i;

// Writes rules as the text of a `permissions.yaml` in the layout that `parsePermissions` reads (design 7.2, 5.23): a
// top-level `rules` list in block style. A rule is written as capability, match (when it has one), exclude (when not
// empty) and effect. The scope and the line of a rule are not written. A pattern is written plain unless plain style
// could be read as something else (the library's own check, and AMBIGUOUS). Each rule gets copies of its lists, so a
// list that two rules share is written twice and never as an anchor.
export function formatRules(rules: readonly Rule[]): string {
  const items = rules.map((rule) => {
    const item: Record<string, unknown> = { capability: rule.capability };
    if (rule.match !== null) item['match'] = [...rule.match];
    if (rule.exclude.length > 0) item['exclude'] = [...rule.exclude];
    item['effect'] = rule.effect;
    return item;
  });
  const doc = new Document({ rules: items });
  visit(doc, {
    Scalar(_key, node) {
      if (typeof node.value === 'string' && AMBIGUOUS.test(node.value)) node.type = 'QUOTE_DOUBLE';
    },
  });
  return doc.toString({ indent: 2, indentSeq: true, lineWidth: 0 });
}
