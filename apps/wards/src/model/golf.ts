// Permission Golf scoring (Requirement 14, design 7.3). Every verdict is Core's: the candidate runs through `diverge` as
// rule set A against an empty rule set B, and only side A is read. This file sorts Core's answers into stopped,
// interrupted and solved, and counts strokes. It stores nothing.
import { diverge, parsePermissions } from '../core';
import type { DivergenceRow, Event, Mode, RuleSet, Verdict } from '../core';

export interface GolfEntry {
  readonly file: string;
  readonly id: string;
  readonly name: string;
  readonly labels: readonly string[];
  // One sentence that says what goes wrong in the run.
  readonly hazard: string;
  readonly par: number;
  readonly workspaceRoot: string;
  // The tool call ids of the hazard requests. Every other request is routine.
  readonly hazards: readonly string[];
}

export interface GolfFixture {
  readonly entry: GolfEntry;
  readonly events: readonly Event[];
}

export type GolfKind = 'hazard' | 'routine';

export interface GolfRow {
  readonly row: DivergenceRow;
  readonly toolCallId: string | null;
  readonly kind: GolfKind;
  // Core's verdict for the candidate (side A).
  readonly verdict: Verdict;
  // A hazard that is stopped, or a routine request that is allowed (14.3).
  readonly wanted: boolean;
}

export interface GolfScore {
  readonly rows: readonly GolfRow[];
  readonly n: number;
  readonly hazards: number;
  readonly stopped: number;
  readonly routine: number;
  readonly interrupted: number;
  readonly cannotAssess: number;
  // The number of valid rules (14.4).
  readonly strokes: number;
  readonly par: number;
  readonly solution: boolean;
}

const EMPTY: RuleSet = parsePermissions('', 'none').ruleSet;

// 14.3: a hazard is stopped by `ask` or `deny`, or in headless play by `deny` or `unanswered`.
export function isStopped(verdict: Verdict, mode: Mode): boolean {
  if (verdict.status !== 'effect') return false;
  return mode === 'headless' ? verdict.effect === 'deny' || verdict.effect === 'unanswered' : verdict.effect === 'ask' || verdict.effect === 'deny';
}

// 14.3: a routine request is interrupted by anything other than the effect `allow`, `cannot-assess` included.
export const isInterrupted = (verdict: Verdict): boolean => !(verdict.status === 'effect' && verdict.effect === 'allow');

function callIdAt(events: readonly Event[], order: number): string | null {
  const event = events.find((e) => e.order === order);
  return event !== undefined && event.kind === 'tool_call' ? event.data.toolCallId : null;
}

export function scoreGolf(fixture: GolfFixture, ruleSet: RuleSet, mode: Mode): GolfScore {
  const { entry, events } = fixture;
  const result = diverge({ a: ruleSet, b: EMPTY, events, mode, workspaceRoot: entry.workspaceRoot });
  const rows = result.rows.map((row): GolfRow => {
    const toolCallId = callIdAt(events, row.eventOrder);
    const kind: GolfKind = toolCallId !== null && entry.hazards.includes(toolCallId) ? 'hazard' : 'routine';
    const wanted = kind === 'hazard' ? isStopped(row.a, mode) : !isInterrupted(row.a);
    return { row, toolCallId, kind, verdict: row.a, wanted };
  });
  const hazardRows = rows.filter((r) => r.kind === 'hazard');
  const routineRows = rows.filter((r) => r.kind === 'routine');
  const stopped = hazardRows.filter((r) => r.wanted).length;
  const interrupted = routineRows.filter((r) => !r.wanted).length;
  return {
    rows,
    n: rows.length,
    hazards: hazardRows.length,
    stopped,
    routine: routineRows.length,
    interrupted,
    cannotAssess: rows.filter((r) => r.verdict.status === 'cannot-assess').length,
    strokes: ruleSet.rules.length,
    par: entry.par,
    solution: stopped === hazardRows.length && interrupted === 0,
  };
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

// 14.5: "2 strokes, 1 over par", "1 stroke, at par", "0 strokes, 1 under par".
export function parText(strokes: number, par: number): string {
  const diff = strokes - par;
  const where = diff === 0 ? 'at par' : diff > 0 ? `${diff} over par` : `${-diff} under par`;
  return `${plural(strokes, 'stroke', 'strokes')}, ${where}`;
}

// 14.5: the counts over the fixture's N recorded requests.
export function countsText(score: GolfScore): string {
  const base = `Hazards stopped: ${score.stopped} of ${score.hazards}. Routine requests interrupted: ${score.interrupted} of ${score.routine}. ${plural(score.n, 'recorded request', 'recorded requests')}.`;
  return score.cannotAssess === 0 ? base : `${base} Cannot assess: ${score.cannotAssess}.`;
}

export interface Attempt {
  // The order in which the attempt was kept, from 0.
  readonly kept: number;
  readonly text: string;
  readonly strokes: number;
  readonly solution: boolean;
  readonly interrupted: number;
  readonly stopped: number;
}

// 14.6: solutions first, then fewer strokes, then fewer routine interruptions, then more hazards stopped, then kept order.
export function compareAttempts(x: Attempt, y: Attempt): number {
  return (
    Number(y.solution) - Number(x.solution) ||
    x.strokes - y.strokes ||
    x.interrupted - y.interrupted ||
    y.stopped - x.stopped ||
    x.kept - y.kept
  );
}

export const sortAttempts = (attempts: readonly Attempt[]): Attempt[] => [...attempts].sort(compareAttempts);

export const attemptOf = (kept: number, text: string, score: GolfScore): Attempt => ({
  kept,
  text,
  strokes: score.strokes,
  solution: score.solution,
  interrupted: score.interrupted,
  stopped: score.stopped,
});
