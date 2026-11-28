// The conformance profile that the recordings settle (design 8.1, 8.6.2). Each field is filled by the task that reads its
// rows; a field that no row settles stays PENDING. Task 40 makes this the profile of the public evaluator.
//
// Hand-written from the rows of `conformance/table.json`. A test checks that every filled field cites rows that exist and
// names exactly their Kiro versions (`citationProblems`), and the replay harness runs every row through the code.

import { DEFAULT_PROFILE } from './profile.js';
import type { ConformanceProfile } from './profile.js';

const CLI = ['kiro-cli 3.5.0'] as const;

// The row ids CT-AREA-from to CT-AREA-to.
const range = (area: string, from: number, to: number): string[] => Array.from({ length: to - from + 1 }, (_, i) => `CT-${area}-${String(from + i).padStart(3, '0')}`);

export const RECORDED_PROFILE: ConformanceProfile = {
  ...DEFAULT_PROFILE,
  // P1: the built-in default when no rule applies. `fs_read` allows inside the workspace and asks outside it; `fs_write` asks
  // in both places. The same in both modes: in a headless run the ask is cancelled, which the Verdict says as `unanswered`.
  noMatch: { value: { fs_read: { inside: 'allow', outside: 'ask' }, fs_write: { inside: 'ask', outside: 'ask' } }, rows: range('NOMATCH', 1, 6), versions: CLI },
  // P2: the scopes the rows show are `user` and `workspace`. Neither overrides the other: the more restrictive effect won in
  // both pairs (an allow in user against an ask in workspace; a deny in user against an allow in workspace). Scope stays a
  // label, so the value is null. The session scope and the scopes that only the documentation names are not recorded.
  scopes: { value: null, rows: ['CT-SCOPE-001', 'CT-SCOPE-002', 'CT-PRECEDENCE-001', 'CT-PRECEDENCE-002', 'CT-PRECEDENCE-003'], versions: CLI },
  // P5: in a headless run an evaluate rule is not active: the record is that of no rule (CT-HEADLESS-008). Not recorded: evaluate
  // in the IDE, and an evaluate rule next to another rule in a headless run (assumed to be skipped the same way).
  headlessEvaluate: { value: 'skipped', rows: ['CT-HEADLESS-008'], versions: CLI },
  // P7: a top-level mapping; an unknown top-level key, anchors and aliases and policies: are accepted; a bare list and an
  // unquoted `*` pattern are refused. The YAML version is not recorded.
  // P3, path normalisation: a path inside the workspace is named relative to it, with ./ and // removed and .. resolved; a
  // path that leaves it through .. is named as an absolute path; ~ is kept as given and is outside. Not recorded: a path that
  // ends in a slash, and matching any pattern against a path outside the workspace.
  path: {
    value: { relativeToRoot: true, dropDotSegments: true, resolveDotDot: true, collapseSeparators: true, stripTrailingSlash: null, tilde: 'as-given-outside', outsideMatching: 'unrecorded' },
    rows: range('PATH', 1, 10),
    versions: CLI,
  },
  // P3, glob dialect: a star does not cross a slash in a pattern that has one, a pattern with no slash matches at any depth,
  // case is ignored, a name that starts with a dot is matched, `?`, classes (also negated) and braces are as in a shell, a
  // pattern with no wildcard matches what is below it, a trailing slash names the folder, a leading ./ is dropped. Backslash
  // escapes are not recorded: the value of `escapes` is a placeholder, and a pattern that uses one is not assessed.
  glob: {
    value: {
      caseSensitive: false,
      dot: true,
      braces: true,
      classes: true,
      question: true,
      escapes: false,
      implicitChildren: true,
      trailingSlash: 'children',
      unanchored: true,
      dropDotSegments: true,
    },
    rows: [...range('GLOB', 1, 26), ...range('PATH', 1, 9)],
    versions: CLI,
  },
  // The pattern features that no row covers (decision P3).
  unverifiedFeatures: ['absolute', 'empty-segment', 'escape', 'parent-segment', 'tilde'],
  // P8: what Kiro does with a defective rule or file. It refuses the whole file for a single string as match, an unknown
  // effect, a missing capability, an unknown key and a syntax error, and denies every tool call, reads included. It does not
  // refuse it for an unknown capability (the rule has no effect) or an unparseable pattern.
  invalidRules: { value: null, rows: ['CT-FILE-001', 'CT-FILE-003', 'CT-FILE-004', 'CT-FILE-005', 'CT-FILE-006', 'CT-FILE-007', 'CT-FILE-009', 'CT-FILE-013'], versions: CLI },
  layout: { value: null, rows: ['CT-FILE-008', 'CT-FILE-010', 'CT-FILE-011', 'CT-FILE-012', 'CT-FILE-013', 'CT-FILE-014', 'CT-FILE-015'], versions: CLI },
};
