// The view of one comparison (design 4.1): a pure function of the session, the two Candidates, Core's result and the
// mode. It reads Core's rows and words them. It decides no verdict and counts no row behind the point.
import type { DivergenceResult, Event, Mode, SourcePointer } from '../core';
import type { SessionInput } from '../load/session';
import type { Candidate } from '../rules/candidate';
import { isDimmed, pointOf } from './point';
import type { Point } from './point';
import { hasRecorded, indexRecorded } from './recorded';
import type { RecordedView } from './recorded';
import { countRowOf, countUpTo, sentences } from './summary';
import type { Counted, CountRow, Sentences } from './summary';
import { buildStrip } from './strip';
import type { StripCell } from './strip';
import { cellOf } from './verdict';
import type { CellView } from './verdict';
import { indexArgs, requestWords } from './words';

export interface RowView {
  readonly index: number;
  readonly source: SourcePointer;
  readonly eventOrder: number;
  // The request in words (words.ts).
  readonly request: string;
  readonly a: CellView;
  readonly b: CellView;
  readonly recorded: RecordedView;
  readonly comparable: boolean;
  readonly differs: boolean;
  readonly notComparableReason: string | null;
  readonly isPoint: boolean;
  readonly dimmed: boolean;
  // What counting reads of the row.
  readonly count: CountRow;
}

export interface Summary extends Sentences {
  readonly counted: Counted;
}

export interface CandidateFlags {
  // Core says that an invalid rule is present (3.5), or unmodelled content (3.7), for this Candidate.
  readonly invalidRulesPresent: boolean;
  readonly unmodelledPresent: boolean;
  // Core reports an error that a recording shows Kiro refuses the whole file for (`kiroRefuses`): Kiro would deny every
  // tool call until it is fixed, so the cells of this Candidate do not describe what Kiro would do.
  readonly refused: boolean;
  readonly empty: boolean;
}

export interface View {
  readonly rows: readonly RowView[];
  readonly hasRecorded: boolean;
  readonly point: Point | null;
  readonly summary: Summary;
  readonly strip: readonly StripCell[];
  readonly flags: { readonly A: CandidateFlags; readonly B: CandidateFlags };
}

export interface ViewInput {
  readonly session: SessionInput;
  readonly a: Candidate;
  readonly b: Candidate;
  readonly result: DivergenceResult;
  readonly mode: Mode;
  // How many cells the strip can hold. Absent: one cell per row.
  readonly capacity?: number;
  // The previous view: a row view that has not changed is reused, so that an edit re-renders only changed rows.
  readonly previous?: View | null;
}

// Structural equality for plain data (objects, arrays, strings, numbers, booleans, null).
export function sameData(x: unknown, y: unknown): boolean {
  if (Object.is(x, y)) return true;
  if (typeof x !== 'object' || typeof y !== 'object' || x === null || y === null) return false;
  if (Array.isArray(x) !== Array.isArray(y)) return false;
  const kx = Object.keys(x);
  if (kx.length !== Object.keys(y).length) return false;
  return kx.every((k) => Object.hasOwn(y, k) && sameData((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k]));
}

// From the Candidate alone, so that no row behind the point is read.
const flagsOf = (c: Candidate): CandidateFlags => ({ invalidRulesPresent: c.invalid.length > 0, unmodelledPresent: c.unmodelled.length > 0, refused: c.ruleSet.refusal !== undefined, empty: c.empty });

export function buildView({ session, a, b, result, mode, capacity, previous = null }: ViewInput): View {
  const { rows: coreRows } = result;
  const point = pointOf(coreRows, result.firstDifference, mode);
  const eventAt = new Map<number, Event>();
  for (const e of session.events) if (e.kind === 'tool_call' && !eventAt.has(e.order)) eventAt.set(e.order, e);
  const argsOf = indexArgs(session.events);
  const recordedFor = indexRecorded(session.decisions, session.events);
  const rows = coreRows.map((row, i): RowView => {
    const fresh: RowView = {
      index: row.index,
      source: row.source,
      eventOrder: row.eventOrder,
      request: requestWords(row, eventAt.get(row.eventOrder), argsOf(eventAt.get(row.eventOrder))),
      a: cellOf(row.a, a, row.declaredRow),
      b: cellOf(row.b, b, row.declaredRow),
      recorded: recordedFor(row),
      comparable: row.comparable,
      differs: row.differs,
      notComparableReason: row.notComparableReason,
      isPoint: point !== null && point.index === i,
      dimmed: isDimmed(i, point),
      count: countRowOf(row),
    };
    const old = previous?.rows[i];
    return old !== undefined && sameData(old, fresh) ? old : fresh;
  });
  const counted = countUpTo(rows.map((r) => r.count), point);
  return {
    rows,
    hasRecorded: hasRecorded(session.events, coreRows),
    point,
    summary: { ...sentences(counted, point), counted },
    strip: buildStrip(rows, point, capacity ?? Math.max(1, rows.length)),
    flags: { A: flagsOf(a), B: flagsOf(b) },
  };
}
