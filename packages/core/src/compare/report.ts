// The compare report (design 16.1; requirements 14.2, 14.4, 14.5). One pure function over `diverge`: it builds no Verdict
// of its own. The compare tool prints it, and Wards can adopt it later (design 16.3).

import type { Event } from '../contract/event.js';
import { diverge } from '../diverge/diverge.js';
import type { DivergenceRow } from '../diverge/diverge.js';
import { flagsOf } from '../permissions/evaluate.js';
import type { Verdict } from '../permissions/evaluate.js';
import { workspaceRootOf } from '../permissions/requests.js';
import type { Mode, RuleSet } from '../permissions/rules.js';
import { indexRecorded } from './recorded.js';
import { requestWords } from './words.js';

export type PointReason = 'differ' | 'unanswered';

export interface CompareInput {
  readonly a: RuleSet;
  // Absent or null: compare A with what the log recorded only.
  readonly b?: RuleSet | null;
  // Valid Events (the output of an adapter, or checked by `validateEvents`).
  readonly events: readonly Event[];
  readonly mode: Mode;
  // As in `diverge`: absent means the root of the log, `null` means none, a text overrides.
  readonly workspaceRoot?: string | null;
}

export interface CompareRow {
  // From 1.
  readonly number: number;
  readonly words: string;
  readonly a: Verdict;
  // null when no rule set B was given.
  readonly b: Verdict | null;
  readonly recorded: string;
  readonly comparable: boolean;
  // Always false when there is no B.
  readonly differs: boolean;
  // Set on the row of the divergence point only.
  readonly point: PointReason | null;
  readonly notComparableReason: string | null;
}

export interface CompareSummary {
  readonly headline: string;
  // `compared C, differing D, not comparable M` (with no B: `compared C, not comparable M`). Empty when there are no rows.
  readonly detail: string;
  // The counted not comparable rows by reason, as text. Empty when there are none.
  readonly reasons: string;
}

export interface CompareReport {
  readonly mode: Mode;
  readonly hasB: boolean;
  readonly workspaceRoot: string | null;
  readonly rows: readonly CompareRow[];
  // The request number (from 1) of the first difference over all rows, or null.
  readonly firstDifference: number | null;
  readonly point: { readonly number: number; readonly reason: PointReason } | null;
  readonly counts: {
    readonly requests: number;
    // The rows up to and including the point, or all of them.
    readonly counted: number;
    readonly compared: number;
    readonly differing: number;
    readonly notComparable: number;
  };
  readonly summary: CompareSummary;
  // A rule set that has invalid rules or unmodelled content gives Verdicts that are incomplete (5.13, 5.20).
  readonly incomplete: { readonly a: boolean; readonly b: boolean | null };
}

const NO_REQUEST = 'no request';

const isUnanswered = (v: Verdict): boolean => v.status === 'effect' && v.effect === 'unanswered';

// The reason key of a not comparable row: the codes of the sides that cannot assess, or "no request".
function reasonKey(a: Verdict, b: Verdict | null): string {
  const codes: string[] = [];
  for (const v of [a, b]) if (v !== null && v.status === 'cannot-assess' && !codes.includes(v.code)) codes.push(v.code);
  return codes.length === 0 ? NO_REQUEST : codes.join(' + ');
}

export function compareRun(input: CompareInput): CompareReport {
  const { a, events, mode } = input;
  const b = input.b ?? null;
  const hasB = b !== null;
  const second = b ?? a;
  const result = diverge(input.workspaceRoot === undefined ? { a, b: second, events, mode } : { a, b: second, events, mode, workspaceRoot: input.workspaceRoot });
  const workspaceRoot = input.workspaceRoot === undefined ? workspaceRootOf(events) : input.workspaceRoot;
  const recordedOf = indexRecorded(events);
  const toolNames = new Map<number, string | null>();
  for (const e of events) if (e.kind === 'tool_call') toolNames.set(e.order, e.data.tool === null ? null : e.data.tool.name);

  // The divergence point (Wards' rule): interactive, the first difference; headless, the smaller of the first difference
  // and the first row where either side is unanswered. A cannot-assess row is never a point.
  let pointIndex: number | null = null;
  let pointReason: PointReason | null = null;
  if (hasB) {
    const diff = result.firstDifference;
    if (mode === 'headless') {
      const unanswered = result.rows.findIndex((r) => isUnanswered(r.a) || isUnanswered(r.b));
      if (unanswered >= 0 && (diff === null || unanswered < diff)) {
        pointIndex = unanswered;
        pointReason = 'unanswered';
      }
    }
    if (pointIndex === null && diff !== null) {
      pointIndex = diff;
      pointReason = 'differ';
    }
  }

  const rows: CompareRow[] = result.rows.map((r: DivergenceRow): CompareRow => {
    // With one rule set the second side is the first, so its reason would name side B too: say A only.
    const reason = !hasB && r.request !== null && r.a.status === 'cannot-assess' ? `rule set A: ${r.a.code}: ${r.a.reason}` : r.notComparableReason;
    return {
      number: r.index + 1,
      words: requestWords(r, toolNames.get(r.eventOrder) ?? null),
      a: r.a,
      b: hasB ? r.b : null,
      recorded: recordedOf(r.eventOrder),
      comparable: r.comparable,
      differs: hasB && r.differs,
      point: r.index === pointIndex ? pointReason : null,
      notComparableReason: reason,
    };
  });

  const counted = pointIndex === null ? rows.length : pointIndex + 1;
  let differing = 0;
  let notComparable = 0;
  const reasons = new Map<string, number>();
  for (const row of rows.slice(0, counted)) {
    if (row.differs) differing += 1;
    if (!row.comparable) {
      notComparable += 1;
      const key = reasonKey(row.a, row.b);
      reasons.set(key, (reasons.get(key) ?? 0) + 1);
    }
  }
  const n = rows.length;
  const compared = counted - notComparable;
  const reasonText = [...reasons].map(([key, count]) => `${key} ${count}`).join(', ');

  let summary: CompareSummary;
  if (n === 0) {
    summary = { headline: 'No recorded requests in this session.', detail: '', reasons: '' };
  } else if (!hasB) {
    summary = { headline: `A over ${n} recorded requests.`, detail: `compared ${compared}, not comparable ${notComparable}`, reasons: reasonText };
  } else {
    const detail = `compared ${compared}, differing ${differing}, not comparable ${notComparable}`;
    if (pointIndex === null || pointReason === null) {
      const tail = notComparable > 0 ? ` ${notComparable} not comparable.` : '';
      summary = { headline: `A vs B over ${n} recorded requests: no difference.${tail}`, detail, reasons: reasonText };
    } else {
      const head = `A vs B over the first ${counted} of ${n} recorded requests; later rows are not counted.`;
      const at = pointIndex + 1;
      const tail = pointReason === 'differ' ? `They differ at request ${at}.` : `The call at request ${at} does not run, because nobody could answer.`;
      summary = { headline: `${head} ${tail}`, detail, reasons: reasonText };
    }
  }

  const incompleteOf = (set: RuleSet): boolean => {
    const flags = flagsOf(set);
    return flags !== null && (flags.invalidRulesPresent || flags.unmodelledPresent);
  };

  return {
    mode,
    hasB,
    workspaceRoot,
    rows,
    firstDifference: result.firstDifference === null ? null : result.firstDifference + 1,
    point: pointIndex === null || pointReason === null ? null : { number: pointIndex + 1, reason: pointReason },
    counts: { requests: n, counted, compared, differing, notComparable },
    summary,
    incomplete: { a: incompleteOf(a), b: b === null ? null : incompleteOf(b) },
  };
}
