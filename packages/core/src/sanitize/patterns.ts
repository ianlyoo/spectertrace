// The categories, the placeholders and the text replacements of the sanitizer (design 9; requirements 7.2, 7.3, 7.6).
//
// The patterns are copies of the rules of `scripts/scan.mjs`, so that what the scan reports is what the sanitizer
// removes. Replacement is plain text here; paths and JSON come in the next tasks.

export const CATEGORIES = [
  'home-path',
  'workspace-root',
  'external-path',
  'email',
  'aws-account-id',
  'aws-access-key-id',
  'github-token',
  'api-key',
  'private-key',
  'secret-value',
  'opaque-signature',
] as const;
export type SanitizeCategory = (typeof CATEGORIES)[number];

// The value of every `reasoningSignature` member after sanitizing (requirement 7.12).
export const SIGNATURE_PLACEHOLDER = '<REDACTED_SIGNATURE>';
export const SIGNATURE_KEY = 'reasoningSignature';

// The placeholder for the n-th distinct original value (n from 1) of a category. None of them matches a pattern of
// this file (7.6): they hold no run of the shapes below, and an email placeholder is a noreply address, which is allowed.
export function placeholderOf(category: SanitizeCategory, n: number): string {
  switch (category) {
    case 'home-path':
      return `<HOME_${n}>`;
    case 'workspace-root':
      return n === 1 ? '/workspace/project' : `/workspace/project-${n}`;
    case 'external-path':
      return `<EXTERNAL_PATH_${n}>`;
    case 'email':
      return `email-${n}@users.noreply.github.com`;
    case 'aws-account-id':
      return `<ACCOUNT_ID_${n}>`;
    case 'aws-access-key-id':
      return `<REDACTED_AWS_KEY_${n}>`;
    case 'github-token':
      return `<REDACTED_GH_TOKEN_${n}>`;
    case 'api-key':
      return `<REDACTED_API_KEY_${n}>`;
    case 'private-key':
      return `<REDACTED_PRIVATE_KEY_${n}>`;
    case 'secret-value':
      return `<REDACTED_SECRET_${n}>`;
    case 'opaque-signature':
      // Fixed: the blob has no use for a reader, so the values are not told apart (7.12).
      return SIGNATURE_PLACEHOLDER;
  }
}

// The state of one `sanitize` run. It is the only place where original values are kept, and it is not exported by the
// package, so a report cannot hold one.
export interface Allocator {
  // The placeholder for `original` in `category`; counts one replacement.
  take(category: SanitizeCategory, original: string): string;
  // Gives `original` its number now, without counting a replacement (the order of learning of a root, design 9.5).
  reserve(category: SanitizeCategory, original: string): void;
  // Replacements made, per category.
  counts(): Record<SanitizeCategory, number>;
  // Distinct original values that were replaced, per category.
  distinct(): Record<SanitizeCategory, number>;
}

const zero = (): Record<SanitizeCategory, number> => Object.fromEntries(CATEGORIES.map((c) => [c, 0])) as Record<SanitizeCategory, number>;

export function createAllocator(): Allocator {
  const numbers = new Map<SanitizeCategory, Map<string, number>>(CATEGORIES.map((c) => [c, new Map<string, number>()]));
  const used = new Map<SanitizeCategory, Set<string>>(CATEGORIES.map((c) => [c, new Set<string>()]));
  const replaced = zero();
  const numberOf = (category: SanitizeCategory, original: string): number => {
    const values = numbers.get(category) as Map<string, number>;
    let n = values.get(original);
    if (n === undefined) {
      n = values.size + 1;
      values.set(original, n);
    }
    return n;
  };
  return {
    take(category, original) {
      const n = numberOf(category, original);
      (used.get(category) as Set<string>).add(original);
      replaced[category]++;
      return placeholderOf(category, n);
    },
    reserve(category, original) {
      numberOf(category, original);
    },
    counts: () => ({ ...replaced }),
    distinct: () => Object.fromEntries(CATEGORIES.map((c) => [c, (used.get(c) as Set<string>).size])) as Record<SanitizeCategory, number>,
  };
}

// --- the patterns (scripts/scan.mjs) ---

export const GITHUB_TOKEN = /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})\b/g;
export const API_KEY = /\bsk-[A-Za-z0-9_-]{20,}/g;
export const AWS_ACCESS_KEY_ID = /\b(?:AKIA|ASIA|AGPA|AIDA|AROA|ANPA|ANVA|AIPA)[A-Z0-9]{16}\b/g;
// The local part is bounded (64 characters, the longest that exists), so that a long run of address characters is not
// tried from every position of the run.
export const EMAIL = /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const NOREPLY = /@users\.noreply\.github\.com$/i;
// The identifier after key, token or secret is bounded for the same reason. The capture is the last part of the match.
export const SECRET_VALUE = /(?:key|token|secret)\w{0,200}["']?\s{0,20}[:=]\s{0,20}["']?([A-Za-z0-9+/_=-]{32,})/gi;
export const SECRET_MIN_ENTROPY = 3.5;
export const BEGIN_PRIVATE_KEY = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/g;
export const END_PRIVATE_KEY = /-----END (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/g;

// Shannon entropy in bits per character, over code points (as the scan computes it).
export function entropy(s: string): number {
  const counts = new Map<string, number>();
  let length = 0;
  for (const c of s) {
    counts.set(c, (counts.get(c) ?? 0) + 1);
    length++;
  }
  let h = 0;
  for (const n of counts.values()) {
    const p = n / length;
    h -= p * Math.log2(p);
  }
  return h;
}

export const isNoreply = (address: string): boolean => NOREPLY.test(address);

// --- replacements ---

// Replaces each private key block that lies inside one string: from the BEGIN marker to the next END marker, newlines
// included. A BEGIN marker with no END marker after it is replaced alone. The END marker is looked for once: when none
// follows one BEGIN marker, none follows a later one, so the work is linear in the text.
export function redactPrivateKeys(text: string, alloc: Allocator): string {
  if (!text.includes('PRIVATE KEY')) return text;
  const begin = new RegExp(BEGIN_PRIVATE_KEY.source, 'g');
  const end = new RegExp(END_PRIVATE_KEY.source, 'g');
  let out = '';
  let position = 0;
  let noEnd = false;
  for (let m = begin.exec(text); m !== null; m = begin.exec(text)) {
    const start = m.index;
    const afterBegin = start + m[0].length;
    let stop = afterBegin;
    if (!noEnd) {
      end.lastIndex = afterBegin;
      const e = end.exec(text);
      if (e === null) noEnd = true;
      else stop = e.index + e[0].length;
    }
    out += text.slice(position, start) + alloc.take('private-key', text.slice(start, stop));
    position = stop;
    begin.lastIndex = stop;
  }
  return out + text.slice(position);
}

export function redactGithubTokens(text: string, alloc: Allocator): string {
  return text.replace(GITHUB_TOKEN, (m) => alloc.take('github-token', m));
}

export function redactApiKeys(text: string, alloc: Allocator): string {
  return text.replace(API_KEY, (m) => alloc.take('api-key', m));
}

export function redactAwsAccessKeys(text: string, alloc: Allocator): string {
  return text.replace(AWS_ACCESS_KEY_ID, (m) => alloc.take('aws-access-key-id', m));
}

export function redactEmails(text: string, alloc: Allocator): string {
  if (!text.includes('@')) return text;
  return text.replace(EMAIL, (m) => (isNoreply(m) ? m : alloc.take('email', m)));
}

// The value after key, token or secret: replaces the captured run, and keeps the key and the separator before it.
export function redactSecretValues(text: string, alloc: Allocator): string {
  return text.replace(SECRET_VALUE, (m, value: string) => (entropy(value) >= SECRET_MIN_ENTROPY ? m.slice(0, m.length - value.length) + alloc.take('secret-value', value) : m));
}

const ACCOUNT_KEYWORD = /\b(?:aws|account)\b/gi;
const TWELVE_DIGITS = /(?<!\d)\d{12}(?!\d)/g;
const ACCOUNT_WINDOW = 40;

// The 12-digit numbers in `line` that have the word aws or account within 40 characters on the same line, before or
// after (the scan's rule): [start, end) of each.
export function accountIdSpans(line: string): [number, number][] {
  const keywords: [number, number][] = [];
  for (const k of line.matchAll(ACCOUNT_KEYWORD)) keywords.push([k.index, k.index + k[0].length]);
  if (keywords.length === 0) return [];
  const spans: [number, number][] = [];
  for (const n of line.matchAll(TWELVE_DIGITS)) {
    const start = n.index;
    const stop = start + n[0].length;
    const near = keywords.some(([ks, ke]) => {
      if (ke <= start) return start - ke <= ACCOUNT_WINDOW && !line.slice(ke, start).includes('\n');
      if (ks >= stop) return ks - stop <= ACCOUNT_WINDOW && !line.slice(stop, ks).includes('\n');
      return false;
    });
    if (near) spans.push([start, stop]);
  }
  return spans;
}

export function redactAccountIds(line: string, alloc: Allocator): string {
  const spans = accountIdSpans(line);
  if (spans.length === 0) return line;
  let out = '';
  let position = 0;
  for (const [start, stop] of spans) {
    out += line.slice(position, start) + alloc.take('aws-account-id', line.slice(start, stop));
    position = stop;
  }
  return out + line.slice(position);
}

// An object member whose key ends in key, token or secret (and word characters after it) has its string value taken as
// the value after that key: the scan sees `"apiKey": "..."` as one match across the key and the value (design 9.5).
const SECRET_KEY_NAME = /(?:key|token|secret)\w{0,200}$/i;
const LEADING_SECRET_RUN = /^[A-Za-z0-9+/_=-]{32,}/;

export function redactValueOfSecretKey(key: string, value: string, alloc: Allocator): string {
  if (!SECRET_KEY_NAME.test(key)) return value;
  const run = LEADING_SECRET_RUN.exec(value);
  if (run === null || entropy(run[0]) < SECRET_MIN_ENTROPY) return value;
  return alloc.take('secret-value', run[0]) + value.slice(run[0].length);
}

// Every secret-shaped replacement, in the fixed order of design 9.1, repeated while the text still changes (at most 16
// rounds), so that the result is a fixed point (7.5). Account ids are included unless `accountIds` is false: a JSON
// line looks for them in the finished line, across keys and values.
export function redactSecrets(text: string, alloc: Allocator, options: { readonly accountIds?: boolean } = {}): string {
  const accountIds = options.accountIds !== false;
  let current = text;
  for (let round = 0; round < 16; round++) {
    let next = redactPrivateKeys(current, alloc);
    next = redactGithubTokens(next, alloc);
    next = redactApiKeys(next, alloc);
    next = redactAwsAccessKeys(next, alloc);
    next = redactEmails(next, alloc);
    if (accountIds) next = redactAccountIds(next, alloc);
    next = redactSecretValues(next, alloc);
    if (next === current) return next;
    current = next;
  }
  return current;
}
