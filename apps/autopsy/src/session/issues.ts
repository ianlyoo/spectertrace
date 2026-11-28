// Issues list (design: "Issues list and next issue"): rejected records, unrecognized events, Core warnings and
// runs of consecutive blank lines, in one sorted list with anchors and next/previous lookups.
import type { Event, Rejected, SourcePointer, Warning } from '../core';
import type { GapInput } from './slots';
import { physicalIndex } from './slots';

export type IssueType = 'rejected' | 'blank-lines' | 'unrecognized' | 'warning';

export interface Issue {
  // 'rejected:<position>', 'blank:<firstPosition>', 'unrecognized:<order>', 'warning:<n>'.
  readonly key: string;
  readonly type: IssueType;
  // Source pointer of the issue (the first line for 'blank-lines'). Compatible with `GapInput`.
  readonly source: SourcePointer;
  // Physical index of `source`; for 'blank-lines' the first line.
  readonly position: number;
  // Equals `position` except for 'blank-lines'.
  readonly lastPosition: number;
  // 1 except for 'blank-lines'.
  readonly lineCount: number;
  // 0 = the line itself (rejected, blank-lines, unrecognized), 1 = a warning attached to a line.
  readonly tier: 0 | 1;
  // Event index the cursor moves to; null when the session has no events.
  readonly anchorEvent: number | null;
  readonly summary: string;
}

export interface IssueCounts {
  readonly events: number;
  readonly rejected: number;
  readonly unrecognized: number;
  readonly warnings: number;
  readonly blankLines: number;
}

const TYPE_RANK: Record<IssueType, number> = { rejected: 0, 'blank-lines': 0, unrecognized: 1, warning: 2 };

export function blankLinesSummary(first: number, last: number, count: number): string {
  // `first` and `last` are physical indexes; the text shows 1-based line numbers.
  return count === 1 ? `Line ${first + 1} (1 blank line)` : `Lines ${first + 1} to ${last + 1} (${count} blank lines)`;
}

// Index of the last event whose position is strictly below `position`, or -1. Events are in file order.
function lastEventBefore(positions: readonly number[], position: number): number {
  let lo = 0;
  let hi = positions.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (positions[mid]! < position) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

export function buildIssues(
  events: readonly Event[],
  rejected: readonly Rejected[],
  warnings: readonly Warning[],
): Issue[] {
  const positions = events.map((e) => physicalIndex(e.source));
  const hasEvents = events.length > 0;
  // Nearest preceding event, else the first event, else null.
  const precedingAnchor = (position: number): number | null => {
    if (!hasEvents) return null;
    return Math.max(0, lastEventBefore(positions, position));
  };
  const drafts: Issue[] = [];

  const blanks: { source: SourcePointer; p: number }[] = [];
  for (const r of rejected) {
    const p = physicalIndex(r.source);
    if (r.class === 'blank') {
      blanks.push({ source: r.source, p });
      continue;
    }
    drafts.push({
      key: `rejected:${p}`,
      type: 'rejected',
      source: r.source,
      position: p,
      lastPosition: p,
      lineCount: 1,
      tier: 0,
      anchorEvent: precedingAnchor(p),
      summary: `${r.reason} (${r.class})`,
    });
  }

  blanks.sort((a, b) => a.p - b.p);
  let i = 0;
  while (i < blanks.length) {
    let j = i;
    while (j + 1 < blanks.length && blanks[j + 1]!.p === blanks[j]!.p + 1) j++;
    const first = blanks[i]!;
    const count = j - i + 1;
    drafts.push({
      key: `blank:${first.p}`,
      type: 'blank-lines',
      source: first.source,
      position: first.p,
      lastPosition: blanks[j]!.p,
      lineCount: count,
      tier: 0,
      anchorEvent: precedingAnchor(first.p),
      summary: blankLinesSummary(first.p, blanks[j]!.p, count),
    });
    i = j + 1;
  }

  events.forEach((e, eventIndex) => {
    if (e.kind !== 'unrecognized') return;
    const p = physicalIndex(e.source);
    drafts.push({
      key: `unrecognized:${e.order}`,
      type: 'unrecognized',
      source: e.source,
      position: p,
      lastPosition: p,
      lineCount: 1,
      tier: 0,
      anchorEvent: eventIndex,
      summary: e.data.recordType,
    });
  });

  warnings.forEach((w, n) => {
    const p = physicalIndex(w.source);
    // The event at the warning's own line, if any; otherwise the nearest preceding event.
    const at = lastEventBefore(positions, p + 1) >= 0 && positions[lastEventBefore(positions, p + 1)] === p ? lastEventBefore(positions, p + 1) : -1;
    drafts.push({
      key: `warning:${n}`,
      type: 'warning',
      source: w.source,
      position: p,
      lastPosition: p,
      lineCount: 1,
      tier: 1,
      anchorEvent: at >= 0 ? at : precedingAnchor(p),
      summary: w.message,
    });
  });

  return drafts
    .map((issue, index) => ({ issue, index }))
    .sort(
      (a, b) =>
        a.issue.position - b.issue.position ||
        a.issue.tier - b.issue.tier ||
        TYPE_RANK[a.issue.type] - TYPE_RANK[b.issue.type] ||
        a.index - b.index,
    )
    .map((x) => x.issue);
}

// Timeline gaps: rejected records and blank-line entries only (events and warnings are not gaps).
export function gapInputs(issues: readonly Issue[]): GapInput[] {
  return issues.filter((i) => i.type === 'rejected' || i.type === 'blank-lines').map((i) => ({ key: i.key, source: i.source }));
}

// Header counts. Blank lines are counted as lines, not entries, and are not rejected records (8.1, 8.8).
export function countIssues(events: readonly Event[], issues: readonly Issue[]): IssueCounts {
  let rejected = 0;
  let unrecognized = 0;
  let warnings = 0;
  let blankLines = 0;
  for (const i of issues) {
    if (i.type === 'rejected') rejected++;
    else if (i.type === 'unrecognized') unrecognized++;
    else if (i.type === 'warning') warnings++;
    else blankLines += i.lineCount;
  }
  return { events: events.length, rejected, unrecognized, warnings, blankLines };
}

// Where the cursor is, for next/previous: on an active issue, on an event (by physical position and order), or
// before everything (no events or cursor at -1).
export type IssueCursor =
  | { readonly type: 'issue'; readonly key: string }
  | { readonly type: 'event'; readonly position: number; readonly order: number }
  | { readonly type: 'none' };

// Index in `issues` that the cursor counts as "at", or a fractional boundary: the result is `{ at, exact }`.
// For an event cursor the effective position sorts before every issue on the same line, except an
// unrecognized event, whose own issue counts as at the cursor.
function locate(issues: readonly Issue[], cursor: IssueCursor): { index: number; exact: boolean } {
  if (cursor.type === 'issue') {
    const index = issues.findIndex((i) => i.key === cursor.key);
    if (index >= 0) return { index, exact: true };
    return { index: -1, exact: false };
  }
  if (cursor.type === 'none') return { index: 0, exact: false };
  const own = issues.findIndex((i) => i.key === `unrecognized:${cursor.order}`);
  if (own >= 0) return { index: own, exact: true };
  // First issue at or after the cursor's line: everything before it is strictly before the cursor.
  let index = issues.findIndex((i) => i.position >= cursor.position);
  if (index < 0) index = issues.length;
  return { index, exact: false };
}

export function nextIssue(issues: readonly Issue[], cursor: IssueCursor): Issue | null {
  const { index, exact } = locate(issues, cursor);
  if (cursor.type === 'issue' && !exact) return null;
  const next = exact ? index + 1 : index;
  return issues[next] ?? null;
}

export function previousIssue(issues: readonly Issue[], cursor: IssueCursor): Issue | null {
  const { index, exact } = locate(issues, cursor);
  if (cursor.type === 'issue' && !exact) return null;
  if (cursor.type === 'none') return null;
  return issues[index - 1] ?? null;
}
