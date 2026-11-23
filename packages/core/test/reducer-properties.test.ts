// Cross-cutting properties of the reducer (task 14): determinism, and the cursor and the selection composing as they
// should. These sit on top of the unit tests of tasks 12 and 13; a failure here is a bug in those.

import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { createTimeline, parseAcpStream, parseSessionJsonl, reduceTimeline } from '../src/index.js';
import type { Event, TimelineAction, TimelineState } from '../src/index.js';
import { arbAction, arbActions, arbEventLog } from './support/arbitraries.js';
import { arbAcpText, arbApprovalSession, arbSessionText } from './support/arbitraries-text.js';
import { deepFreeze } from './support/deepFreeze.js';
import { readText } from './support/files.js';
import { jsonEqual } from './support/jsonEqual.js';
import { modelRun } from './support/timelineModel.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const moveTo = (to: number): TimelineAction => ({ type: 'moveCursor', to });

// Applies the actions, freezing every state first, so a reducer that changes the state it was given throws.
function runFrozen(state: TimelineState, actions: readonly TimelineAction[]): TimelineState {
  let current = deepFreeze(state);
  for (const action of actions) current = deepFreeze(reduceTimeline(current, deepFreeze({ ...action })));
  return current;
}

const arbMoves: fc.Arbitrary<TimelineAction[]> = fc.array(
  arbAction.filter((a) => a.type !== 'select'),
  { maxLength: 12 },
);
const arbSelects: fc.Arbitrary<TimelineAction[]> = fc.array(
  arbAction.filter((a) => a.type === 'select'),
  { maxLength: 6 },
);

// Everything a state may depend on: the Events, the cursor and the selected Event. Rebuilt from nothing else.
function rebuild(events: readonly Event[], cursor: number, selected: Event | null): TimelineState {
  let state = createTimeline(events);
  if (events.length > 0) state = reduceTimeline(state, moveTo(cursor));
  return selected === null ? state : reduceTimeline(state, { type: 'select', order: selected.order });
}

describe('determinism', () => {
  it('P-1 [4.7, 4.8, 9.2] the same Events and actions give deeply equal states, also from a separate copy of the Events, with every input and state frozen', () => {
    fc.assert(
      fc.property(arbEventLog(), arbActions, (events, actions) => {
        const first = runFrozen(createTimeline(deepFreeze(events)), actions);
        // A second run on the same input.
        expect(jsonEqual(runFrozen(createTimeline(events), actions), first)).toBe(true);
        // A third on a separate copy of the Events (equal values, other objects). The actions hold numbers that JSON
        // cannot carry (NaN, Infinity), so they are reused, not copied.
        const copy = deepFreeze(clone(events));
        expect(jsonEqual(runFrozen(createTimeline(copy), actions), first)).toBe(true);
        return true;
      }),
    );
  });

  it('P-1b [4.7, 4.8, 9.2] the whole chain is deterministic: text, adapter, timeline, actions, for session text and for ACP text', () => {
    const arbText: fc.Arbitrary<{ text: string; parse: (text: string) => readonly Event[] }> = fc.oneof(
      arbSessionText.map((text) => ({ text, parse: (x: string) => parseSessionJsonl(x, 'f').events })),
      arbAcpText.map((text) => ({ text, parse: (x: string) => parseAcpStream(x, 'f').events })),
    );
    fc.assert(
      fc.property(arbText, arbActions, ({ text, parse }, actions) => {
        const a = runFrozen(createTimeline(parse(text)), actions);
        const b = runFrozen(createTimeline(parse(text)), actions);
        return jsonEqual(a, b);
      }),
    );
  });

  it('P-1c [4.8] on the fixtures, two runs walk every cursor to the same states', () => {
    const files: [string, (t: string) => readonly Event[]][] = [
      ['session-basic.jsonl', (t) => parseSessionJsonl(t, 's').events],
      ['session-approvals.jsonl', (t) => parseSessionJsonl(t, 's').events],
      ['acp-tools.jsonl', (t) => parseAcpStream(t, 's').events],
      ['acp-approvals.jsonl', (t) => parseAcpStream(t, 's').events],
      ['acp-run-finished.jsonl', (t) => parseAcpStream(t, 's').events],
    ];
    for (const [name, parse] of files) {
      const text = readText(join(root, 'fixtures/synthetic', name));
      const a = createTimeline(parse(text));
      const b = createTimeline(parse(text));
      expect(a.events.length, name).toBeGreaterThan(5);
      for (let c = 0; c < a.events.length; c++) {
        expect(jsonEqual(reduceTimeline(a, moveTo(c)), reduceTimeline(b, moveTo(c))), `${name} cursor ${c}`).toBe(true);
      }
    }
  });

  it('P-1d [4.7] the state has no hidden history: it equals the state rebuilt from the Events, the cursor and the selected Event alone', () => {
    fc.assert(
      fc.property(arbEventLog(), arbActions, (events, actions) => {
        const walked = runFrozen(createTimeline(events), actions);
        expect(Object.keys(walked).sort()).toEqual(['cursor', 'events', 'selected', 'trail', 'trailAll']);
        return jsonEqual(walked, rebuild(events, walked.cursor, walked.selected));
      }),
    );
  });
});

describe('composition', () => {
  it('P-2 [4.9, 9.3] a sequence of cursor moves ends in the same state as one move to the cursor it reaches, and that cursor is the one an independent model gives', () => {
    fc.assert(
      fc.property(arbEventLog(), arbActions, arbMoves, (events, before, moves) => {
        const start = runFrozen(createTimeline(events), before);
        const sequence = runFrozen(start, moves);
        const single = reduceTimeline(start, moveTo(sequence.cursor));
        expect(jsonEqual(sequence, single)).toBe(true);
        // The cursor is the one an independent model computes (orders are 0..n-1 in these logs).
        expect(sequence.cursor).toBe(modelRun(events.length, [...before, ...moves]).cursor);
        return true;
      }),
    );
  });

  it('P-2b [4.9, 9.3] moves and selections do not affect each other: any interleaving equals the selections first, then one move, and equals the moves first, then the selections', () => {
    fc.assert(
      fc.property(arbEventLog(), arbMoves, arbSelects, fc.array(fc.boolean(), { maxLength: 20 }), (events, moves, selects, pattern) => {
        // Interleave the two lists, each keeping its own order: a true takes the next move, a false the next selection.
        const mixed: TimelineAction[] = [];
        let m = 0;
        let s = 0;
        for (let i = 0; m < moves.length || s < selects.length; i++) {
          const wantMove = pattern[i % Math.max(pattern.length, 1)] ?? true;
          const takeMove = m < moves.length && (wantMove || s >= selects.length);
          mixed.push(takeMove ? (moves[m++] as TimelineAction) : (selects[s++] as TimelineAction));
        }
        const start = createTimeline(events);
        const interleaved = runFrozen(start, mixed);
        const selectionsFirst = runFrozen(start, selects);
        const expected = events.length === 0 ? selectionsFirst : reduceTimeline(selectionsFirst, moveTo(interleaved.cursor));
        expect(jsonEqual(interleaved, expected)).toBe(true);
        expect(jsonEqual(interleaved, runFrozen(runFrozen(start, moves), selects))).toBe(true);
        return true;
      }),
    );
  });

  it('P-2c [4.9] a move to a position twice, or a selection twice, is the same as once', () => {
    fc.assert(
      fc.property(arbEventLog(), arbActions, arbAction, (events, before, action) => {
        const start = runFrozen(createTimeline(events), before);
        const once = reduceTimeline(start, action);
        const twice = reduceTimeline(once, action);
        if (action.type === 'step') return true; // a step is relative: doing it twice moves twice
        return jsonEqual(once, twice);
      }),
    );
  });

  it('P-2d [4.9] the selected Event is always the last selection that named an Event of the log, whatever the moves between', () => {
    fc.assert(
      fc.property(arbEventLog(), arbActions, (events, actions) => {
        const walked = runFrozen(createTimeline(events), actions);
        let expected: Event | null = null;
        for (const a of actions) {
          if (a.type !== 'select') continue;
          const hit = events.find((e) => e.order === a.order);
          if (hit !== undefined) expected = hit;
        }
        return walked.selected === expected;
      }),
    );
  });

  it('P-2e [4.5, 4.9] the trail is a function of the cursor: two different routes to the same cursor give the same trail', () => {
    fc.assert(
      fc.property(arbEventLog({ minLength: 1 }), arbActions, arbActions, (events, one, two) => {
        const a = runFrozen(createTimeline(events), one);
        const b = runFrozen(createTimeline(events), two);
        fc.pre(a.cursor === b.cursor);
        return jsonEqual(a.trail, b.trail);
      }),
    );
  });

  it('P-2f [4.9] approval sessions in any interleaving: walking the cursor to the end and back gives the first state again', () => {
    fc.assert(
      fc.property(arbApprovalSession, ({ text }) => {
        const state = createTimeline(parseSessionJsonl(text, 'a').events);
        const end = reduceTimeline(state, moveTo(Number.POSITIVE_INFINITY));
        const back = reduceTimeline(end, moveTo(Number.NEGATIVE_INFINITY));
        return jsonEqual(back, state) && end.trail.length === end.trailAll.length;
      }),
    );
  });
});

describe('coverage of the generators used here', () => {
  it('[9.2] a fixed-seed sample has logs where the cursor moves, a selection is made, and the trail has pending and resolved decisions', () => {
    const samples = fc.sample(fc.tuple(arbEventLog({ minLength: 3, maxLength: 30 }), arbActions), { numRuns: 400, seed: 20260107 });
    const states = samples.map(([events, actions]) => ({ events, state: runFrozen(createTimeline(events), actions) }));
    expect(states.some(({ state }) => state.cursor > 0)).toBe(true);
    expect(states.some(({ state }) => state.selected !== null)).toBe(true);
    expect(states.some(({ state }) => state.trail.some((e) => e.decision === 'pending'))).toBe(true);
    expect(states.some(({ state }) => state.trail.some((e) => e.decision !== 'pending'))).toBe(true);
    expect(states.some(({ state }) => state.trailAll.length > state.trail.length)).toBe(true);
    expect(states.some(({ state }) => state.cursor === state.events.length - 1 && state.events.length > 2)).toBe(true);
    const moves = fc.sample(arbMoves, { numRuns: 100, seed: 1 });
    expect(moves.some((m) => m.length > 3)).toBe(true);
    expect(moves.flat().every((a) => a.type !== 'select')).toBe(true);
    expect(fc.sample(arbSelects, { numRuns: 50, seed: 2 }).flat().every((a) => a.type === 'select')).toBe(true);
  });
});
