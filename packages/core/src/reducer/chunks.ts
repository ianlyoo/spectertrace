// Chunk merging for display (design 6.4, requirements 4.10 and 4.11).
//
// An ACP stream sends a message as many small text fragments. An app that shows the log wants one line for a
// message, but it must also show every other Event. `coalesceChunks` returns one display item for every Event, in
// order: a run of fragments becomes one `chunks` item, and any other Event is an `event` item of its own. So an app
// never has to fill the gaps itself. It is a derived view: it does not change, remove or reorder the Events.

import type { Event } from '../contract/event.js';

export interface DisplayItem {
  // 'chunks': one or more partial messages merged into one; 'event': any other Event, alone.
  readonly kind: 'chunks' | 'event';
  // The orders of the Events shown, ascending, each Event in exactly one item. One order for an 'event' item.
  readonly eventOrders: readonly number[];
  // 'chunks': the texts of the fragments joined in order, with nothing between them. 'event': null.
  readonly text: string | null;
  // 'chunks': the channel of the fragments. 'event': null.
  readonly channel: 'say' | 'reasoning' | null;
}

interface Run {
  readonly channel: 'say' | 'reasoning';
  readonly turnId: string | null;
  readonly orders: number[];
  readonly texts: string[];
}

// Consecutive partial messages are merged when they have the same channel and the same turn.
// "Consecutive" means next to each other in the log: any other Event between two fragments ends the run. A missing
// turn (null) equals only another missing turn. A fragment with no neighbour is a `chunks` item of one, so a
// fragment is always shown by its text and never as a bare Event. A message that is not partial is an `event` item.
export function coalesceChunks(events: readonly Event[]): DisplayItem[] {
  const items: DisplayItem[] = [];
  let run: Run | null = null;

  const flush = (): void => {
    if (run === null) return;
    items.push({ kind: 'chunks', eventOrders: run.orders, text: run.texts.join(''), channel: run.channel });
    run = null;
  };

  for (const e of events) {
    if (e.kind === 'message' && e.data.partial) {
      if (run !== null && run.channel === e.data.channel && run.turnId === e.data.turnId) {
        run.orders.push(e.order);
        run.texts.push(e.data.text);
      } else {
        flush();
        run = { channel: e.data.channel, turnId: e.data.turnId, orders: [e.order], texts: [e.data.text] };
      }
    } else {
      flush();
      items.push({ kind: 'event', eventOrders: [e.order], text: null, channel: null });
    }
  }
  flush();
  return items;
}
