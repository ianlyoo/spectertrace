// The divergence strip (7.1, 7.4, 7.10, design 4.6). A cell is a label, not a count. Cells after the point carry the
// fixed label and nothing else.
import type { Point } from './point';
import { pointText } from './point';

export type StripLabel = 'differs' | 'same' | 'not comparable' | 'outcome unknown from here';

export const UNKNOWN_LABEL = 'outcome unknown from here' as const;

export interface StripRow {
  readonly comparable: boolean;
  readonly differs: boolean;
}

export interface StripCell {
  // 0-based row indexes, inclusive.
  readonly from: number;
  readonly to: number;
  readonly label: StripLabel;
  readonly isPoint: boolean;
  readonly dimmed: boolean;
  // The point's own text; null for every other cell.
  readonly note: string | null;
  // "request K to L of N: label", or "request K of N: label" for one row.
  readonly name: string;
}

const RANK: Record<'differs' | 'not comparable' | 'same', number> = { differs: 0, 'not comparable': 1, same: 2 };

function labelOf(row: StripRow): 'differs' | 'not comparable' | 'same' {
  if (row.differs) return 'differs';
  return row.comparable ? 'same' : 'not comparable';
}

const nameOf = (from: number, to: number, n: number, label: string): string =>
  from === to ? `request ${from + 1} of ${n}: ${label}` : `request ${from + 1} to ${to + 1} of ${n}: ${label}`;

// Segments of rows: before the point, the point, after the point. The point is a cell of its own.
function segments(n: number, point: Point | null): Array<{ from: number; to: number; kind: 'before' | 'point' | 'after' }> {
  if (point === null || point.index < 0 || point.index >= n) return n === 0 ? [] : [{ from: 0, to: n - 1, kind: 'before' }];
  const out: Array<{ from: number; to: number; kind: 'before' | 'point' | 'after' }> = [];
  if (point.index > 0) out.push({ from: 0, to: point.index - 1, kind: 'before' });
  out.push({ from: point.index, to: point.index, kind: 'point' });
  if (point.index < n - 1) out.push({ from: point.index + 1, to: n - 1, kind: 'after' });
  return out;
}

const cellsNeeded = (segs: ReadonlyArray<{ from: number; to: number; kind: string }>, size: number): number =>
  segs.reduce((sum, s) => sum + (s.kind === 'point' ? 1 : Math.ceil((s.to - s.from + 1) / size)), 0);

// With `capacity >= N` each row is a cell. Otherwise the rows are grouped into buckets of one size, the smallest that
// brings the cell count within `capacity` (the point and the two parts around it can need more than a capacity of 1
// or 2, never more than three cells).
export function buildStrip(rows: readonly StripRow[], point: Point | null, capacity: number): StripCell[] {
  const n = rows.length;
  const segs = segments(n, point);
  const cap = Math.max(1, Math.floor(Number.isFinite(capacity) ? capacity : 1));
  let size = 1;
  if (n > cap) {
    size = Math.ceil(n / cap);
    while (cellsNeeded(segs, size) > cap && size < n) size += 1;
  }
  const cells: StripCell[] = [];
  for (const seg of segs) {
    const step = seg.kind === 'point' ? 1 : size;
    for (let from = seg.from; from <= seg.to; from += step) {
      const to = Math.min(from + step - 1, seg.to);
      if (seg.kind === 'after') {
        cells.push({ from, to, label: UNKNOWN_LABEL, isPoint: false, dimmed: true, note: null, name: nameOf(from, to, n, UNKNOWN_LABEL) });
        continue;
      }
      let label = labelOf(rows[from] as StripRow);
      for (let i = from + 1; i <= to; i += 1) {
        const next = labelOf(rows[i] as StripRow);
        if (RANK[next] < RANK[label]) label = next;
      }
      const isPoint = seg.kind === 'point';
      const note = isPoint && point !== null ? pointText(point) : null;
      cells.push({ from, to, label, isPoint, dimmed: false, note, name: nameOf(from, to, n, label) + (note === null ? '' : `; ${note}`) });
    }
  }
  return cells;
}
