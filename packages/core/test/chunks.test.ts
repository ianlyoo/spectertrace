import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { coalesceChunks, createTimeline, parseAcpStream, parseSessionJsonl, reduceTimeline, validateEvents } from '../src/index.js';
import type { DisplayItem, Event } from '../src/index.js';
import { arbChunkyLog, arbEventLog } from './support/arbitraries.js';
import { buildLog, everyKindItems, messageEv, toolCallEv, usageEv } from './support/builders.js';
import { deepFreeze } from './support/deepFreeze.js';
import { readText } from './support/files.js';
import { jsonEqual } from './support/jsonEqual.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const fixture = (name: string): string => readText(join(root, 'fixtures/synthetic', name));

type Shape = [kind: string, orders: number[], text: string | null, channel: string | null];
const shape = (items: readonly DisplayItem[]): Shape[] => items.map((i) => [i.kind, [...i.eventOrders], i.text, i.channel]);
const chunk = (order: number, text: string, extra: { channel?: 'say' | 'reasoning'; turnId?: string | null; partial?: boolean } = {}, origin: 'acp-stream' | 'session-jsonl' = 'acp-stream'): Event =>
  messageEv(order, { text, channel: 'say', partial: true, turnId: 't1', ...extra }, { origin });

describe('coalesceChunks: the fixtures', () => {
  it('[4.10, 4.11] acp-tools: the fragments of a message become one item, and every other Event has its own', () => {
    const events = parseAcpStream(fixture('acp-tools.jsonl'), 'f').events;
    expect(events).toHaveLength(15);
    expect(shape(coalesceChunks(events))).toEqual([
      ['event', [0], null, null], // run start
      ['chunks', [1], 'I should list the folder.', 'reasoning'], // a fragment with no neighbour
      ['chunks', [2, 3], 'Listing the folder.', 'say'], // two fragments of one message
      ['event', [4], null, null],
      ['event', [5], null, null],
      ['event', [6], null, null],
      ['event', [7], null, null],
      ['event', [8], null, null],
      ['event', [9], null, null],
      ['event', [10], null, null],
      ['event', [11], null, null],
      ['event', [12], null, null],
      ['event', [13], null, null],
      ['event', [14], null, null], // run end
    ]);
  });

  it('[4.10] acp-run-finished: reasoning and say fragments are never merged with each other', () => {
    const events = parseAcpStream(fixture('acp-run-finished.jsonl'), 'f').events;
    expect(shape(coalesceChunks(events))).toEqual([
      ['event', [0], null, null],
      ['event', [1], null, null],
      ['event', [2], null, null],
      ['chunks', [3], 'Greeting the user.', 'reasoning'],
      ['chunks', [4, 5], 'Hello there.', 'say'],
      ['event', [6], null, null],
    ]);
  });

  it('[4.11] a session file has no fragments: every Event is an item of its own, messages included', () => {
    for (const name of ['session-basic.jsonl', 'session-approvals.jsonl']) {
      const events = parseSessionJsonl(fixture(name), 'f').events;
      const items = coalesceChunks(events);
      expect(items.every((i) => i.kind === 'event' && i.eventOrders.length === 1 && i.text === null && i.channel === null), name).toBe(true);
      expect(items.map((i) => i.eventOrders[0])).toEqual(events.map((e) => e.order));
    }
  });

  it('[4.11] acp-approvals: no message, so one item for each of the 12 Events', () => {
    const events = parseAcpStream(fixture('acp-approvals.jsonl'), 'f').events;
    expect(coalesceChunks(events)).toHaveLength(12);
  });

  it('[4.11] the items give a log with a request, an outcome and a tool call their own items too', () => {
    const events = buildLog(everyKindItems());
    expect(coalesceChunks(events).map((i) => [i.kind, ...i.eventOrders])).toEqual(events.map((e) => ['event', e.order]));
  });
});

describe('coalesceChunks: what merges and what does not', () => {
  const merged = (events: Event[]): Shape[] => shape(coalesceChunks(events));

  it('[4.10] an empty log has no items', () => {
    expect(coalesceChunks([])).toEqual([]);
  });

  it('[4.10] adjacent fragments of one channel and turn are merged, in order, with nothing between the texts', () => {
    expect(merged([chunk(0, 'He'), chunk(1, 'llo'), chunk(2, ', '), chunk(3, 'world')])).toEqual([['chunks', [0, 1, 2, 3], 'Hello, world', 'say']]);
  });

  it('[4.10] a fragment alone is a chunks item of one, shown by its text', () => {
    expect(merged([chunk(0, 'alone')])).toEqual([['chunks', [0], 'alone', 'say']]);
  });

  it('[4.10] an empty fragment merges, and adds nothing', () => {
    expect(merged([chunk(0, 'a'), chunk(1, ''), chunk(2, 'b')])).toEqual([['chunks', [0, 1, 2], 'ab', 'say']]);
    expect(merged([chunk(0, '')])).toEqual([['chunks', [0], '', 'say']]);
  });

  it('[4.10] the two halves of a surrogate pair in two fragments are joined into the whole character', () => {
    const joined = coalesceChunks([chunk(0, '\ud83d'), chunk(1, '\ude00')])[0]?.text;
    expect(joined).toBe('\u{1F600}');
  });

  it('[4.10] fragments of another channel are not merged', () => {
    expect(merged([chunk(0, 'a'), chunk(1, 'b', { channel: 'reasoning' }), chunk(2, 'c', { channel: 'reasoning' }), chunk(3, 'd')])).toEqual([
      ['chunks', [0], 'a', 'say'],
      ['chunks', [1, 2], 'bc', 'reasoning'],
      ['chunks', [3], 'd', 'say'],
    ]);
  });

  it('[4.10] fragments of another turn are not merged, and a missing turn equals only a missing turn', () => {
    expect(merged([chunk(0, 'a'), chunk(1, 'b', { turnId: 't2' })])).toEqual([['chunks', [0], 'a', 'say'], ['chunks', [1], 'b', 'say']]);
    expect(merged([chunk(0, 'a', { turnId: null }), chunk(1, 'b', { turnId: 't1' })])).toHaveLength(2);
    expect(merged([chunk(0, 'a', { turnId: 't1' }), chunk(1, 'b', { turnId: null })])).toHaveLength(2);
    expect(merged([chunk(0, 'a', { turnId: null }), chunk(1, 'b', { turnId: null })])).toEqual([['chunks', [0, 1], 'ab', 'say']]);
  });

  it('[4.10] an empty turn id is a turn, and differs from a missing one', () => {
    expect(merged([chunk(0, 'a', { turnId: '' }), chunk(1, 'b', { turnId: null })])).toHaveLength(2);
    expect(merged([chunk(0, 'a', { turnId: '' }), chunk(1, 'b', { turnId: '' })])).toHaveLength(1);
  });

  it('[4.10] the origin of the fragments does not matter: the rule is the channel and the turn', () => {
    const events = [chunk(0, 'a'), chunk(1, 'b', {}, 'session-jsonl'), chunk(2, 'c', {}, 'session-jsonl')];
    expect(validateEvents(events)).toEqual([]);
    expect(merged(events)).toEqual([['chunks', [0, 1, 2], 'abc', 'say']]);
  });

  it('[4.10] any other Event between two fragments ends the run, even one that is not a tool call', () => {
    for (const between of [toolCallEv(1), usageEv(1), messageEv(1, { partial: false, text: 'whole', turnId: 't1' })]) {
      const items = merged([chunk(0, 'a'), between, chunk(2, 'b')]);
      expect(items.map((i) => i[0]), between.kind).toEqual(['chunks', 'event', 'chunks']);
      expect(items.map((i) => i[1])).toEqual([[0], [1], [2]]);
    }
  });

  it('[4.10] a message that is not partial is never merged, even next to a fragment or another whole message', () => {
    const whole = (order: number, text: string): Event => messageEv(order, { text, partial: false, channel: 'say', turnId: 't1' }, { origin: 'acp-stream' });
    expect(merged([whole(0, 'a'), whole(1, 'b')])).toEqual([['event', [0], null, null], ['event', [1], null, null]]);
    expect(merged([chunk(0, 'x'), whole(1, 'b'), chunk(2, 'y')])).toEqual([['chunks', [0], 'x', 'say'], ['event', [1], null, null], ['chunks', [2], 'y', 'say']]);
  });

  it('[4.10] the text of a whole message is not copied into its item: an event item has no text', () => {
    const item = coalesceChunks([messageEv(0, { text: 'secret words', partial: false })])[0] as DisplayItem;
    expect(item).toEqual({ kind: 'event', eventOrders: [0], text: null, channel: null });
  });

  it('[4.10] orders with gaps and not starting at 0 are kept as they are', () => {
    const events = [chunk(7, 'a'), chunk(9, 'b'), usageEv(20), chunk(31, 'c')].map((e, i) => ({ ...e, source: { ...e.source, position: i } })) as Event[];
    expect(merged(events)).toEqual([['chunks', [7, 9], 'ab', 'say'], ['event', [20], null, null], ['chunks', [31], 'c', 'say']]);
  });

  it('[4.10] a chunks item holds its own list of orders, not shared with another item', () => {
    const items = coalesceChunks([chunk(0, 'a'), usageEv(1), chunk(2, 'b')]);
    expect(items[0]?.eventOrders).not.toBe(items[2]?.eventOrders);
  });
});

describe('the new turnId of a message', () => {
  it('[4.10] the session file gives the turn of an assistant record, and null when it is missing or not a string', () => {
    const line = (turnId: unknown): string => JSON.stringify({ payload: { type: 'assistant', content: 'x', operationType: 'Say', ...(turnId === undefined ? {} : { turnId }) } }) + '\n';
    const turn = (v: unknown): unknown => (parseSessionJsonl(line(v), 'f').events[0] as Event & { kind: 'message' }).data.turnId;
    expect(turn('turn-9')).toBe('turn-9');
    expect(turn('')).toBe('');
    expect(turn(undefined)).toBeNull();
    for (const bad of [5, null, true, ['t'], { a: 1 }]) expect(turn(bad)).toBeNull();
    const events = parseSessionJsonl(fixture('session-basic.jsonl'), 'f').events;
    expect(events.filter((e) => e.kind === 'message').map((e) => e.kind === 'message' && e.data.turnId)).toEqual(['turn-0001', 'turn-0001']);
  });

  it('[4.10] an ACP chunk gives the turn from its metadata, and null without it', () => {
    const events = parseAcpStream(fixture('acp-tools.jsonl'), 'f').events;
    expect(events.filter((e) => e.kind === 'message').map((e) => e.kind === 'message' && e.data.turnId)).toEqual(['turn-0003', 'turn-0003', 'turn-0003']);
    const bare = JSON.stringify({ type: 'sessionUpdate', data: { update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'x' } } } }) + '\n';
    expect((parseAcpStream(bare, 'f').events[0] as Event & { kind: 'message' }).data.turnId).toBeNull();
    const numeric = JSON.stringify({ type: 'sessionUpdate', data: { update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'x' }, _meta: { kiro: { turnId: 7 } } } } }) + '\n';
    expect((parseAcpStream(numeric, 'f').events[0] as Event & { kind: 'message' }).data.turnId).toBeNull();
  });

  it('[1.10] the validator requires turnId as a string or null', () => {
    const base = messageEv(0, { turnId: 't' });
    expect(validateEvents([base])).toEqual([]);
    expect(validateEvents([messageEv(0, { turnId: null })])).toEqual([]);
    const wrong = { ...base, data: { ...base.data, turnId: 5 } };
    expect(validateEvents([wrong]).map((v) => `${v.field}:${v.code}`)).toEqual(['data.turnId:bad-type']);
    const { turnId: _turn, ...without } = base.data;
    expect(validateEvents([{ ...base, data: without }]).map((v) => `${v.field}:${v.code}`)).toEqual(['data.turnId:missing-field']);
  });
});

// --- properties ---

// An oracle written another way: key every Event (a fragment gets the key of its channel and turn; any other
// Event a key of its own), then group neighbours with equal keys.
function oracle(events: readonly Event[]): number[][] {
  const key = (e: Event): string => (e.kind === 'message' && e.data.partial ? JSON.stringify(['fragment', e.data.channel, e.data.turnId]) : `alone:${e.order}`);
  const groups: number[][] = [];
  let last: string | null = null;
  for (const e of events) {
    const k = key(e);
    if (k === last) (groups[groups.length - 1] as number[]).push(e.order);
    else groups.push([e.order]);
    last = k;
  }
  return groups;
}

describe('coalesceChunks: properties', () => {
  it('P-C1 [4.10, 4.11] every Event is in exactly one item, in order: the orders of all items together are the orders of the log, and the Events are not changed', () => {
    fc.assert(
      fc.property(fc.oneof(arbEventLog({ maxLength: 40 }), arbChunkyLog), (events) => {
        deepFreeze(events);
        const items = coalesceChunks(events);
        expect(items.flatMap((i) => [...i.eventOrders])).toEqual(events.map((e) => e.order));
        expect(items.every((i) => i.eventOrders.length >= 1)).toBe(true);
        return true;
      }),
    );
  });

  it('P-C2 [4.10] the items equal an independent grouping of neighbours with the same channel and turn', () => {
    fc.assert(fc.property(arbChunkyLog, (events) => jsonEqual(coalesceChunks(events).map((i) => [...i.eventOrders]), oracle(events))));
  });

  it('P-C3 [4.10] a chunks item holds only partial messages of one channel and turn, next to each other in the log, and its text is their texts joined', () => {
    fc.assert(
      fc.property(arbChunkyLog, (events) => {
        const at = new Map(events.map((e, i) => [e.order, i]));
        for (const item of coalesceChunks(events)) {
          if (item.kind !== 'chunks') continue;
          const members = item.eventOrders.map((o) => events[at.get(o) as number] as Event & { kind: 'message' });
          expect(members.every((m) => m.kind === 'message' && m.data.partial)).toBe(true);
          expect(new Set(members.map((m) => JSON.stringify([m.data.channel, m.data.turnId]))).size).toBe(1);
          const indexes = item.eventOrders.map((o) => at.get(o) as number);
          expect(indexes.every((x, i) => i === 0 || x === (indexes[i - 1] as number) + 1)).toBe(true);
          expect(item.text).toBe(members.map((m) => m.data.text).join(''));
          expect(item.channel).toBe(members[0]?.data.channel);
        }
        return true;
      }),
    );
  });

  it('P-C4 [4.11] an event item holds one Event that is not a partial message, with no text and no channel', () => {
    fc.assert(
      fc.property(arbChunkyLog, (events) => {
        const byOrder = new Map(events.map((e) => [e.order, e]));
        for (const item of coalesceChunks(events)) {
          if (item.kind !== 'event') continue;
          expect(item.eventOrders).toHaveLength(1);
          expect(item.text).toBeNull();
          expect(item.channel).toBeNull();
          const e = byOrder.get(item.eventOrders[0] as number) as Event;
          expect(e.kind === 'message' && e.data.partial).toBe(false);
        }
        return true;
      }),
    );
  });

  it('P-C5 [4.10] the result is maximal: two neighbouring chunks items could not have been merged', () => {
    fc.assert(
      fc.property(arbChunkyLog, (events) => {
        const byOrder = new Map(events.map((e) => [e.order, e as Event & { kind: 'message' }]));
        const items = coalesceChunks(events);
        for (let i = 1; i < items.length; i++) {
          const a = items[i - 1] as DisplayItem;
          const b = items[i] as DisplayItem;
          if (a.kind !== 'chunks' || b.kind !== 'chunks') continue;
          const x = byOrder.get(a.eventOrders[0] as number) as Event & { kind: 'message' };
          const y = byOrder.get(b.eventOrders[0] as number) as Event & { kind: 'message' };
          expect(JSON.stringify([x.data.channel, x.data.turnId])).not.toBe(JSON.stringify([y.data.channel, y.data.turnId]));
        }
        return true;
      }),
    );
  });

  it('P-C6 [4.10] the text of all chunks items together is the text of all fragments of the log, in order', () => {
    fc.assert(
      fc.property(arbChunkyLog, (events) => {
        const fromItems = coalesceChunks(events).map((i) => i.text ?? '').join('');
        const fromEvents = events.map((e) => (e.kind === 'message' && e.data.partial ? e.data.text : '')).join('');
        return fromItems === fromEvents;
      }),
    );
  });

  it('P-C7 [4.7] the items are plain data, the same on a second call, and survive a serialize and parse round trip', () => {
    fc.assert(
      fc.property(arbChunkyLog, (events) => {
        const items = coalesceChunks(events);
        return jsonEqual(coalesceChunks(events), items) && jsonEqual(JSON.parse(JSON.stringify(items)), items);
      }),
    );
  });

  it('P-C8 [4.10] the items do not depend on the cursor or the selection: they are a view of the Events alone', () => {
    fc.assert(
      fc.property(arbChunkyLog, fc.nat(), (events, to) => {
        const state = reduceTimeline(createTimeline(events), { type: 'moveCursor', to });
        return jsonEqual(coalesceChunks(state.events), coalesceChunks(events));
      }),
    );
  });

  it('P-C9 [4.11] adapter output from generated ACP text is covered completely: one item per Event, whatever the text', () => {
    const arbAcp = fc.constantFrom('acp-tools.jsonl', 'acp-run-finished.jsonl', 'acp-approvals.jsonl', 'acp-diagnostics.jsonl', 'acp-incomplete.jsonl').chain((name) =>
      fc.nat({ max: 400 }).map((cut) => fixture(name).slice(0, cut + 100)),
    );
    fc.assert(
      fc.property(arbAcp, (text) => {
        const events = parseAcpStream(text, 'f').events;
        return jsonEqual(coalesceChunks(events).flatMap((i) => [...i.eventOrders]), events.map((e) => e.order));
      }),
    );
  });

  it('[9.2] a fixed-seed sample of chunky logs has runs of several fragments, lone fragments, whole messages, and neighbours that differ in one respect', () => {
    const logs = fc.sample(arbChunkyLog, { numRuns: 300, seed: 20260108 });
    const items = logs.flatMap((l) => coalesceChunks(l));
    expect(items.some((i) => i.kind === 'chunks' && i.eventOrders.length >= 3)).toBe(true);
    expect(items.some((i) => i.kind === 'chunks' && i.eventOrders.length === 1)).toBe(true);
    expect(items.some((i) => i.kind === 'event')).toBe(true);
    const events = logs.flat();
    expect(events.some((e) => e.kind === 'message' && !e.data.partial)).toBe(true);
    expect(new Set(events.flatMap((e) => (e.kind === 'message' ? [e.data.turnId] : [])))).toEqual(new Set([null, 'turn-1', 'turn-2']));
    // Neighbouring chunks items exist (they differ in channel or turn).
    expect(logs.some((l) => coalesceChunks(l).some((it, i, all) => i > 0 && it.kind === 'chunks' && all[i - 1]?.kind === 'chunks'))).toBe(true);
    expect(logs.every((l) => validateEvents(l).length === 0)).toBe(true);
  });
});
