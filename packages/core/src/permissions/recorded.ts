// The conformance profile that the recordings settle (design 8.1, 8.6.2). Each field is filled by the task that reads its
// rows; a field that no row settles stays PENDING. Task 40 makes this the profile of the public evaluator.
//
// Hand-written from the rows of `conformance/table.json`. A test checks that every filled field cites rows that exist and
// names exactly their Kiro versions (`citationProblems`), and the replay harness runs every row through the code.

import { PENDING_PROFILE } from './profile.js';
import type { ConformanceProfile } from './profile.js';

const CLI = ['kiro-cli 3.5.0'] as const;

// The row ids CT-AREA-from to CT-AREA-to.
const range = (area: string, from: number, to: number): string[] => Array.from({ length: to - from + 1 }, (_, i) => `CT-${area}-${String(from + i).padStart(3, '0')}`);

export const RECORDED_PROFILE: ConformanceProfile = {
  ...PENDING_PROFILE,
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
  // P4, the tool table: one entry for each tool name that a row records. Two rows that name the same tool (CT-CAPMAP-010 and 015,
  // 011 and 016) agree on the capability, and the entry carries the row that gives the argument key. Rows that rest on the
  // vendor document are in too (008 to 014). A tool with no path to evaluate is `pathless`. Open: the capability of
  // grep_search, remote_web_search and web_fetch (vendor document only), the argument key of the IDE read_file, and the four
  // spec tools (listed as unverified, so they are not here).
  tools: {
    value: [
      { id: 'CT-CAPMAP-001', nameSource: 'acp-title', toolName: 'Read File', capability: 'fs_read', argument: { kind: 'path', key: 'path' } },
      { id: 'CT-CAPMAP-002', nameSource: 'acp-title', toolName: 'Replace in File', capability: 'fs_write', argument: { kind: 'path', key: 'path' } },
      { id: 'CT-CAPMAP-003', nameSource: 'acp-title', toolName: 'Write File', capability: 'fs_write', argument: { kind: 'path', key: 'path' } },
      { id: 'CT-CAPMAP-004', nameSource: 'ide-tool-id', toolName: 'read_file', capability: 'fs_read', argument: null },
      { id: 'CT-CAPMAP-005', nameSource: 'ide-tool-id', toolName: 'str_replace', capability: 'fs_write', argument: null },
      { id: 'CT-CAPMAP-006', nameSource: 'ide-tool-id', toolName: 'fs_write', capability: 'fs_write', argument: null },
      { id: 'CT-CAPMAP-007', nameSource: 'ide-tool-id', toolName: 'run_command', capability: 'shell', argument: null, pathless: true },
      { id: 'CT-CAPMAP-008', nameSource: 'ide-tool-name', toolName: 'read_file', capability: 'fs_read', argument: null },
      { id: 'CT-CAPMAP-009', nameSource: 'ide-tool-name', toolName: 'grep_search', capability: 'fs_read', argument: null, pathless: true },
      { id: 'CT-CAPMAP-015', nameSource: 'ide-tool-name', toolName: 'fs_write', capability: 'fs_write', argument: { kind: 'path', key: 'path' } },
      { id: 'CT-CAPMAP-016', nameSource: 'ide-tool-name', toolName: 'str_replace', capability: 'fs_write', argument: { kind: 'path', key: 'path' } },
      { id: 'CT-CAPMAP-012', nameSource: 'ide-tool-name', toolName: 'execute_bash', capability: 'shell', argument: null, pathless: true },
      { id: 'CT-CAPMAP-013', nameSource: 'ide-tool-name', toolName: 'remote_web_search', capability: 'web_search', argument: null, pathless: true },
      { id: 'CT-CAPMAP-014', nameSource: 'ide-tool-name', toolName: 'web_fetch', capability: 'web_fetch', argument: null, pathless: true },
      { id: 'CT-CAPMAP-017', nameSource: 'ide-tool-id', toolName: 'code', capability: 'fs_read', argument: null, pathless: true },
      { id: 'CT-CAPMAP-018', nameSource: 'acp-title', toolName: 'Code Intelligence', capability: 'fs_read', argument: null, pathless: true },
    ],
    rows: range('CAPMAP', 1, 18),
    versions: ['kiro-cli 3.5.0', 'Kiro IDE 1.5.11'],
  },
  // P6: an explicit deny in a headless run is a failed tool call whose message names the rule, with no permission events; a
  // cancelled ask has the cancelled outcome (CT-HEADLESS-001 to 007, CT-NOMATCH-002 to 006). No code reads the value.
  headlessDeny: { value: null, rows: ['CT-PRECEDENCE-003', 'CT-SCOPE-002', ...range('HEADLESS', 1, 7), ...range('NOMATCH', 2, 6)], versions: CLI },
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
  // The shapes that Kiro was seen to treat as recorded (7.7): a rule of that exact shape applied in a row, and the request
  // echoed it or its effect was observed, in the CLI, headless. No fs_read shape (no row shows an fs_read rule applying), and
  // no evaluate rule or empty match (one headless row each, CT-HEADLESS-008 and CT-FILE-002). The IDE rows are not used.
  checkedShapes: [
    { shape: { capability: 'fs_write', effect: 'ask', match: 'absent', exclude: 'absent' }, versions: CLI, rows: range('HEADLESS', 1, 4) },
    { shape: { capability: 'fs_write', effect: 'ask', match: ['literal'], exclude: 'absent' }, versions: CLI, rows: ['CT-PRECEDENCE-001', 'CT-PRECEDENCE-002', 'CT-SCOPE-001', 'CT-FILE-011', 'CT-FILE-015'] },
    { shape: { capability: 'fs_write', effect: 'ask', match: ['dotfile'], exclude: 'absent' }, versions: CLI, rows: range('HEADLESS', 5, 7) },
    { shape: { capability: 'fs_write', effect: 'allow', match: ['globstar'], exclude: 'absent' }, versions: CLI, rows: ['CT-EFFECT-001', 'CT-EFFECT-002', 'CT-EFFECT-003', 'CT-NOMATCH-001'] },
    { shape: { capability: 'fs_write', effect: 'deny', match: ['literal'], exclude: 'absent' }, versions: CLI, rows: ['CT-PRECEDENCE-003', 'CT-SCOPE-002'] },
    { shape: { capability: 'fs_write', effect: 'allow', match: ['globstar'], exclude: ['globstar'] }, versions: CLI, rows: ['CT-EFFECT-006'] },
  ],
  // P8: what Kiro does with a defective rule or file. It refuses the whole file for a single string as match, an unknown
  // effect, a missing capability, an unknown key and a syntax error, and denies every tool call, reads included. It does not
  // refuse it for an unknown capability (the rule has no effect) or an unparseable pattern.
  invalidRules: { value: null, rows: ['CT-FILE-001', 'CT-FILE-003', 'CT-FILE-004', 'CT-FILE-005', 'CT-FILE-006', 'CT-FILE-007', 'CT-FILE-009', 'CT-FILE-013'], versions: CLI },
  // A file with one of these defects was refused, and every tool call was denied, reads included (5.25).
  refusedFile: { value: null, rows: ['CT-FILE-001', 'CT-FILE-003', 'CT-FILE-005', 'CT-FILE-007', 'CT-FILE-008', 'CT-FILE-009', 'CT-FILE-013'], versions: CLI },
  layout: { value: null, rows: ['CT-FILE-008', 'CT-FILE-010', 'CT-FILE-011', 'CT-FILE-012', 'CT-FILE-013', 'CT-FILE-014', 'CT-FILE-015'], versions: CLI },
};
