// Glob matcher engine (design 7.5, 7.7; requirements 5.2, 5.3, 5.13, 5.16).
//
// The engine makes no claim about Kiro. It is a mechanism whose dialect is one options object, so that finding out
// what Kiro does (decision P3) changes data and not code. No regular expression is ever built from a pattern: a
// pattern is expanded for braces, split into path segments, and matched by a linear algorithm with a step budget, so
// a hostile pattern cannot hang the page.
//
// Paths are matched as given. Rewriting a path (`./`, `..`, `~`, an absolute path under the workspace root) is the
// path policy of the evaluator, not this file.

export interface GlobOptions {
  // Whether letters compare exactly.
  readonly caseSensitive: boolean;
  // Whether `*`, `?`, a class and `**` may match a segment that starts with `.`. A literal `.` in the pattern may.
  readonly dot: boolean;
  // Whether `{a,b}` is alternation. When off, braces are ordinary characters.
  readonly braces: boolean;
  // Whether `[abc]`, `[a-z]` and `[!a]` are classes. When off, brackets are ordinary characters.
  readonly classes: boolean;
  // Whether `?` matches one character. When off, it is an ordinary character.
  readonly question: boolean;
  // Whether a backslash makes the next character literal. A trailing backslash is then an invalid pattern.
  readonly escapes: boolean;
  // Whether a pattern with no wildcard also matches everything below what it names (`docs` matches `docs/a`).
  readonly implicitChildren: boolean;
  // `children`: a pattern that ends in `/` matches what is below the directory and not the directory itself.
  // `literal`: the slash is an empty last segment.
  readonly trailingSlash: 'children' | 'literal';
  // Whether a pattern with no slash (after braces are expanded) matches at any depth, as if it began with `**/`
  // (`*.json` matches `sub/h.json`: CT-GLOB-008). A pattern with a slash is anchored at the start of the path.
  readonly unanchored: boolean;
  // Whether a `.` segment of a pattern is dropped, as it is in a path (`./tmp/**` is `tmp/**`: CT-GLOB-026).
  readonly dropDotSegments: boolean;
}

export const MAX_PATTERN_LENGTH = 4096;
export const MAX_BRACE_ALTERNATIVES = 128;
export const DEFAULT_BUDGET = 200_000;
// A path longer than this is not matched at all: it is reported as over budget (no real path is this long).
export const MAX_PATH_LENGTH = 100_000;

export type GlobErrorCode = 'empty' | 'too-long' | 'nul' | 'unclosed-class' | 'bad-range' | 'trailing-escape' | 'too-many-alternatives';

export type GlobParse = { readonly ok: true; readonly glob: Glob } | { readonly ok: false; readonly code: GlobErrorCode; readonly reason: string };

export type MatchResult = 'match' | 'no-match' | 'budget-exceeded';

// --- the parsed form ---

type ClassItem = { readonly lo: string; readonly hi: string };
type Token =
  | { readonly t: 'lit'; readonly c: string }
  | { readonly t: 'any' }
  | { readonly t: 'star' }
  | { readonly t: 'class'; readonly negate: boolean; readonly items: readonly ClassItem[] };
type Segment = { readonly kind: 'globstar' } | { readonly kind: 'tokens'; readonly tokens: readonly Token[] };

interface Alternative {
  readonly segments: readonly Segment[];
  // The pattern has no wildcard and implicit children are on, so what is below a match matches too.
  readonly implicit: boolean;
  // The pattern ended in `/` and trailing slashes mean children: only what is below the directory matches.
  readonly childrenOnly: boolean;
  // The source holds no slash: with `unanchored` on, it can start at any segment of the path.
  readonly slashless: boolean;
}

export interface Glob {
  readonly source: string;
  readonly alternatives: readonly Alternative[];
}

type Fail = { readonly code: GlobErrorCode; readonly reason: string };
const fail = (code: GlobErrorCode, reason: string): Fail => ({ code, reason });

// --- brace expansion ---

// The first `{` that opens a group with a top-level comma, as [open, close, comma positions], or null. A `{` with no
// matching `}`, or with no comma at its own level, is an ordinary character (as in a shell). With escapes on, a
// backslash hides the next character.
function findGroup(s: string, escapes: boolean): { open: number; close: number; commas: number[] } | null {
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\' && escapes) {
      i++;
      continue;
    }
    if (c !== '{') continue;
    let depth = 0;
    const commas: number[] = [];
    for (let j = i; j < s.length; j++) {
      const d = s[j];
      if (d === '\\' && escapes) {
        j++;
      } else if (d === '{') {
        depth++;
      } else if (d === '}') {
        depth--;
        if (depth === 0) {
          if (commas.length > 0) return { open: i, close: j, commas };
          break;
        }
      } else if (d === ',' && depth === 1) {
        commas.push(j);
      }
    }
  }
  return null;
}

// All the brace-free forms of a pattern, in order, or null when there would be more than the limit.
function expandBraces(pattern: string, escapes: boolean): string[] | null {
  const done: string[] = [];
  const pending: string[] = [pattern];
  while (pending.length > 0) {
    const s = pending.pop() as string;
    const group = findGroup(s, escapes);
    if (group === null) {
      done.push(s);
    } else {
      const bounds = [group.open, ...group.commas, group.close];
      const prefix = s.slice(0, group.open);
      const suffix = s.slice(group.close + 1);
      // Pushed in reverse so that the first alternative is expanded first and the order of the results is the order written.
      for (let k = bounds.length - 2; k >= 0; k--) {
        pending.push(prefix + s.slice((bounds[k] as number) + 1, bounds[k + 1] as number) + suffix);
      }
    }
    if (done.length + pending.length > MAX_BRACE_ALTERNATIVES) return null;
  }
  return done;
}

// --- parsing one brace-free alternative ---

// Splits at `/`. With escapes on, an escaped slash stays inside its segment.
function splitSegments(s: string, escapes: boolean): string[] {
  const out: string[] = [];
  let current = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i] as string;
    if (c === '\\' && escapes && i + 1 < s.length) {
      current += c + (s[i + 1] as string);
      i++;
    } else if (c === '/') {
      out.push(current);
      current = '';
    } else {
      current += c;
    }
  }
  out.push(current);
  return out;
}

const codePoint = (c: string): number => c.codePointAt(0) as number;

function parseClass(chars: readonly string[], start: number, options: GlobOptions): { token: Token; next: number } | Fail {
  const unclosed = fail('unclosed-class', 'a [ has no closing ]');
  let j = start + 1;
  let negate = false;
  if (chars[j] === '!' || chars[j] === '^') {
    negate = true;
    j++;
  }
  const items: ClassItem[] = [];
  let first = true;
  while (j < chars.length) {
    let c = chars[j] as string;
    if (c === ']' && !first) return { token: { t: 'class', negate, items }, next: j + 1 };
    first = false;
    if (c === '\\' && options.escapes) {
      j++;
      if (j >= chars.length) return unclosed;
      c = chars[j] as string;
    }
    if (chars[j + 1] === '-' && j + 2 < chars.length && chars[j + 2] !== ']') {
      let hi = chars[j + 2] as string;
      let advance = 3;
      if (hi === '\\' && options.escapes) {
        if (j + 3 >= chars.length) return unclosed;
        hi = chars[j + 3] as string;
        advance = 4;
      }
      if (codePoint(c) > codePoint(hi)) return fail('bad-range', `the range ${c}-${hi} runs backwards`);
      items.push({ lo: c, hi });
      j += advance;
      continue;
    }
    items.push({ lo: c, hi: c });
    j++;
  }
  return unclosed;
}

function parseTokens(raw: string, options: GlobOptions): Token[] | Fail {
  const chars = Array.from(raw);
  const tokens: Token[] = [];
  let i = 0;
  while (i < chars.length) {
    const c = chars[i] as string;
    if (c === '\\' && options.escapes) {
      if (i + 1 >= chars.length) return fail('trailing-escape', 'the pattern ends in a backslash');
      tokens.push({ t: 'lit', c: chars[i + 1] as string });
      i += 2;
    } else if (c === '*') {
      // A run of stars is one star. `**` inside a segment with other characters is an ordinary star.
      if (tokens[tokens.length - 1]?.t !== 'star') tokens.push({ t: 'star' });
      i++;
    } else if (c === '?' && options.question) {
      tokens.push({ t: 'any' });
      i++;
    } else if (c === '[' && options.classes) {
      const parsed = parseClass(chars, i, options);
      if ('code' in parsed) return parsed;
      tokens.push(parsed.token);
      i = parsed.next;
    } else {
      tokens.push({ t: 'lit', c });
      i++;
    }
  }
  return tokens;
}

function parseAlternative(source: string, options: GlobOptions): Alternative | Fail {
  const raw = splitSegments(source, options.escapes);
  let childrenOnly = false;
  if (raw.length > 1 && raw[raw.length - 1] === '' && options.trailingSlash === 'children') {
    raw.pop();
    childrenOnly = true;
  }
  const segments: Segment[] = [];
  let wildcard = false;
  for (const r of raw) {
    if (r === '.' && options.dropDotSegments) continue;
    if (r === '**') {
      segments.push({ kind: 'globstar' });
      wildcard = true;
      continue;
    }
    const tokens = parseTokens(r, options);
    if (!Array.isArray(tokens)) return tokens as Fail;
    if (tokens.some((t) => t.t !== 'lit')) wildcard = true;
    segments.push({ kind: 'tokens', tokens });
  }
  return { segments, implicit: options.implicitChildren && !wildcard && !childrenOnly, childrenOnly, slashless: !source.includes('/') };
}

// Checks a pattern for syntax errors and parses it. Never throws.
export function parseGlob(pattern: string, options: GlobOptions): GlobParse {
  if (typeof pattern !== 'string' || pattern === '') return { ok: false, ...fail('empty', 'the pattern is empty') };
  if (pattern.length > MAX_PATTERN_LENGTH) return { ok: false, ...fail('too-long', `the pattern is longer than ${MAX_PATTERN_LENGTH} characters`) };
  if (pattern.includes('\u0000')) return { ok: false, ...fail('nul', 'the pattern holds a NUL character') };
  const sources = options.braces ? expandBraces(pattern, options.escapes) : [pattern];
  if (sources === null) return { ok: false, ...fail('too-many-alternatives', `the braces expand to more than ${MAX_BRACE_ALTERNATIVES} patterns`) };
  const alternatives: Alternative[] = [];
  for (const source of sources) {
    const parsed = parseAlternative(source, options);
    if ('code' in parsed) return { ok: false, ...parsed };
    alternatives.push(parsed);
  }
  return { ok: true, glob: { source: pattern, alternatives } };
}

// --- matching ---

class BudgetExceeded extends Error {}

interface Budget {
  left: number;
}

function spend(budget: Budget, steps: number): void {
  budget.left -= steps;
  if (budget.left < 0) throw new BudgetExceeded();
}

const fold = (s: string, options: GlobOptions): string => (options.caseSensitive ? s : s.toLowerCase());

function inClass(token: Extract<Token, { t: 'class' }>, c: string, options: GlobOptions): boolean {
  const has = (x: string): boolean => token.items.some((item) => codePoint(x) >= codePoint(item.lo) && codePoint(x) <= codePoint(item.hi));
  let hit = has(c);
  if (!hit && !options.caseSensitive) hit = has(c.toLowerCase()) || has(c.toUpperCase());
  return hit !== token.negate;
}

function singleMatches(token: Exclude<Token, { t: 'star' }>, c: string, options: GlobOptions): boolean {
  switch (token.t) {
    case 'lit':
      return fold(token.c, options) === fold(c, options);
    case 'any':
      return true;
    case 'class':
      return inClass(token, c, options);
  }
}

// Wildcard matching inside one segment: a two-pointer walk that backtracks only to the last `*`.
function matchTokens(tokens: readonly Token[], segment: string, options: GlobOptions, budget: Budget): boolean {
  if (!options.dot && segment.startsWith('.')) {
    const first = tokens[0];
    if (first === undefined || first.t !== 'lit' || first.c !== '.') return false;
  }
  const chars = Array.from(segment);
  spend(budget, chars.length + 1);
  let ti = 0;
  let ci = 0;
  let starTi = -1;
  let starCi = 0;
  while (ci < chars.length) {
    spend(budget, 1);
    const token = tokens[ti];
    if (token !== undefined && token.t === 'star') {
      starTi = ti;
      starCi = ci;
      ti++;
    } else if (token !== undefined && singleMatches(token, chars[ci] as string, options)) {
      ti++;
      ci++;
    } else if (starTi >= 0) {
      starCi++;
      ci = starCi;
      ti = starTi + 1;
    } else {
      return false;
    }
  }
  while (tokens[ti]?.t === 'star') ti++;
  return ti === tokens.length;
}

function matchAlternative(alt: Alternative, path: readonly string[], options: GlobOptions, budget: Budget): boolean {
  const n = path.length;
  // reach[t] is 1 when the pattern segments so far can end exactly before path segment t.
  let reach = new Uint8Array(n + 1);
  reach[0] = 1;
  // A pattern with no slash can start at any segment (it is as if it began with `**/`).
  if (options.unanchored && alt.slashless) reach.fill(1);
  for (const segment of alt.segments) {
    spend(budget, n + 1);
    const next = new Uint8Array(n + 1);
    let any = false;
    if (segment.kind === 'globstar') {
      // Zero or more segments: sweep once, carrying "active" along until a segment that `**` may not cross.
      let active = false;
      for (let t = 0; t <= n; t++) {
        if (reach[t] === 1) active = true;
        if (!active) continue;
        next[t] = 1;
        any = true;
        if (t < n && !options.dot && (path[t] as string).startsWith('.')) active = false;
      }
    } else {
      for (let t = 0; t < n; t++) {
        if (reach[t] === 1 && matchTokens(segment.tokens, path[t] as string, options, budget)) {
          next[t + 1] = 1;
          any = true;
        }
      }
    }
    if (!any) return false;
    reach = next;
  }
  if (alt.childrenOnly) {
    for (let t = 0; t < n; t++) if (reach[t] === 1) return true;
    return false;
  }
  if (reach[n] === 1) return true;
  if (alt.implicit) {
    for (let t = 0; t < n; t++) if (reach[t] === 1) return true;
  }
  return false;
}

// True when the path matches the pattern, false when it does not, `budget-exceeded` when the work ran over the step
// budget (which is never read as "no match"). Never throws.
export function matchGlob(glob: Glob, path: string, options: GlobOptions, budgetSteps: number = DEFAULT_BUDGET): MatchResult {
  if (path.length > MAX_PATH_LENGTH) return 'budget-exceeded';
  const budget: Budget = { left: budgetSteps };
  try {
    const segments = path.split('/');
    for (const alt of glob.alternatives) {
      if (matchAlternative(alt, segments, options, budget)) return 'match';
    }
    return 'no-match';
  } catch (error) {
    if (error instanceof BudgetExceeded) return 'budget-exceeded';
    throw error;
  }
}

// --- pattern features (design 7.7) ---

export const PATTERN_FEATURES = [
  'absolute',
  'brace',
  'class',
  'dot-segment',
  'dotfile',
  'empty-segment',
  'escape',
  'globstar',
  'literal',
  'parent-segment',
  'question',
  'star',
  'tilde',
  'trailing-slash',
] as const;

export type PatternFeature = (typeof PATTERN_FEATURES)[number];

// What a pattern uses, as a sorted list from a fixed vocabulary. A pattern that uses none of it is `['literal']`.
// It reads syntax only, so it depends on no option of the dialect.
export function patternFeatures(pattern: string): PatternFeature[] {
  const found = new Set<PatternFeature>();
  if (pattern.startsWith('~')) found.add('tilde');
  if (pattern.startsWith('/')) found.add('absolute');
  if (pattern.length > 1 && pattern.endsWith('/')) found.add('trailing-slash');
  if (pattern.includes('//')) found.add('empty-segment');
  for (const segment of pattern.split('/')) {
    if (segment === '**') found.add('globstar');
    else if (segment.includes('*')) found.add('star');
    if (segment === '.') found.add('dot-segment');
    else if (segment === '..') found.add('parent-segment');
    else if (segment.startsWith('.')) found.add('dotfile');
  }
  if (pattern.includes('?')) found.add('question');
  if (pattern.includes('[')) found.add('class');
  if (pattern.includes('{')) found.add('brace');
  if (pattern.includes('\\')) found.add('escape');
  if (found.size === 0) return ['literal'];
  return [...found].sort();
}
