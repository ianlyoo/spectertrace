// Path normalisation (design 7.4 step 5; requirements 5.1, 5.18).
//
// A request path is rewritten under a policy before it is matched against globs, and the same pass says whether the path
// is inside the workspace. The policy is data (`PathPolicy`, decision P3): which rewrites Kiro does is a recorded fact,
// not a choice made here. Whether a path is inside the workspace is not a policy: it is a fact about the file system, so
// it is always computed with `..` resolved, whatever the policy says about rewriting.
//
// Pure: no file system, no home folder, no clock. A path that would need one of them is reported, not guessed.

import type { PathPolicy } from './profile.js';

// `unrecorded`: no Conformance row shows what Kiro does with this path (the evaluator says `conformance-pending`).
export type PathCode = 'no-workspace-root' | 'bad-path' | 'unrecorded';

export type NormalisedPath =
  | {
      readonly ok: true;
      // The text that the globs are matched against.
      readonly path: string;
      // Whether the path names something inside the workspace root (the root itself is not a path that can be matched).
      readonly inside: boolean;
    }
  | { readonly ok: false; readonly code: PathCode; readonly reason: string };

const failure = (code: PathCode, reason: string): NormalisedPath => ({ ok: false, code, reason });

// A Windows drive (`C:`) or a UNC or backslash-rooted path: these need rules about a file system that Core does not model.
const WINDOWS_STYLE = /^(?:[A-Za-z]:|\\\\|\\)/;

// The segments of a path with `.` and empty segments removed and `..` resolved. A `..` that goes above the start stays
// when `keepAbove` is true (a relative path), and is dropped otherwise (an absolute path cannot go above `/`).
function resolved(segments: readonly string[], keepAbove: boolean): string[] {
  const out: string[] = [];
  for (const s of segments) {
    if (s === '' || s === '.') continue;
    if (s === '..') {
      if (out.length > 0 && out[out.length - 1] !== '..') out.pop();
      else if (keepAbove) out.push('..');
      continue;
    }
    out.push(s);
  }
  return out;
}

// The segments that the policy leaves in place (design 7.4 step 5).
function rewritten(raw: string, absolute: boolean, policy: PathPolicy): string[] {
  let segments = raw.split('/');
  if (absolute) segments = segments.slice(1);
  const endsWithSlash = segments.length > 1 && segments[segments.length - 1] === '';
  if (policy.stripTrailingSlash && endsWithSlash) segments = segments.slice(0, -1);
  const out: string[] = [];
  segments.forEach((s, i) => {
    const last = i === segments.length - 1;
    if (s === '') {
      // An empty segment is kept only when the policy does not collapse separators, or as the one that marks a trailing slash.
      if (!policy.collapseSeparators || (last && endsWithSlash && !policy.stripTrailingSlash)) out.push('');
      return;
    }
    if (s === '.' && policy.dropDotSegments) return;
    if (s === '..' && policy.resolveDotDot) {
      if (out.length > 0 && out[out.length - 1] !== '..') out.pop();
      else if (!absolute) out.push('..');
      return;
    }
    out.push(s);
  });
  return out;
}

export function normalisePath(policy: PathPolicy, raw: string, workspaceRoot: string | null): NormalisedPath {
  if (raw.startsWith('~')) {
    if (policy.tilde === 'unsupported') return failure('bad-path', 'the path starts with "~", which needs a home folder that the request does not carry');
    // Kiro names such a path as it was given and does not count it as inside the workspace (CT-PATH-009).
    if (policy.tilde === 'as-given-outside') return { ok: true, path: raw, inside: false };
  }
  if (WINDOWS_STYLE.test(raw)) return failure('bad-path', 'the path is written in Windows style, which is not modelled');
  if (policy.stripTrailingSlash === null && raw.length > 1 && raw.endsWith('/')) {
    return failure('unrecorded', 'the path ends in a slash, and no Conformance row shows what Kiro does with that (decision P3)');
  }

  const absolute = raw.startsWith('/');
  const root = workspaceRoot === null || workspaceRoot === '' ? null : workspaceRoot;
  if (root !== null && (!root.startsWith('/') || WINDOWS_STYLE.test(root))) {
    return failure('no-workspace-root', 'the workspace root of the request is not an absolute POSIX path');
  }
  if (absolute && root === null) {
    return failure('no-workspace-root', 'the path is absolute and the request has no workspace root to compare it with');
  }

  // Inside or outside, from the fully resolved path. A relative path is read from the workspace root.
  let inside: boolean;
  let rootSegments: string[] = [];
  if (absolute) {
    rootSegments = resolved((root as string).split('/'), false);
    const pathSegments = resolved(raw.split('/'), false);
    inside = pathSegments.length >= rootSegments.length && rootSegments.every((s, i) => pathSegments[i] === s);
  } else {
    const relative = resolved(raw.split('/'), true);
    inside = relative[0] !== '..';
    if (!inside && policy.resolveDotDot) {
      // Kiro names a path that leaves the workspace through .. as an absolute path (CT-PATH-008).
      if (root === null) return failure('no-workspace-root', 'the path leaves the workspace and the request has no workspace root to name it from');
      const named = resolved([...resolved(root.split('/'), false), ...raw.split('/')], false);
      return { ok: true, path: `/${named.join('/')}`, inside: false };
    }
  }

  const kept = rewritten(raw, absolute, policy);
  if (absolute && inside && policy.relativeToRoot && kept.length >= rootSegments.length && rootSegments.every((s, i) => kept[i] === s)) {
    // What the policy left of the path, below the root. When the policy left a `..` that the root prefix does not
    // match literally, the path stays absolute (below).
    const rest = kept.slice(rootSegments.length);
    if (rest.every((s) => s === '')) return failure('bad-path', 'the path names the workspace root itself, which a rule path cannot name');
    return { ok: true, path: rest.join('/'), inside: true };
  }
  const text = (absolute ? '/' : '') + kept.join('/');
  if (text === '') return failure('bad-path', 'the path is empty once it is rewritten (it names the workspace root itself)');
  return { ok: true, path: text, inside };
}
