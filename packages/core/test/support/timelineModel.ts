// An independent model of the cursor and the selection, for tests of the reducer. Private to tests.
// It is written another way from the reducer on purpose (the clamp uses floor of the absolute value and the sign),
// so that a property that compares the two is not a copy of the code. It assumes the log's orders are 0..count-1.

import type { TimelineAction } from '../../src/index.js';

export function modelIndex(to: number, count: number): number | null {
  if (Number.isNaN(to)) return null;
  if (to === Number.POSITIVE_INFINITY) return count - 1;
  if (to === Number.NEGATIVE_INFINITY) return 0;
  const whole = Math.sign(to) * Math.floor(Math.abs(to));
  if (whole <= 0) return 0;
  return whole >= count ? count - 1 : whole;
}

export function modelRun(count: number, actions: readonly TimelineAction[]): { cursor: number; selected: number | null } {
  let cursor = count === 0 ? -1 : 0;
  let selected: number | null = null;
  for (const a of actions) {
    if (a.type === 'select') {
      if (Number.isSafeInteger(a.order) && a.order >= 0 && a.order < count) selected = a.order + 0; // + 0 turns -0 into 0
    } else if (count > 0) {
      const target = a.type === 'moveCursor' ? a.to : cursor + a.by;
      const next = modelIndex(target, count);
      if (next !== null) cursor = next;
    }
  }
  return { cursor, selected };
}
