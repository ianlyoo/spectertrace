import { describe, expect, it } from 'vitest';
import type { DisplayItem, Event, SourcePointer } from '../src/core';
import { buildItems, itemsPartitionEvents, isMerged } from '../src/session/items';
import { buildSlots, lastPositionsOf, physicalIndex } from '../src/session/slots';

function ev(order: number, partial: boolean | null, turnId: string | null = 't1', line = order + 1): Event {
  const source: SourcePointer = { label: 'f.jsonl', unit: 'line', position: line };
  const base = { order, time: { known: false }, source, origin: 'session-jsonl', raw: {} };
  if (partial === null) {
    return { ...base, kind: 'prompt', actor: 'user', data: { text: 'hi' } } as unknown as Event;
  }
  return {
    ...base,
    kind: 'message',
    actor: 'agent',
    data: { text: String(order), channel: 'say', partial, turnId },
  } as unknown as Event;
}

const line = (position: number): SourcePointer => ({ label: 'f.jsonl', unit: 'line', position });

describe('items', () => {
  it('[4.1] items partition the events and the maps agree', () => {
    const events = [ev(0, null), ev(1, true), ev(2, true), ev(3, true, 't2'), ev(4, false)];
    const r = buildItems(events);
    if (!r.ok) throw new Error('expected ok');
    const { items, itemOfEvent, firstEventOfItem } = r.index;
    expect(items.map((i) => i.eventOrders)).toEqual([[0], [1, 2], [3], [4]]);
    expect(itemOfEvent).toEqual([0, 1, 1, 2, 3]);
    expect(firstEventOfItem).toEqual([0, 1, 3, 4]);
    for (const [e, it] of itemOfEvent.entries()) expect(items[it]!.eventOrders).toContain(e);
  });

  it('[4.5, 6.15] merged is true only for a chunks item with more than one order', () => {
    const r = buildItems([ev(0, true), ev(1, true), ev(2, null), ev(3, true), ev(4, false)]);
    if (!r.ok) throw new Error('expected ok');
    expect(r.index.items.map((i) => i.merged)).toEqual([true, false, false, false]);
    expect(r.index.items[2]!.kind).toBe('chunks'); // a lone fragment is a chunks item of one, not merged
  });

  it('[4.1] an empty log has no items', () => {
    const r = buildItems([]);
    expect(r.ok && r.index.items.length).toBe(0);
  });

  it('[4.1] partition check rejects gaps, repeats, reordering and bad event orders', () => {
    const events = [ev(0, null), ev(1, null), ev(2, null)];
    const item = (...o: number[]): DisplayItem => ({ kind: 'event', eventOrders: o, text: null, channel: null });
    expect(itemsPartitionEvents([item(0), item(1), item(2)], events)).toBe(true);
    expect(itemsPartitionEvents([item(0), item(2)], events)).toBe(false);
    expect(itemsPartitionEvents([item(0), item(1), item(1), item(2)], events)).toBe(false);
    expect(itemsPartitionEvents([item(1), item(0), item(2)], events)).toBe(false);
    expect(itemsPartitionEvents([item(0), item(1)], events)).toBe(false);
    expect(itemsPartitionEvents([{ ...item(0), eventOrders: [] }, item(0), item(1), item(2)], events)).toBe(false);
    expect(itemsPartitionEvents([item(0), item(1), item(2)], [ev(0, null), ev(2, null), ev(1, null)])).toBe(false);
    expect(isMerged({ kind: 'chunks', eventOrders: [0, 1], text: 'ab', channel: 'say' })).toBe(true);
  });
});

describe('slots', () => {
  // Items at lines 1, 2, 4, 5 (line 3 is not an event).
  const events = [ev(0, null, null, 1), ev(1, null, null, 2), ev(2, null, null, 4), ev(3, null, null, 5)];
  const r = buildItems(events);
  if (!r.ok) throw new Error('expected ok');
  const last = lastPositionsOf(r.index.items, events);
  const gap = (key: string, position: number) => ({ key, source: line(position) });
  const shape = (s: ReturnType<typeof buildSlots>) => s.map((x) => (x.type === 'marker' ? `m${x.itemIndex}` : x.issueKey));

  it('[5.6] no gaps gives one marker per item', () => {
    expect(shape(buildSlots(last, []))).toEqual(['m0', 'm1', 'm2', 'm3']);
  });

  it('[5.6] a gap before the first item goes first', () => {
    const ev0 = [ev(0, null, null, 3)];
    const b = buildItems(ev0);
    if (!b.ok) throw new Error('expected ok');
    expect(shape(buildSlots(lastPositionsOf(b.index.items, ev0), [gap('g', 1)]))).toEqual(['g', 'm0']);
  });

  it('[5.6] a gap between items goes after the earlier and before the later', () => {
    expect(shape(buildSlots(last, [gap('g', 3)]))).toEqual(['m0', 'm1', 'g', 'm2', 'm3']);
  });

  it('[5.6] a gap after the last item goes last', () => {
    expect(shape(buildSlots(last, [gap('g', 9)]))).toEqual(['m0', 'm1', 'm2', 'm3', 'g']);
  });

  it('[5.6, 6.15] a blank-line run is one gap placed by its first line, and gaps sort by position', () => {
    // Blank lines 6 to 8 (first line 6) after the last event; a rejected record at line 3 listed later.
    const slots = buildSlots(last, [gap('blank:6', 6), gap('rej:3', 3)]);
    expect(shape(slots)).toEqual(['m0', 'm1', 'rej:3', 'm2', 'm3', 'blank:6']);
    expect(slots.filter((s) => s.type === 'marker')).toHaveLength(4);
  });

  it('[5.6] line and stream-index share one physical scale', () => {
    expect(physicalIndex({ label: 'a', unit: 'line', position: 1 })).toBe(0);
    expect(physicalIndex({ label: 'a', unit: 'stream-index', position: 0 })).toBe(0);
  });
});
