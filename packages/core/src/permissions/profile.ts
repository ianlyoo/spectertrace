// The conformance profile (design 8.1, 7.7; requirements 5.10, 5.21, 5.22).
//
// The profile is what Core knows about Kiro's behaviour, and where each piece of it came from. Every decision field is
// either `PENDING` or `{ value, rows, versions }`: the value, the Conformance rows that justify it, and the Kiro
// versions of those rows. The evaluator never guesses: when it needs a field that is still pending it says so
// (`conformance-pending`). The default profile has every decision pending, until the tasks that read the recordings
// fill them in.
//
// The profile itself is private to Core. Its public view is `conformanceInfo` and `lookupCheckedShape` (10.9).

import type { ToolNameSource } from '../contract/event.js';
import type { GlobOptions } from './glob.js';
import { readShapeInput, shapeKey, shapeOf } from './shape.js';
import type { PatternFeature } from './glob.js';
import type { CheckedShapeEntry, RuleShape, ShapeInput } from './shape.js';
import { APPROVAL_TOOLS } from './tools.js';
import type { ToolRow } from './tools.js';
import type { Effect } from './rules.js';

export const PENDING = 'PENDING' as const;
export type Pending = typeof PENDING;

export interface Filled<T> {
  readonly value: T;
  // Conformance row ids (CT-AREA-NNN) that justify the value.
  readonly rows: readonly string[];
  // The Kiro versions of those rows, as the rows name them.
  readonly versions: readonly string[];
}

export type Field<T> = Pending | Filled<T>;

// A decision that no code reads a value from yet. Filling it records its rows and versions, so that the profile
// information lists it as settled.
export type Recorded = Field<null>;

export type DecisionId = 'P1' | 'P2' | 'P3' | 'P4' | 'P5' | 'P6' | 'P7' | 'P8';

// How a path is rewritten before it is matched (decision P3). The options are mechanisms; the values come from rows.
export interface PathPolicy {
  // An absolute path under the workspace root is rewritten relative to it.
  readonly relativeToRoot: boolean;
  // `./` segments are removed.
  readonly dropDotSegments: boolean;
  // `a/../b` becomes `b`; a `..` that goes above the start stays.
  readonly resolveDotDot: boolean;
  // `a//b` becomes `a/b`.
  readonly collapseSeparators: boolean;
  // null: no row shows it, so a path that ends in a slash cannot be assessed.
  readonly stripTrailingSlash: boolean | null;
  // `literal`: a `~` is an ordinary character. `unsupported`: expanding it needs a home folder, which a Request does
  // not carry, so a path that starts with `~` cannot be assessed. `as-given-outside`: the path is kept as given and is
  // outside the workspace (CT-PATH-009).
  readonly tilde: 'literal' | 'unsupported' | 'as-given-outside';
  // Whether a pattern is matched against a path outside the workspace, as the absolute path. `unrecorded`: no row shows
  // it, so a Request outside the workspace cannot be assessed when a rule of its capability could apply to it.
  readonly outsideMatching: 'as-given' | 'unrecorded';
}

// The built-in default when no rule applies (decision P1), for each capability, inside and outside the workspace.
export interface NoMatchDefault {
  readonly inside: Effect;
  readonly outside: Effect;
}
export type NoMatchPolicy = Readonly<Record<string, NoMatchDefault>>;

export interface ConformanceProfile {
  // The capabilities that Core evaluates (the launch scope). Not an observation.
  readonly capabilities: readonly string[];
  // P1
  readonly noMatch: Field<NoMatchPolicy>;
  // P2: scope names, and whether one overrides another. No code reads it yet.
  readonly scopes: Recorded;
  // P3
  readonly path: Field<PathPolicy>;
  readonly glob: Field<GlobOptions>;
  // P4
  readonly tools: Field<readonly ToolRow[]>;
  // Rows that an adapter declares, with no recording behind them. Plain data: not a decision, no P-number, no citation, and
  // nothing in `versions`. Tried after `tools`, so a recorded row wins (design 5.10).
  readonly declaredTools: readonly ToolRow[];
  // P5: what an `evaluate` rule does in headless mode. `skipped`: the rule is not active and does not apply (CT-HEADLESS-008).
  readonly headlessEvaluate: Field<'evaluate' | 'unanswered' | 'skipped'>;
  // P6: the shape of an explicit deny in a headless stream. No code reads it yet.
  readonly headlessDeny: Recorded;
  // P7: the layout of the file. The parser reads the observed layout; this records what is still open.
  readonly layout: Recorded;
  // P8: what Kiro does with an invalid rule or file. No code reads it yet.
  readonly invalidRules: Recorded;
  // The rows that show Kiro refusing the whole file for a defect and denying every tool call, reads included (5.25). Not a
  // decision: it gates the verdict `refused-file`, and is `PENDING` only in a profile that cites no such row.
  readonly refusedFile: Recorded;
  // The shapes that Kiro was seen to treat as recorded (7.7).
  readonly checkedShapes: readonly CheckedShapeEntry[];
  // The pattern features that no Conformance row covers. A rule of the Request's capability that has a pattern with one of
  // them cannot be assessed (`conformance-pending`). Not an observation: a list of what the rows leave out.
  readonly unverifiedFeatures: readonly PatternFeature[];
}

// The profile with every decision pending: what the evaluator knew before the recordings. The profile of this build is
// DEFAULT_PROFILE, in default.ts.
export const PENDING_PROFILE: ConformanceProfile = {
  capabilities: ['fs_read', 'fs_write'],
  noMatch: PENDING,
  scopes: PENDING,
  path: PENDING,
  glob: PENDING,
  tools: PENDING,
  declaredTools: APPROVAL_TOOLS,
  headlessEvaluate: PENDING,
  headlessDeny: PENDING,
  layout: PENDING,
  invalidRules: PENDING,
  refusedFile: PENDING,
  checkedShapes: [],
  unverifiedFeatures: [],
};

// One entry for each decision field, in the order that the information lists them.
export type DecisionField = 'noMatch' | 'scopes' | 'path' | 'glob' | 'tools' | 'headlessEvaluate' | 'headlessDeny' | 'layout' | 'invalidRules';

export const DECISIONS: readonly { readonly id: DecisionId; readonly field: DecisionField; readonly summary: string }[] = [
  { id: 'P1', field: 'noMatch', summary: 'the default when no rule applies, for each capability inside and outside the workspace' },
  { id: 'P2', field: 'scopes', summary: 'the scopes, and whether one can override another' },
  { id: 'P3', field: 'path', summary: 'path normalisation' },
  { id: 'P3', field: 'glob', summary: 'glob matching' },
  { id: 'P4', field: 'tools', summary: 'the tool table: which capability each tool call falls under, and which argument holds the path' },
  { id: 'P5', field: 'headlessEvaluate', summary: 'what an evaluate effect does in a headless run' },
  { id: 'P6', field: 'headlessDeny', summary: 'the shape of an explicit deny in a headless stream' },
  { id: 'P7', field: 'layout', summary: 'the layout of permissions.yaml' },
  { id: 'P8', field: 'invalidRules', summary: 'what Kiro does with an invalid rule or file' },
];

// A reason for a verdict that waits for pending fields, naming the fields and the decisions they wait for.
export function pendingReason(fields: readonly DecisionField[]): string {
  const named = fields.map((field) => {
    const d = DECISIONS.find((x) => x.field === field) as (typeof DECISIONS)[number];
    return `${d.summary} (decision ${d.id})`;
  });
  return `the verdict needs Kiro behaviour that is not recorded yet: ${named.join('; ')}`;
}

// --- the public view of the profile (5.21, 5.22) ---

export interface PendingDecision {
  readonly decision: DecisionId;
  readonly field: string;
  readonly summary: string;
}

export interface ConformanceInfo {
  // The Kiro versions of the rows that the filled fields and the checked shapes cite, sorted, without repeats.
  readonly versions: readonly string[];
  readonly checkedShapes: number;
  readonly pending: readonly PendingDecision[];
  // The rows that an adapter declares and no Kiro recording stands behind (13.7), listed apart from the observed ones.
  readonly declaredTools: readonly { id: string; nameSource: ToolNameSource; toolName: string; capability: string }[];
  // The pattern features that no row covers: a rule that uses one cannot be assessed.
  readonly unverifiedFeatures: readonly PatternFeature[];
}

export function infoOf(profile: ConformanceProfile): ConformanceInfo {
  const versions = new Set<string>();
  const pending: PendingDecision[] = [];
  for (const d of DECISIONS) {
    const field = profile[d.field];
    if (field === PENDING) pending.push({ decision: d.id, field: d.field, summary: d.summary });
    else for (const v of field.versions) versions.add(v);
  }
  for (const entry of profile.checkedShapes) for (const v of entry.versions) versions.add(v);
  const declaredTools = profile.declaredTools.map((r) => ({ id: r.id, nameSource: r.nameSource, toolName: r.toolName, capability: r.capability }));
  return { versions: [...versions].sort(), checkedShapes: profile.checkedShapes.length, pending, declaredTools, unverifiedFeatures: [...profile.unverifiedFeatures].sort() };
}

export type ShapeLookup =
  | { readonly checked: true; readonly shape: RuleShape; readonly versions: readonly string[]; readonly rows: readonly string[] }
  | { readonly checked: false; readonly shape: RuleShape | null; readonly reason: 'capability-not-modelled' | 'not-in-profile' | 'not-a-rule' };

export function lookupShapeWith(profile: ConformanceProfile, rule: unknown): ShapeLookup {
  const input: ShapeInput | null = readShapeInput(rule);
  if (input === null) return { checked: false, shape: null, reason: 'not-a-rule' };
  const shape = shapeOf(input);
  if (!profile.capabilities.includes(shape.capability)) return { checked: false, shape, reason: 'capability-not-modelled' };
  const key = shapeKey(shape);
  const entry = profile.checkedShapes.find((e) => shapeKey(e.shape) === key);
  if (entry === undefined) return { checked: false, shape, reason: 'not-in-profile' };
  return { checked: true, shape, versions: [...entry.versions], rows: [...entry.rows] };
}
