// The path categories of the sanitizer (design 9.5; requirements 7.2, 7.3, 7.6, 7.11): workspace roots, mounted volumes
// and home directories. The patterns are copies of the path rules of `scripts/scan.mjs`.


import type { Allocator } from './patterns.js';

// A name segment that holds a placeholder character (<name>, $USER, {user}, *) is not a real name (as in the scan).
const NAME = String.raw`[^/\\\s<$\{*"'` + '`' + String.raw`]+`;

// The three home path shapes are one regular expression, so that the n-th user folder is the n-th that appears in the
// text, whatever its shape (7.3). Windows: one or two backslashes per separator, as plain paths and paths inside JSON
// strings have them.
const HOME = new RegExp(String.raw`/Users/(?<mac>${NAME})/|/home/(?<linux>${NAME})/|(?<drive>[A-Za-z]):\\{1,2}Users\\{1,2}(?<win>${NAME})(?<sep>\\{1,2})`, 'g');
// A mounted volume and everything after it, up to a character that cannot be part of a path in running text.
const EXTERNAL = new RegExp(String.raw`/Volumes/${NAME}/[^\s"'` + '`' + String.raw`<>\\,;()\[\]]*`, 'g');

// --- roots ---

const PLACEHOLDER_ROOT = /^\/workspace\/project(?:-\d+)?$/;
const DRIVE_ROOT = /^[A-Za-z]:[\\/]/;

// The root without trailing separators, or null when it cannot be used: not absolute, nothing after the drive or the
// first slash, already a placeholder, or an ancestor of the placeholder (`/` and `/workspace`), which would match inside
// the placeholder and so break idempotency.
export function normaliseRoot(root: string): string | null {
  if (typeof root !== 'string') return null;
  const trimmed = root.replace(/[\\/]+$/, '');
  const windows = DRIVE_ROOT.test(root);
  if (!windows && !root.startsWith('/')) return null;
  if (windows ? trimmed.length <= 2 : trimmed === '') return null;
  if (PLACEHOLDER_ROOT.test(trimmed) || trimmed === '/workspace') return null;
  if (trimmed.includes('\u0000') || trimmed.length > 4096) return null;
  return trimmed;
}

export const isPlaceholderRoot = (value: string): boolean => PLACEHOLDER_ROOT.test(value);

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

// A regular expression for a root as whole path segments. A Windows root matches one or two separators of either kind
// between its segments, so one learned value finds the plain and the JSON-escaped spelling.
function rootPattern(root: string): RegExp {
  const windows = DRIVE_ROOT.test(root);
  const segments = root.split(windows ? /[\\/]+/ : '/').filter((s, i) => (windows ? true : i > 0 || s !== '')).map(escapeRegExp);
  const body = windows ? segments.join(String.raw`[\\/]{1,2}`) : `/${segments.join('/')}`;
  return new RegExp(String.raw`(?<![A-Za-z0-9_.~-])${body}(?![A-Za-z0-9_-]|\.[A-Za-z0-9_])`, 'g');
}

export interface RootTable {
  // The roots that were kept, in the order of learning.
  readonly roots: readonly string[];
  replace(text: string): string;
}

export function createRootTable(candidates: readonly string[], alloc: Allocator): RootTable {
  const roots: string[] = [];
  for (const candidate of candidates) {
    const root = normaliseRoot(candidate);
    if (root !== null && !roots.includes(root)) {
      roots.push(root);
      alloc.reserve('workspace-root', root);
    }
  }
  // Longest first, so that a root inside another is not hidden by it.
  const ordered = roots.map((root) => ({ root, pattern: rootPattern(root) })).sort((a, b) => b.root.length - a.root.length);
  return {
    roots,
    replace(text) {
      let out = text;
      for (const { root, pattern } of ordered) out = out.replace(pattern, () => alloc.take('workspace-root', root));
      return out;
    },
  };
}

// --- external and home paths ---

export function redactExternalPaths(text: string, alloc: Allocator): string {
  if (!text.includes('/Volumes/')) return text;
  return text.replace(EXTERNAL, (m) => alloc.take('external-path', m));
}

export function redactHomePaths(text: string, alloc: Allocator): string {
  if (!text.includes('Users') && !text.includes('/home/')) return text;
  return text.replace(HOME, (...args: unknown[]) => {
    const g = args[args.length - 1] as { mac?: string; linux?: string; drive?: string; win?: string; sep?: string };
    if (g.mac !== undefined) return `${alloc.take('home-path', `/Users/${g.mac}`)}/`;
    if (g.linux !== undefined) return `${alloc.take('home-path', `/home/${g.linux}`)}/`;
    return `${alloc.take('home-path', `${(g.drive as string).toUpperCase()}:\\Users\\${g.win as string}`)}${g.sep as string}`;
  });
}

// Roots, then mounted volumes, then home folders, repeated while the text changes (at most 16 rounds) so that the result
// is a fixed point (7.5).
export function redactPaths(text: string, alloc: Allocator, roots: RootTable): string {
  let current = text;
  for (let round = 0; round < 16; round++) {
    let next = roots.replace(current);
    next = redactExternalPaths(next, alloc);
    next = redactHomePaths(next, alloc);
    if (next === current) return next;
    current = next;
  }
  return current;
}

