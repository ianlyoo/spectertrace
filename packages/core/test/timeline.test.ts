import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { createTimeline, reduceTimeline } from '../src/index.js';
import type { Event, TimelineAction, TimelineState } from '../src/index.js';
import { arbAction, arbActions, arbEventLog } from './support/arbitraries.js';
import type { TestAction } from './support/arbitraries.js';
import { buildLog, everyKindItems, promptEv } from './support/builders.js';
import { deepFreeze, isDeepFrozen } from './support/deepFreeze.js';
import { jsonEqual } from './support/jsonEqual.js';

// The generator in the test support declares its own action type (the reducer did not exist when it was written).
// This fails to compile if the two ever differ, in either direction.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const actionTypesAgree: Same<TestAction, TimelineAction> = true;

const log = (n: number): Event[] => Array.from({ length: n }, (_, i) => promptEv(i, { text: `p${i}` }, { source: { label: 'f', unit: 'line', position: i + 1 } }));
const run = (state: TimelineState, actions: readonly TimelineAction[]): TimelineState => actions.reduce(reduceTimeline, state);
const move = (to: number): TimelineAction => ({ type: 'moveCursor', to });
const step = (by: number): TimelineAction => ({ type: 'step', by });
const select = (order: number): TimelineAction => ({ type: 'select', order });

describe('createTimeline', () => {
  it('[4.3] the cursor is on the first Event and nothing is selected', () => {
    const events = log(4);
    expect(createTimeline(events)).toEqual({ events, cursor: 0, selected: null, trail: [], trailAll: [] });
  });

  it('[4.3] an empty log has the cursor -1 and nothing selected', () => {
    expect(createTimeline([])).toEqual({ events: [], cursor: -1, selected: null, trail: [], trailAll: [] });
  });

  it('[4.2] the state holds the Events as given, without copying them', () => {
    const events = log(3);
    expect(createTimeline(events).events).toBe(events);
  });

  it('[4.3] the first Event does not need the order 0', () => {
    const events = [promptEv(7, {}, { source: { label: 'f', unit: 'line', position: 1 } }), promptEv(9, {}, { source: { label: 'f', unit: 'line', position: 2 } })];
    const state = createTimeline(events);
    expect(state.cursor).toBe(0);
    expect(reduceTimeline(state, select(9)).selected).toBe(events[1]);
    expect(reduceTimeline(state, select(0)).selected).toBeNull();
  });

  it('[4.2] it accepts a log built with every kind of Event, and deep-frozen input', () => {
    const events = deepFreeze(buildLog(everyKindItems()));
    expect(createTimeline(events).events).toHaveLength(events.length);
  });

  it('[4.2] Events that break the log contract are refused with a TypeError that names the first violation', () => {
    const duplicate = [promptEv(0), { ...promptEv(0), source: { label: 'synthetic.jsonl', unit: 'line' as const, position: 2 } }];
    expect(() => createTimeline(duplicate)).toThrow(TypeError);
    expect(() => createTimeline(duplicate)).toThrow(/duplicate-order at event 0, order/);
    const bad = [{ ...promptEv(0), kind: 'thought' }] as unknown as Event[];
    expect(() => createTimeline(bad)).toThrow(/bad-kind at event 0, kind/);
    expect(() => createTimeline('events' as unknown as Event[])).toThrow(/not-array at \(events\)/);
    expect(() => createTimeline([null] as unknown as Event[])).toThrow(/not-object/);
    expect(() => createTimeline([promptEv(1), promptEv(0)])).toThrow(/order-not-increasing/);
  });

  it('[4.2] the message gives the number of violations', () => {
    const many = [{ ...promptEv(0), actor: 'x' }, { ...promptEv(1), actor: 'y' }] as unknown as Event[];
    expect(() => createTimeline(many)).toThrow(/2 violation\(s\)/);
  });
});

describe('reduceTimeline: moveCursor', () => {
  const state = createTimeline(log(5));

  it('[4.4] moves to an index inside the log', () => {
    expect(reduceTimeline(state, move(3)).cursor).toBe(3);
    expect(reduceTimeline(state, move(4)).cursor).toBe(4);
    expect(reduceTimeline(reduceTimeline(state, move(3)), move(0)).cursor).toBe(0);
  });

  it('[4.4] clamps an index below 0 to 0 and above the last Event to the last', () => {
    expect(reduceTimeline(state, move(-1)).cursor).toBe(0);
    expect(reduceTimeline(state, move(-1000)).cursor).toBe(0);
    expect(reduceTimeline(state, move(5)).cursor).toBe(4);
    expect(reduceTimeline(state, move(1e9)).cursor).toBe(4);
    expect(reduceTimeline(state, move(Number.MAX_SAFE_INTEGER)).cursor).toBe(4);
    expect(reduceTimeline(state, move(Number.MIN_SAFE_INTEGER)).cursor).toBe(0);
    expect(reduceTimeline(state, move(1e300)).cursor).toBe(4);
    expect(reduceTimeline(state, move(-1e300)).cursor).toBe(0);
  });

  it('[4.4] an infinite index goes to the end it points to', () => {
    expect(reduceTimeline(state, move(Number.POSITIVE_INFINITY)).cursor).toBe(4);
    expect(reduceTimeline(state, move(Number.NEGATIVE_INFINITY)).cursor).toBe(0);
  });

  it('[4.4] an index with a fraction is truncated toward zero', () => {
    expect(reduceTimeline(state, move(1.9)).cursor).toBe(1);
    expect(reduceTimeline(state, move(2.5)).cursor).toBe(2);
    expect(reduceTimeline(state, move(-0.5)).cursor).toBe(0);
    expect(reduceTimeline(state, move(-1.5)).cursor).toBe(0);
    expect(reduceTimeline(state, move(3.999999999)).cursor).toBe(3);
  });

  it('[4.4] negative zero gives the cursor 0 and not -0', () => {
    const at = reduceTimeline(reduceTimeline(state, move(3)), move(-0));
    expect(Object.is(at.cursor, 0)).toBe(true);
    expect(Object.is(reduceTimeline(reduceTimeline(state, move(3)), move(-0.9)).cursor, 0)).toBe(true);
  });

  it('[4.4] NaN has no position, so the state is the same object', () => {
    expect(reduceTimeline(state, move(Number.NaN))).toBe(state);
    const at = reduceTimeline(state, move(2));
    expect(reduceTimeline(at, move(Number.NaN))).toBe(at);
  });

  it('[4.1] moving to the position the cursor is on gives the same object', () => {
    expect(reduceTimeline(state, move(0))).toBe(state);
    expect(reduceTimeline(state, move(-5))).toBe(state);
    const end = reduceTimeline(state, move(4));
    expect(reduceTimeline(end, move(99))).toBe(end);
  });

  it('[4.1] a move gives a new state that shares the Events and the selection, and leaves the old state unchanged', () => {
    const picked = reduceTimeline(state, select(2));
    const moved = reduceTimeline(picked, move(3));
    expect(moved).not.toBe(picked);
    expect(moved.events).toBe(picked.events);
    expect(moved.selected).toBe(picked.selected);
    expect(picked.cursor).toBe(0);
    expect(moved.cursor).toBe(3);
  });

  it('[4.4] a log with one Event keeps the cursor on it', () => {
    const one = createTimeline(log(1));
    expect(reduceTimeline(one, move(5))).toBe(one);
    expect(reduceTimeline(one, step(-5))).toBe(one);
    expect(one.cursor).toBe(0);
  });

  it('[4.4] an empty log has no cursor to move: every action gives the same state', () => {
    const empty = createTimeline([]);
    for (const action of [move(0), move(5), move(-1), move(Number.NaN), step(1), step(-1), select(0)]) {
      expect(reduceTimeline(empty, action)).toBe(empty);
    }
    expect(empty.cursor).toBe(-1);
  });
});

describe('reduceTimeline: step', () => {
  const state = reduceTimeline(createTimeline(log(5)), move(2));

  it('[4.9] steps forward and back from the cursor', () => {
    expect(reduceTimeline(state, step(1)).cursor).toBe(3);
    expect(reduceTimeline(state, step(2)).cursor).toBe(4);
    expect(reduceTimeline(state, step(-1)).cursor).toBe(1);
    expect(reduceTimeline(state, step(-2)).cursor).toBe(0);
    expect(reduceTimeline(state, step(0))).toBe(state);
  });

  it('[4.4] clamps at both ends, also for infinite and huge steps', () => {
    expect(reduceTimeline(state, step(3)).cursor).toBe(4);
    expect(reduceTimeline(state, step(-3)).cursor).toBe(0);
    expect(reduceTimeline(state, step(Number.POSITIVE_INFINITY)).cursor).toBe(4);
    expect(reduceTimeline(state, step(Number.NEGATIVE_INFINITY)).cursor).toBe(0);
    expect(reduceTimeline(state, step(1e300)).cursor).toBe(4);
    expect(reduceTimeline(state, step(Number.MIN_SAFE_INTEGER)).cursor).toBe(0);
  });

  it('[4.9] a step is a move to cursor + by, so a fraction is truncated after the addition', () => {
    // 2 + 0.5 = 2.5 -> 2; 2 + 1.5 = 3.5 -> 3; 2 - 0.5 = 1.5 -> 1; 2 - 1.5 = 0.5 -> 0.
    expect(reduceTimeline(state, step(0.5))).toBe(state);
    expect(reduceTimeline(state, step(1.5)).cursor).toBe(3);
    expect(reduceTimeline(state, step(-0.5)).cursor).toBe(1);
    expect(reduceTimeline(state, step(-1.5)).cursor).toBe(0);
  });

  it('[4.4] NaN gives the same state', () => {
    expect(reduceTimeline(state, step(Number.NaN))).toBe(state);
  });

  it('[4.9] a step gives the state of the move to the same position', () => {
    for (const by of [-9, -2, -1, 0, 1, 2, 9]) {
      expect(reduceTimeline(state, step(by))).toEqual(reduceTimeline(state, move(state.cursor + by)));
    }
  });
});

describe('reduceTimeline: select', () => {
  const events = log(5);
  const state = createTimeline(events);

  it('[4.6] selects the Event with the given order', () => {
    expect(reduceTimeline(state, select(3)).selected).toBe(events[3]);
    expect(reduceTimeline(state, select(0)).selected).toBe(events[0]);
    expect(reduceTimeline(state, select(4)).selected).toBe(events[4]);
  });

  it('[4.6] an order that no Event has changes nothing, and gives the same object', () => {
    const picked = reduceTimeline(state, select(2));
    for (const order of [-1, 5, 99, 1.5, 2.0000001, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.MAX_SAFE_INTEGER, 2 ** 60, -0.5]) {
      expect(reduceTimeline(picked, select(order)), String(order)).toBe(picked);
      expect(reduceTimeline(state, select(order)), String(order)).toBe(state);
    }
  });

  it('[4.6] selecting the selected Event again gives the same object', () => {
    const picked = reduceTimeline(state, select(2));
    expect(reduceTimeline(picked, select(2))).toBe(picked);
  });

  it('[4.6] selecting another Event replaces the selection', () => {
    const picked = reduceTimeline(reduceTimeline(state, select(2)), select(4));
    expect(picked.selected).toBe(events[4]);
  });

  it('[4.6] negative zero is the order 0', () => {
    expect(reduceTimeline(state, select(-0)).selected).toBe(events[0]);
  });

  it('[4.9] the selection and the cursor do not affect each other', () => {
    const picked = reduceTimeline(state, select(3));
    expect(picked.cursor).toBe(0);
    const moved = run(picked, [move(4), step(-2), move(1)]);
    expect(moved.selected).toBe(events[3]);
    expect(moved.cursor).toBe(1);
    const selectedAfter = reduceTimeline(moved, select(0));
    expect(selectedAfter.cursor).toBe(1);
  });

  it('[4.6] finds every Event of a log whose orders do not start at 0 and have gaps', () => {
    const gapped = [3, 8, 9, 40, 1000].map((order, i) => promptEv(order, {}, { source: { label: 'f', unit: 'line', position: i + 1 } }));
    const s = createTimeline(gapped);
    for (const e of gapped) expect(reduceTimeline(s, select(e.order)).selected).toBe(e);
    for (const order of [0, 2, 4, 10, 39, 41, 999, 1001]) expect(reduceTimeline(s, select(order))).toBe(s);
  });

  it('[4.1] an action of an unknown type changes nothing', () => {
    expect(reduceTimeline(state, { type: 'rewind' } as unknown as TimelineAction)).toBe(state);
    expect(reduceTimeline(state, {} as unknown as TimelineAction)).toBe(state);
  });
});

describe('the generator and the reducer agree', () => {
  it('[9.3] the action type of the test generator is the reducer action type', () => {
    expect(actionTypesAgree).toBe(true);
  });

  it('[9.3] every generated action is accepted by the reducer without a cast', () => {
    fc.assert(
      fc.property(arbAction, (action) => {
        const state = createTimeline(log(3));
        const next = reduceTimeline(state, action);
        return next.cursor >= 0 && next.cursor <= 2;
      }),
    );
  });
});

// --- properties ---

// An independent model: the clamp is written with a different method (floor of the absolute value, then the sign).
function modelIndex(to: number, count: number): number | null {
  if (Number.isNaN(to)) return null;
  if (to === Number.POSITIVE_INFINITY) return count - 1;
  if (to === Number.NEGATIVE_INFINITY) return 0;
  const whole = Math.sign(to) * Math.floor(Math.abs(to));
  if (whole <= 0) return 0;
  return whole >= count ? count - 1 : whole;
}

function modelRun(count: number, actions: readonly TimelineAction[]): { cursor: number; selected: number | null } {
  let cursor = count === 0 ? -1 : 0;
  let selected: number | null = null;
  for (const a of actions) {
    if (a.type === 'select') {
      if (Number.isSafeInteger(a.order) && a.order >= 0 && a.order < count) selected = a.order + 0; // orders are 0..n-1 in these logs; + 0 turns -0 into 0
    } else if (count > 0) {
      const target = a.type === 'moveCursor' ? a.to : cursor + a.by;
      const next = modelIndex(target, count);
      if (next !== null) cursor = next;
    }
  }
  return { cursor, selected };
}

describe('reduceTimeline: properties', () => {
  it('P-T1 [4.1, 4.4] for any log and any actions, the cursor stays in range, and the inputs (deep-frozen) are not changed', () => {
    fc.assert(
      fc.property(arbEventLog(), arbActions, (events, actions) => {
        deepFreeze(events);
        const frozenActions = deepFreeze(actions.map((a) => ({ ...a })));
        const first = createTimeline(events);
        let state = first;
        for (const action of frozenActions) {
          const before = state;
          state = reduceTimeline(state, action);
          expect(state.cursor).toBe(events.length === 0 ? -1 : Math.min(Math.max(state.cursor, 0), events.length - 1));
          expect(Number.isInteger(state.cursor)).toBe(true);
          expect(Object.is(state.cursor, -0)).toBe(false);
          expect(state.events).toBe(events);
          expect(isDeepFrozen(before.events)).toBe(true);
          if (state.selected !== null) expect(events).toContain(state.selected);
        }
        expect(first.cursor).toBe(events.length === 0 ? -1 : 0);
        expect(first.selected).toBeNull();
        return true;
      }),
    );
  });

  it('P-T2 [4.4, 4.6, 4.9] the reducer agrees with an independent model of the cursor and the selection', () => {
    fc.assert(
      fc.property(fc.nat({ max: 12 }), arbActions, (count, actions) => {
        const events = log(count);
        const state = run(createTimeline(events), actions);
        const expected = modelRun(count, actions);
        expect(state.cursor).toBe(expected.cursor);
        expect(state.selected?.order ?? null).toBe(expected.selected);
        return true;
      }),
    );
  });

  it('P-T3 [4.6] an action that names an order no Event has returns the identical state object', () => {
    fc.assert(
      fc.property(arbEventLog({ minLength: 1 }), fc.oneof(fc.double(), fc.integer({ min: -50, max: 5000 }), fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, -0)), (events, order) => {
        const state = createTimeline(events);
        fc.pre(!events.some((e) => e.order === order));
        return reduceTimeline(state, select(order)) === state;
      }),
    );
  });

  it('P-T4 [4.6] selecting any Event of any log picks exactly that Event, and leaves the cursor where it was', () => {
    fc.assert(
      fc.property(arbEventLog({ minLength: 1 }), fc.nat(), arbActions, (events, pick, prior) => {
        const target = events[pick % events.length] as Event;
        const before = run(createTimeline(events), prior);
        const after = reduceTimeline(before, select(target.order));
        return after.selected === target && after.cursor === before.cursor;
      }),
    );
  });

  it('P-T5 [4.1] an action never makes an Event or the log appear or disappear: the Events are the same array', () => {
    fc.assert(fc.property(arbEventLog(), arbActions, (events, actions) => run(createTimeline(events), actions).events === events));
  });

  it('P-T6 [4.7] the state survives a serialize and parse round trip (it is plain data)', () => {
    fc.assert(
      fc.property(arbEventLog(), arbActions, (events, actions) => {
        const state = run(createTimeline(events), actions);
        return jsonEqual(JSON.parse(JSON.stringify(state)), state);
      }),
    );
  });
});
