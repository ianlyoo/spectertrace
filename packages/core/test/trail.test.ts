import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { createTimeline, parseAcpStream, parseSessionJsonl, reduceTimeline } from '../src/index.js';
import type { Event, TimelineState, TrailEntry } from '../src/index.js';
import { buildTrail, trailAt } from '../src/reducer/trail.js';
import { arbActions, arbEventLog } from './support/arbitraries.js';
import { buildLog, everyKindItems, outcomeEv, promptEv, requestEv, toolCallEv } from './support/builders.js';
import { deepFreeze } from './support/deepFreeze.js';
import { jsonEqual } from './support/jsonEqual.js';
import { readText } from './support/files.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const fixture = (name: string): string => readText(join(root, 'fixtures/synthetic', name));

// An entry as a short tuple: [request, outcome, gated tool call, decision, decider], by Event order.
type Row = [number | null, number | null, number | null, string, string | null];
const row = (e: TrailEntry): Row => [e.request?.order ?? null, e.outcome?.order ?? null, e.gates?.order ?? null, e.decision, e.decider];
const rows = (trail: readonly TrailEntry[]): Row[] => trail.map(row);
const at = (state: TimelineState, cursor: number): TimelineState => reduceTimeline(state, { type: 'moveCursor', to: cursor });

describe('the decision trail on the approvals session fixture', () => {
  const parsed = parseSessionJsonl(fixture('session-approvals.jsonl'), 'session-approvals.jsonl');
  const state = createTimeline(parsed.events);

  // Hand-written from the fixture (see its description in the manifest). Orders equal indexes. Each decision is
  // [request, outcome, gated tool call, decision, decider] once it is resolved.
  const A: Row = [0, 2, 1, 'accept', 'user'];
  const B: Row = [5, 6, 4, 'accept', 'user'];
  const C: Row = [8, 9, 7, 'reject', 'user'];
  const D: Row = [11, null, 10, 'pending', null]; // never answered
  const E: Row = [null, 12, null, 'accept', 'user']; // an outcome with no request
  const F: Row = [13, 14, null, 'answered', 'user']; // a question
  const G: Row = [15, 16, null, 'accept', 'user']; // a turn approval
  const H: Row = [17, 18, null, 'accept', 'user']; // a tool approval whose tool call is missing
  const pending = (r: Row): Row => [r[0], null, r[2], 'pending', null];

  const expected: [number, Row[]][] = [
    [0, [pending(A)]], // the request is at the cursor; its tool call is ahead, and still shown
    [1, [pending(A)]],
    [2, [A]],
    [3, [A]],
    [4, [A]],
    [5, [A, pending(B)]],
    [6, [A, B]],
    [7, [A, B]],
    [8, [A, B, pending(C)]],
    [9, [A, B, C]],
    [10, [A, B, C]],
    [11, [A, B, C, D]],
    [12, [A, B, C, D, E]],
    [13, [A, B, C, D, E, pending(F)]],
    [14, [A, B, C, D, E, F]],
    [15, [A, B, C, D, E, F, pending(G)]],
    [16, [A, B, C, D, E, F, G]],
    [17, [A, B, C, D, E, F, G, pending(H)]],
    [18, [A, B, C, D, E, F, G, H]],
  ];

  it('[4.5] has 19 events, and the whole trail has eight decisions in order', () => {
    expect(parsed.events).toHaveLength(19);
    expect(rows(state.trailAll)).toEqual([A, B, C, D, E, F, G, H]);
  });

  for (const [cursor, trail] of expected) {
    it(`[4.5] at the cursor ${cursor} the trail has ${trail.length} decision(s)`, () => {
      expect(rows(at(state, cursor).trail)).toEqual(trail);
    });
  }

  it('[4.5] the entries hold the Events themselves: the request, the outcome and the tool call', () => {
    const final = at(state, 18).trail;
    const a = final[0] as TrailEntry;
    expect(a.request).toBe(parsed.events[0]);
    expect(a.outcome).toBe(parsed.events[2]);
    expect(a.gates).toBe(parsed.events[1]);
    expect(a.gates?.kind).toBe('tool_call');
  });

  it('[4.5] an unanswered request stays pending to the end, and is told from a pending one by its request data', () => {
    const d = at(state, 18).trail[3] as TrailEntry;
    expect(d.decision).toBe('pending');
    expect(d.request?.data.resolved).toBe(false);
    const pendingNow = at(state, 5).trail[1] as TrailEntry;
    expect(pendingNow.decision).toBe('pending');
    expect(pendingNow.request?.data.resolved).toBe(true);
  });

  it('[4.5] who decided is the user for each of these answers, and the decision is what was chosen', () => {
    expect(at(state, 18).trail.filter((e) => e.outcome !== null).map((e) => [e.decision, e.decider])).toEqual([
      ['accept', 'user'], ['accept', 'user'], ['reject', 'user'], ['accept', 'user'], ['answered', 'user'], ['accept', 'user'], ['accept', 'user'],
    ]);
  });

  it('[4.5] moving the cursor back removes the later decisions again', () => {
    const forward = at(state, 18);
    expect(forward.trail).toHaveLength(8);
    expect(rows(at(forward, 6).trail)).toEqual([A, B]);
    expect(rows(at(forward, 0).trail)).toEqual([pending(A)]);
  });

  it('[4.5] a step moves the trail like a move to the same position', () => {
    const s = at(state, 5);
    expect(rows(reduceTimeline(s, { type: 'step', by: 1 }).trail)).toEqual(rows(at(state, 6).trail));
    expect(rows(reduceTimeline(s, { type: 'step', by: -5 }).trail)).toEqual(rows(at(state, 0).trail));
  });

  it('[4.5] the trail is not changed by selecting an Event', () => {
    const s = at(state, 9);
    expect(reduceTimeline(s, { type: 'select', order: 0 }).trail).toBe(s.trail);
  });

  it('[4.5] the state at the start already has the trail of the first Event', () => {
    expect(rows(state.trail)).toEqual([pending(A)]);
    expect(state.cursor).toBe(0);
  });
});

describe('the decision trail on the approvals ACP fixture', () => {
  const parsed = parseAcpStream(fixture('acp-approvals.jsonl'), 'acp-approvals.jsonl');
  const state = createTimeline(parsed.events);
  // Orders: 0 run start, 1 turn start, 2 tool call, 3 request, 4 outcome, 5 result, 6 hook, 7 to 9 usage, 10 turn end, 11 run end.
  const pending: Row = [3, null, 2, 'pending', null];
  const done: Row = [3, 4, 2, 'accept', 'unknown'];

  it('[4.5] is empty before the request, pending at it, and resolved from the outcome on', () => {
    expect(parsed.events).toHaveLength(12);
    for (const c of [0, 1, 2]) expect(rows(at(state, c).trail), `cursor ${c}`).toEqual([]);
    expect(rows(at(state, 3).trail)).toEqual([pending]);
    for (const c of [4, 5, 6, 7, 8, 9, 10, 11]) expect(rows(at(state, c).trail), `cursor ${c}`).toEqual([done]);
  });

  it('[4.5, 3.11] the decider of an outcome read from a stream is unknown, and it is not hidden', () => {
    expect(at(state, 4).trail[0]?.decider).toBe('unknown');
    expect(at(state, 3).trail[0]?.decider).toBeNull();
  });
});

describe('trailAll, trailAt and logs without decisions', () => {
  it('[4.5] a log with no permission records has an empty trail at every cursor', () => {
    const events = [promptEv(0), toolCallEv(1), promptEv(2)];
    const state = createTimeline(events);
    expect(state.trailAll).toEqual([]);
    for (const c of [0, 1, 2]) expect(at(state, c).trail).toEqual([]);
  });

  it('[4.5] an empty log has an empty trail', () => {
    const state = createTimeline([]);
    expect(state.trail).toEqual([]);
    expect(state.trailAll).toEqual([]);
  });

  it('[4.5] buildTrail and trailAt need only the Events and a cursor order', () => {
    const events = buildLog(everyKindItems());
    const all = buildTrail(events);
    expect(rows(all)).toEqual([[3, 5, 4, 'accept', 'user'], [7, null, null, 'pending', null], [null, 8, null, 'accept', 'user']]);
    expect(rows(trailAt(all, -1))).toEqual([]);
    expect(rows(trailAt(all, 2))).toEqual([]);
    expect(rows(trailAt(all, 3))).toEqual([[3, null, 4, 'pending', null]]);
    expect(rows(trailAt(all, 99))).toEqual(rows(all));
  });

  it('[4.5] where nothing is hidden, trailAt returns the very entries of trailAll', () => {
    const events = buildLog(everyKindItems());
    const all = buildTrail(events);
    const full = trailAt(all, 99);
    full.forEach((entry, i) => expect(entry).toBe(all[i]));
    const partial = trailAt(all, 4);
    expect(partial[0]).not.toBe(all[0]); // its outcome is ahead of the cursor, so a pending copy is made
    expect(all[0]?.outcome).not.toBeNull(); // and trailAll is not changed
  });

  it('[4.5] works on a log whose orders have gaps and do not start at 0', () => {
    const events = [
      requestEv(10, { gatesOrder: 25, toolCallId: 'x', resolved: true }, { source: { label: 'f', unit: 'line', position: 1 } }),
      toolCallEv(25, { toolCallId: 'x' }, { source: { label: 'f', unit: 'line', position: 2 } }),
      outcomeEv(40, { requestOrder: 10, gatesOrder: 25 }, { source: { label: 'f', unit: 'line', position: 3 } }),
    ];
    const state = createTimeline(events);
    expect(rows(state.trailAll)).toEqual([[10, 40, 25, 'accept', 'user']]);
    expect(rows(at(state, 0).trail)).toEqual([[10, null, 25, 'pending', null]]);
    expect(rows(at(state, 1).trail)).toEqual([[10, null, 25, 'pending', null]]);
    expect(rows(at(state, 2).trail)).toEqual([[10, 40, 25, 'accept', 'user']]);
  });

  it('[4.5] a request that gates no tool call has no gated tool call, and an outcome of a refused decision says reject', () => {
    const events = buildLog([
      { kind: 'permission_request', key: 'q', data: { interaction: 'user_input' } },
      { kind: 'permission_outcome', answers: 'q', data: { decision: 'reject', decider: 'policy', deciderBasis: 'acp-no-decider-field' } },
    ]);
    expect(rows(createTimeline(events).trailAll)).toEqual([[0, 1, null, 'reject', 'policy']]);
  });
});

// --- properties ---

// An independent oracle, written from the requirement text and not from the module: for the cursor at index c,
// list the requests (and answerless outcomes) at or before it, and show an outcome only when it is at or before it.
function oracle(events: readonly Event[], c: number): Row[] {
  if (c < 0) return [];
  const limit = (events[c] as Event).order;
  const out: Row[] = [];
  for (const e of events) {
    if (e.order > limit) break;
    if (e.kind === 'permission_request') {
      const answer = events.find((x) => x.kind === 'permission_outcome' && x.data.requestOrder === e.order);
      const shown = answer !== undefined && answer.order <= limit && answer.kind === 'permission_outcome' ? answer : null;
      out.push([e.order, shown?.order ?? null, e.data.gatesOrder, shown === null ? 'pending' : shown.data.decision, shown === null ? null : shown.data.decider]);
    } else if (e.kind === 'permission_outcome' && e.data.requestOrder === null) {
      out.push([null, e.order, e.data.gatesOrder, e.data.decision, e.data.decider]);
    }
  }
  return out;
}

describe('the decision trail: properties', () => {
  it('P-T7 [4.5] for any valid log and every cursor, the trail equals an independent oracle', () => {
    fc.assert(
      fc.property(arbEventLog({ maxLength: 40 }), (events) => {
        deepFreeze(events);
        const state = createTimeline(events);
        for (let c = 0; c < events.length; c++) expect(rows(at(state, c).trail), `cursor ${c}`).toEqual(oracle(events, c));
        return true;
      }),
    );
  });

  it('P-T8 [4.5] the trail holds exactly the permission requests and outcomes at or before the cursor, each once, in order', () => {
    fc.assert(
      fc.property(arbEventLog({ minLength: 1, maxLength: 40 }), fc.nat(), (events, pick) => {
        const c = pick % events.length;
        const limit = (events[c] as Event).order;
        const trail = at(createTimeline(events), c).trail;
        const shown: number[] = [];
        for (const e of trail) {
          if (e.request !== null) shown.push(e.request.order);
          if (e.outcome !== null) shown.push(e.outcome.order);
        }
        const permissionOrders = events.filter((e) => (e.kind === 'permission_request' || e.kind === 'permission_outcome') && e.order <= limit).map((e) => e.order);
        // Each permission Event at or before the cursor is shown once.
        expect([...shown].sort((a, b) => a - b)).toEqual(permissionOrders);
        // The entries are in order of the Event each starts at.
        const starts = trail.map((e) => (e.request ?? (e.outcome as Event)).order);
        expect(starts.every((s, i) => i === 0 || s > (starts[i - 1] as number))).toBe(true);
        // Nothing in the trail is ahead of the cursor, except the tool call a request gates.
        for (const e of trail) {
          expect((e.request ?? (e.outcome as Event)).order).toBeLessThanOrEqual(limit);
          if (e.outcome !== null) expect(e.outcome.order).toBeLessThanOrEqual(limit);
        }
        return true;
      }),
    );
  });

  it('P-T9 [4.5] each entry is consistent: the decision and decider come from its outcome, pending has no decider, the gated Event is a tool call', () => {
    fc.assert(
      fc.property(arbEventLog({ maxLength: 40 }), (events) => {
        for (const e of createTimeline(events).trailAll) {
          if (e.outcome === null) expect([e.decision, e.decider]).toEqual(['pending', null]);
          else expect([e.decision, e.decider]).toEqual([e.outcome.data.decision, e.outcome.data.decider]);
          if (e.gates !== null) expect(e.gates.kind).toBe('tool_call');
          if (e.request !== null) expect(e.gates?.order ?? null).toBe(events.some((x) => x.kind === 'tool_call' && x.order === e.request?.data.gatesOrder) ? e.request.data.gatesOrder : null);
          if (e.request !== null && e.outcome !== null) expect(e.outcome.data.requestOrder).toBe(e.request.order);
          if (e.request === null) expect(e.outcome?.data.requestOrder).toBeNull();
        }
        return true;
      }),
    );
  });

  it('P-T10 [4.5] as the cursor moves forward one Event at a time, decisions are only added, or change from pending to resolved, never removed', () => {
    fc.assert(
      fc.property(arbEventLog({ minLength: 1, maxLength: 40 }), (events) => {
        let state = createTimeline(events);
        for (let c = 1; c < events.length; c++) {
          const next = at(state, c);
          expect(next.trail.length).toBeGreaterThanOrEqual(state.trail.length);
          state.trail.forEach((before, i) => {
            const after = next.trail[i] as TrailEntry;
            expect(after.request).toBe(before.request);
            expect(after.gates).toBe(before.gates);
            if (before.outcome !== null) expect(after.outcome).toBe(before.outcome);
            else expect(['pending', after.outcome === null ? 'pending' : after.decision]).toContain(after.decision);
          });
          state = next;
        }
        return true;
      }),
    );
  });

  it('P-T11 [4.5] the trail depends on where the cursor is and not on how it got there', () => {
    fc.assert(
      fc.property(arbEventLog({ minLength: 1 }), arbActions, (events, actions) => {
        const walked = actions.reduce(reduceTimeline, createTimeline(events));
        const direct = at(createTimeline(events), walked.cursor);
        return jsonEqual(walked.trail, direct.trail) && jsonEqual(walked.trailAll, createTimeline(events).trailAll);
      }),
    );
  });

  it('P-T12 [4.5] every outcome of the log is in exactly one entry of trailAll, and every request in exactly one', () => {
    fc.assert(
      fc.property(arbEventLog({ maxLength: 40 }), (events) => {
        const all = createTimeline(events).trailAll;
        const countOf = (kind: string, pick: (e: TrailEntry) => Event | null): number[] =>
          events.filter((e) => e.kind === kind).map((e) => all.filter((x) => pick(x) === e).length);
        expect(countOf('permission_request', (x) => x.request).every((n) => n === 1)).toBe(true);
        expect(countOf('permission_outcome', (x) => x.outcome).every((n) => n === 1)).toBe(true);
        return true;
      }),
    );
  });

  it('P-T13 [4.5, 4.7] building the trail does not change the Events (deep-frozen), and is the same on a second build', () => {
    fc.assert(
      fc.property(arbEventLog({ maxLength: 40 }), (events) => {
        deepFreeze(events);
        return jsonEqual(buildTrail(events), buildTrail(events));
      }),
    );
  });
});
