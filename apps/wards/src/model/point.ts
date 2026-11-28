// The Divergence point (7.2, 7.3, design 4.4). Wards takes `firstDifference` from Core and computes no difference
// between effects itself.
import type { DivergenceRow, Mode } from '../core';

export interface Point {
  // 0-based row index.
  readonly index: number;
  readonly reason: 'differ' | 'unanswered';
}

export const POINT_TEXT_DIFFER = 'A and B differ here';
export const POINT_TEXT_UNANSWERED = 'the call does not run here, because nobody could answer';

export const pointText = (point: Point): string => (point.reason === 'differ' ? POINT_TEXT_DIFFER : POINT_TEXT_UNANSWERED);

type PointRow = Pick<DivergenceRow, 'a' | 'b'>;

const isUnanswered = (row: PointRow): boolean => [row.a, row.b].some((v) => v.status === 'effect' && v.effect === 'unanswered');

// Interactive: Core's `firstDifference`, reason `differ`. Headless: the smaller of `firstDifference` and the first row
// where either side is `unanswered`; the reason is that of the smaller one, and `differ` when both are the same row.
// A `cannot-assess` row is never a point on its own.
export function pointOf(rows: readonly PointRow[], firstDifference: number | null, mode: Mode): Point | null {
  if (mode !== 'headless') return firstDifference === null ? null : { index: firstDifference, reason: 'differ' };
  const unanswered = rows.findIndex(isUnanswered);
  if (unanswered < 0) return firstDifference === null ? null : { index: firstDifference, reason: 'differ' };
  if (firstDifference === null || unanswered < firstDifference) return { index: unanswered, reason: 'unanswered' };
  return { index: firstDifference, reason: 'differ' };
}

// A row is dimmed when it comes after the point (7.4).
export const isDimmed = (index: number, point: Point | null): boolean => point !== null && index > point.index;
