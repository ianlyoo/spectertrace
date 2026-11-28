// Timeline slots: one marker per display item, plus one gap per rejected-record issue or blank-line entry.
// Placement rule (5.6): a gap whose first source position is p goes right after the last item whose last event
// has a position below p, and before the next item. With no earlier item it goes first.

import type { DisplayItem, Event, SourcePointer } from '../core';

export type Slot =
  | { readonly type: 'marker'; readonly itemIndex: number }
  | { readonly type: 'gap'; readonly issueKey: string };

// The minimal input from an issue: its key and the source pointer of its first record (for a blank-line entry,
// its first line).
export interface GapInput {
  readonly key: string;
  readonly source: SourcePointer;
}

// Physical line index on one scale: `line` is 1-based, `stream-index` is 0-based.
export function physicalIndex(source: SourcePointer): number {
  return source.unit === 'line' ? source.position - 1 : source.position;
}

// The physical index of the last event of each item.
export function lastPositionsOf(items: readonly DisplayItem[], events: readonly Event[]): number[] {
  return items.map((item) => physicalIndex(events[item.eventOrders[item.eventOrders.length - 1]!]!.source));
}

// `lastPositions[i]` is the physical index of the last event of item i (non-decreasing). Gaps with equal
// positions keep their input order.
export function buildSlots(lastPositions: readonly number[], gaps: readonly GapInput[]): Slot[] {
  const placed = gaps
    .map((gap, i) => ({ key: gap.key, i, p: physicalIndex(gap.source) }))
    .sort((a, b) => a.p - b.p || a.i - b.i);

  const slots: Slot[] = [];
  let g = 0;
  for (let itemIndex = 0; itemIndex < lastPositions.length; itemIndex++) {
    // Every gap not yet placed with p <= this item's last position lies after the previous item.
    while (g < placed.length && placed[g]!.p <= lastPositions[itemIndex]!) {
      slots.push({ type: 'gap', issueKey: placed[g]!.key });
      g++;
    }
    slots.push({ type: 'marker', itemIndex });
  }
  while (g < placed.length) {
    slots.push({ type: 'gap', issueKey: placed[g]!.key });
    g++;
  }
  return slots;
}
