// Display items over Core's coalesceChunks (design: "Timeline layout and rejected-record placement").
// Autopsy keeps Core's DisplayItem as it is and adds only `merged`. It never adds or repairs items.

import { coalesceChunks } from '../core';
import type { DisplayItem, Event } from '../core';

export interface Item extends DisplayItem {
  // True for a run of more than one fragment (kind 'chunks' with more than one order).
  readonly merged: boolean;
}

export interface ItemIndex {
  readonly items: readonly Item[];
  // itemOfEvent[eventIndex] is the index of the item that holds the event.
  readonly itemOfEvent: readonly number[];
  // firstEventOfItem[itemIndex] is the event index (equal to the order) of the item's first event.
  readonly firstEventOfItem: readonly number[];
}

export type BuildItemsResult = { ok: true; index: ItemIndex } | { ok: false };

export function isMerged(item: DisplayItem): boolean {
  return item.kind === 'chunks' && item.eventOrders.length > 1;
}

// True when the items hold every event exactly once, in order: the orders of all items, concatenated, are
// 0, 1, 2, ... and each event's order equals its index.
export function itemsPartitionEvents(items: readonly DisplayItem[], events: readonly Event[]): boolean {
  for (let i = 0; i < events.length; i++) {
    if (events[i]!.order !== i) return false;
  }
  let next = 0;
  for (const item of items) {
    if (item.eventOrders.length === 0) return false;
    for (const order of item.eventOrders) {
      if (order !== next) return false;
      next++;
    }
  }
  return next === events.length;
}

export function buildItems(events: readonly Event[]): BuildItemsResult {
  const core = coalesceChunks(events);
  if (!itemsPartitionEvents(core, events)) return { ok: false };
  const items: Item[] = core.map((item) => ({ ...item, merged: isMerged(item) }));
  const itemOfEvent: number[] = new Array<number>(events.length);
  const firstEventOfItem: number[] = new Array<number>(items.length);
  items.forEach((item, itemIndex) => {
    firstEventOfItem[itemIndex] = item.eventOrders[0]!;
    for (const order of item.eventOrders) itemOfEvent[order] = itemIndex;
  });
  return { ok: true, index: { items, itemOfEvent, firstEventOfItem } };
}
