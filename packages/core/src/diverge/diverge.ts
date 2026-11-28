// Divergence (design 10; requirements 8.1 to 8.8): two rule sets, one recorded run, and the first request on which
// they give different results.

import type { Event } from '../contract/event.js';
import type { SourcePointer } from '../contract/source.js';
import { evaluateWith, flagsOf } from '../permissions/evaluate.js';
import type { Request, Verdict } from '../permissions/evaluate.js';
import { DEFAULT_PROFILE } from '../permissions/default.js';
import type { ConformanceProfile } from '../permissions/profile.js';
import { extractRequests } from '../permissions/requests.js';
import type { ExtractOptions } from '../permissions/requests.js';
import type { Mode, RuleSet } from '../permissions/rules.js';

export interface DivergeInput {
  readonly a: RuleSet;
  readonly b: RuleSet;
  // Valid Events (the output of an adapter, or checked by `validateEvents`).
  readonly events: readonly Event[];
  readonly mode: Mode;
  // Overrides the workspace root that the log shows (5.18). Absent: use the log's. `null`: there is none.
  readonly workspaceRoot?: string | null;
}

export interface DivergenceRow {
  // 0-based over all rows.
  readonly index: number;
  // The first tool_call Event of the call.
  readonly eventOrder: number;
  readonly source: SourcePointer;
  // null when no Request could be built from the call (8.5).
  readonly request: Request | null;
  readonly a: Verdict;
  readonly b: Verdict;
  // False when either side is `cannot-assess` or the Request could not be built (8.3).
  readonly comparable: boolean;
  // Comparable, and the two Verdict effects are not the same string (8.2).
  readonly differs: boolean;
  readonly notComparableReason: string | null;
  // The id of the declared tool row that built the Request, or null (design 5.10).
  readonly declaredRow: string | null;
}

export interface DivergenceResult {
  readonly rows: readonly DivergenceRow[];
  // The index of the first row that differs (8.2), or null.
  readonly firstDifference: number | null;
  readonly differingCount: number;
  readonly notComparableCount: number;
}

const NO_FLAGS = { invalidRulesPresent: false, unmodelledPresent: false };

const why = (side: string, v: Extract<Verdict, { status: 'cannot-assess' }>): string => `rule set ${side}: ${v.code}: ${v.reason}`;

// Says in the reason that the tool mapping is declared by the adapter (13.7). The evaluator is not changed.
const declare = (v: Verdict, id: string | null): Verdict =>
  id === null ? v : { ...v, reason: `${v.reason} The tool mapping for this request is declared by the adapter (${id}), not recorded in Kiro.` };
// Runs `a` and `b` over the tool calls of `events` under `profile`. Rows come in the order that the calls start (8.1).
export function divergeWith(profile: ConformanceProfile, input: DivergeInput): DivergenceResult {
  const { a, b, events, mode } = input;
  const options: ExtractOptions = input.workspaceRoot === undefined ? { declared: profile.declaredTools } : { workspaceRoot: input.workspaceRoot, declared: profile.declaredTools };
  const extracted = extractRequests(events, profile.tools, options);
  const flagsA = flagsOf(a) ?? NO_FLAGS;
  const flagsB = flagsOf(b) ?? NO_FLAGS;
  const rows: DivergenceRow[] = extracted.map((row, index): DivergenceRow => {
    const base = { index, eventOrder: row.eventOrder, source: row.source, declaredRow: row.declaredRow };
    if (!row.result.ok) {
      const { code, reason } = row.result;
      const cannot = (flags: typeof NO_FLAGS): Verdict => ({ status: 'cannot-assess', code, reason, invalidRulesPresent: flags.invalidRulesPresent, unmodelledPresent: flags.unmodelledPresent });
      return { ...base, request: null, a: cannot(flagsA), b: cannot(flagsB), comparable: false, differs: false, notComparableReason: `${code}: ${reason}` };
    }
    const request = row.result.request;
    const va = declare(evaluateWith(profile, a, request, mode), row.declaredRow);
    const vb = declare(evaluateWith(profile, b, request, mode), row.declaredRow);
    if (va.status === 'effect' && vb.status === 'effect') {
      return { ...base, request, a: va, b: vb, comparable: true, differs: va.effect !== vb.effect, notComparableReason: null };
    }
    const reasons: string[] = [];
    if (va.status === 'cannot-assess') reasons.push(why('A', va));
    if (vb.status === 'cannot-assess') reasons.push(why('B', vb));
    return { ...base, request, a: va, b: vb, comparable: false, differs: false, notComparableReason: reasons.join('; ') };
  });
  const first = rows.find((r) => r.differs);
  return {
    rows,
    firstDifference: first === undefined ? null : first.index,
    differingCount: rows.filter((r) => r.differs).length,
    notComparableCount: rows.filter((r) => !r.comparable).length,
  };
}

// What two rule sets do on the same recorded run, by the conformance profile of this build.
export function diverge(input: DivergeInput): DivergenceResult {
  return divergeWith(DEFAULT_PROFILE, input);
}

