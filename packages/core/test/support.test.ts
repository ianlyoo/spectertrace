import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { EVENT_KINDS } from '../src/contract/event.js';
import { validateEvents } from '../src/index.js';
import type { Event, EventKind } from '../src/index.js';
import { deepFreeze, isDeepFrozen } from './support/deepFreeze.js';
import { jsonEqual } from './support/jsonEqual.js';
import {
  buildLog,
  everyKindItems,
  hookRunEv,
  messageEv,
  outcomeEv,
  promptEv,
  requestEv,
  toolCallEv,
  toolResultEv,
  turnBoundaryEv,
  unrecognizedEv,
  usageEv,
} from './support/builders.js';
import { arbAction, arbActions, arbEvent, arbEventLog, arbEventOfKind, arbJson, arbJsonObject } from './support/arbitraries.js';

const SEED = 20260101; // fixed so the sample-based coverage checks below are the same on every run

describe('jsonEqual', () => {
  it('[1.10] treats equal data as equal, including own constructor and __proto__ keys', () => {
    const a = JSON.parse('{"constructor":[1],"__proto__":{"x":1},"n":[null,"s",true,{"k":2}]}') as unknown;
    const b = JSON.parse(JSON.stringify(a)) as unknown;
    expect(jsonEqual(a, b)).toBe(true);
    expect(jsonEqual({}, {})).toBe(true);
    expect(jsonEqual([], [])).toBe(true);
    expect(jsonEqual(Object.create(null), {})).toBe(true);
  });

  it('[1.10] detects the losses a round trip must not have', () => {
    expect(jsonEqual({ a: undefined }, {})).toBe(false); // JSON.stringify drops undefined
    expect(jsonEqual({}, { a: undefined })).toBe(false);
    expect(jsonEqual(-0, 0)).toBe(false);
    expect(jsonEqual(Number.NaN, Number.NaN)).toBe(true); // same value, so a test can compare it
    expect(jsonEqual(Number.NaN, null)).toBe(false); // JSON.stringify turns NaN into null
    expect(jsonEqual([1, undefined], [1, null])).toBe(false);
    // eslint-disable-next-line no-sparse-arrays
    expect(jsonEqual([1, , 3], [1, undefined, 3])).toBe(false);
    expect(jsonEqual([1, 2], { 0: 1, 1: 2 })).toBe(false);
    expect(jsonEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(jsonEqual({ a: 1, b: 2 }, { a: 1, c: 2 })).toBe(false);
    expect(jsonEqual({ a: [1, 2] }, { a: [1, 3] })).toBe(false);
    expect(jsonEqual('1', 1)).toBe(false);
    expect(jsonEqual(new Date(0), new Date(0))).toBe(false); // not plain data
    expect(jsonEqual({ a: JSON.parse('{"x":1}') }, { a: JSON.parse('{"x":2}') })).toBe(false);
  });

  it('[1.10] handles very deep data without recursion', () => {
    const make = (): unknown => {
      let v: unknown = 1;
      for (let i = 0; i < 50_000; i++) v = [v];
      return v;
    };
    expect(jsonEqual(make(), make())).toBe(true);
  });
});

describe('deepFreeze', () => {
  it('[9.2] makes writes throw at every depth, in objects and arrays', () => {
    const value = deepFreeze({ a: { b: [1, { c: 2 }] }, list: [[1]] });
    expect(() => {
      (value.a as { b: unknown[] }).b.push(3);
    }).toThrow(TypeError);
    expect(() => {
      ((value.a.b[1] as { c: number }).c as unknown) = 5;
    }).toThrow(TypeError);
    expect(() => {
      (value as Record<string, unknown>)['added'] = 1;
    }).toThrow(TypeError);
    expect(() => {
      delete (value as Record<string, unknown>)['a'];
    }).toThrow(TypeError);
    expect(() => {
      (value.list[0] as number[]).length = 0;
    }).toThrow(TypeError);
    expect(isDeepFrozen(value)).toBe(true);
  });

  it('[9.2] returns the same reference and freezes in place', () => {
    const original = { a: { b: 1 } };
    expect(deepFreeze(original)).toBe(original);
    expect(Object.isFrozen(original.a)).toBe(true);
  });

  it('[9.2] handles cycles, shared objects, and very deep data without recursion', () => {
    const cyc: Record<string, unknown> = {};
    cyc['self'] = cyc;
    expect(isDeepFrozen(deepFreeze(cyc))).toBe(true);
    let deep: Record<string, unknown> = {};
    for (let i = 0; i < 50_000; i++) deep = { next: deep };
    expect(isDeepFrozen(deepFreeze(deep))).toBe(true);
  });

  it('[9.2] isDeepFrozen reports an unfrozen nested object', () => {
    const v = { a: { b: 1 } };
    Object.freeze(v);
    expect(isDeepFrozen(v)).toBe(false);
  });

  it('[9.2] a deep-frozen valid log still validates, for any generated log', () => {
    fc.assert(
      fc.property(arbEventLog(), (log) => {
        deepFreeze(log);
        return isDeepFrozen(log) && validateEvents(log).length === 0;
      }),
    );
  });
});

describe('builders', () => {
  it('[1.1] build one valid event of every kind', () => {
    const events: Event[] = [
      promptEv(0),
      messageEv(1),
      toolCallEv(2),
      toolResultEv(3),
      requestEv(4),
      outcomeEv(5),
      hookRunEv(6),
      usageEv(7),
      turnBoundaryEv(8),
      unrecognizedEv(9),
    ];
    // Each unlinked request or outcome is valid on its own (the outcome matches nothing).
    expect(validateEvents(events)).toEqual([]);
    expect(events.map((e) => e.kind)).toEqual([...EVENT_KINDS]);
  });

  it('[1.2] default actors follow design 4.2', () => {
    expect(promptEv(0).actor).toBe('user');
    expect(messageEv(0).actor).toBe('agent');
    expect(requestEv(0).actor).toBe('policy');
    expect(hookRunEv(0).actor).toBe('hook');
    expect(outcomeEv(0, { decider: 'user' }).actor).toBe('user');
    expect(outcomeEv(0, { decider: 'policy' }).actor).toBe('policy');
    expect(outcomeEv(0, { decider: 'unknown' }).actor).toBe('policy');
    expect(unrecognizedEv(0).actor).toBe('unknown');
  });

  it('[1.7] source pointers follow the origin: 1-based lines for sessions, 0-based indexes for streams', () => {
    expect(promptEv(0).source).toEqual({ label: 'synthetic.jsonl', unit: 'line', position: 1 });
    expect(promptEv(4, {}, { origin: 'acp-stream' }).source).toEqual({ label: 'synthetic.stream', unit: 'stream-index', position: 4 });
    expect(promptEv(0, {}, { label: 'x.jsonl' }).source.label).toBe('x.jsonl');
  });

  it('[1.4] builders accept overrides for data and for actor, time and raw', () => {
    const e = toolCallEv(3, { args: { path: 'p' }, phase: 'progress' }, { actor: 'hook', time: { known: true, epochMs: 5 }, raw: { k: 1 } });
    expect(e).toMatchObject({ order: 3, actor: 'hook', time: { known: true, epochMs: 5 }, raw: { k: 1 }, data: { args: { path: 'p' }, phase: 'progress' } });
  });

  it('[1.4] buildLog assigns orders 0..n-1 and covers every kind', () => {
    const log = buildLog(everyKindItems());
    expect(log.map((e) => e.order)).toEqual(log.map((_, i) => i));
    expect(new Set(log.map((e) => e.kind))).toEqual(new Set<EventKind>(EVENT_KINDS));
    expect(validateEvents(log)).toEqual([]);
  });

  it('[1.8] buildLog links a request to a tool call that comes later, and an outcome back to its request', () => {
    const log = buildLog(everyKindItems());
    const request = log[3];
    const call = log[4];
    const outcome = log[5];
    if (request?.kind !== 'permission_request' || call?.kind !== 'tool_call' || outcome?.kind !== 'permission_outcome') throw new Error('unexpected fixture');
    expect(request.data).toMatchObject({ gatesOrder: 4, resolved: true, toolCallId: call.data.toolCallId });
    expect(outcome.data).toMatchObject({ requestOrder: 3, gatesOrder: 4 });
  });

  it('[2.5, 2.6, 2.13] unanswered requests stay unresolved, a user question gates nothing, an unmatched outcome has empty links', () => {
    const log = buildLog(everyKindItems());
    const question = log[7];
    const unmatched = log[8];
    if (question?.kind !== 'permission_request' || unmatched?.kind !== 'permission_outcome') throw new Error('unexpected fixture');
    expect(question.data).toMatchObject({ interaction: 'user_input', gatesOrder: null, resolved: false });
    expect(unmatched.data).toMatchObject({ requestOrder: null, gatesOrder: null });
  });

  it('[1.8] buildLog throws on a bad reference instead of building an invalid log', () => {
    expect(() => buildLog([{ kind: 'permission_request', gates: 'nope' }])).toThrow(/unknown key/);
    expect(() => buildLog([{ kind: 'permission_outcome', answers: 'nope' }])).toThrow(/unknown key/);
    expect(() => buildLog([{ kind: 'message', key: 'x' } as never, { kind: 'permission_request', gates: 'x' }])).toThrow();
    expect(() => buildLog([{ kind: 'permission_request', key: 'r', gates: 'r' }])).toThrow(/not a tool_call/);
    expect(() => buildLog([{ kind: 'permission_outcome', answers: 'r' }, { kind: 'permission_request', key: 'r' }])).toThrow(/later/);
    expect(() =>
      buildLog([{ kind: 'permission_request', key: 'r' }, { kind: 'permission_outcome', answers: 'r' }, { kind: 'permission_outcome', answers: 'r' }]),
    ).toThrow(/twice/);
    expect(() => buildLog([{ kind: 'tool_call', key: 'k' }, { kind: 'tool_call', key: 'k' }])).toThrow(/duplicate key/);
  });
});

describe('arbitraries', () => {
  it('P-S1 [1.4, 1.7] every generated log passes the validator, with orders 0..n-1', () => {
    fc.assert(
      fc.property(arbEventLog(), (log) => {
        expect(validateEvents(log)).toEqual([]);
        expect(log.map((e) => e.order)).toEqual(log.map((_, i) => i));
        return true;
      }),
    );
  });

  it('P-S2 [1.4] log length options are respected', () => {
    fc.assert(
      fc.property(fc.nat({ max: 6 }), fc.nat({ max: 6 }), (a, b) => {
        const min = Math.min(a, b);
        const max = Math.max(a, b);
        return fc.sample(arbEventLog({ minLength: min, maxLength: max }), { numRuns: 5, seed: SEED }).every((l) => l.length >= min && l.length <= max);
      }),
    );
  });

  it('P-11 [1.10] JSON.parse(JSON.stringify(e)) deep-equals e for every generated event', () => {
    fc.assert(
      fc.property(arbEventLog(), (log) => {
        return log.every((e) => jsonEqual(JSON.parse(JSON.stringify(e)), e));
      }),
    );
  });

  it('P-11b [1.10] a whole log survives a serialize and parse round trip, and still validates', () => {
    fc.assert(
      fc.property(arbEventLog(), (log) => {
        const back: unknown = JSON.parse(JSON.stringify(log));
        return jsonEqual(back, log) && validateEvents(back).length === 0;
      }),
    );
  });

  it('P-S3 [1.10] generated JSON values are valid JSON data and round trip', () => {
    fc.assert(
      fc.property(arbJson, (v) => {
        return jsonEqual(JSON.parse(JSON.stringify(v)), v);
      }),
    );
    fc.assert(
      fc.property(arbJsonObject, (v) => {
        return jsonEqual(JSON.parse(JSON.stringify(v)), v) && !Array.isArray(v);
      }),
    );
  });

  it('P-S4 [1.4] a single generated event is valid and has order 0', () => {
    fc.assert(
      fc.property(arbEvent, (e) => e.order === 0 && validateEvents([e]).length === 0),
    );
  });

  it('P-S5 [1.3] an event of any requested kind can be generated', () => {
    for (const kind of EVENT_KINDS) {
      const sample = fc.sample(arbEventOfKind(kind), { numRuns: 3, seed: SEED });
      expect(sample.length).toBe(3);
      for (const e of sample) expect(e.kind).toBe(kind);
    }
  });

  it('[9.2] generated logs cover the cases the properties need (fixed-seed sample)', () => {
    const logs = fc.sample(arbEventLog({ minLength: 10, maxLength: 30 }), { numRuns: 300, seed: SEED });
    const events = logs.flat();
    const has = (pred: (e: Event) => boolean): boolean => events.some(pred);
    expect(new Set(events.map((e) => e.kind))).toEqual(new Set<EventKind>(EVENT_KINDS));
    expect(has((e) => e.kind === 'permission_request' && e.data.resolved)).toBe(true);
    expect(has((e) => e.kind === 'permission_request' && !e.data.resolved)).toBe(true);
    expect(has((e) => e.kind === 'permission_request' && e.data.gatesOrder !== null)).toBe(true);
    expect(has((e) => e.kind === 'permission_request' && e.data.gatesOrder === null)).toBe(true);
    expect(has((e) => e.kind === 'permission_outcome' && e.data.requestOrder !== null)).toBe(true);
    expect(has((e) => e.kind === 'permission_outcome' && e.data.requestOrder === null)).toBe(true);
    expect(has((e) => e.kind === 'tool_call' && e.data.args !== null)).toBe(true);
    expect(has((e) => e.time.known)).toBe(true);
    expect(has((e) => !e.time.known)).toBe(true);
    expect(has((e) => e.origin === 'session-jsonl')).toBe(true);
    expect(has((e) => e.origin === 'acp-stream')).toBe(true);
    expect(has((e) => e.source.unit === 'stream-index' && e.source.position === 0)).toBe(true);
    // Awkward keys appear in generated data: own `__proto__` and `constructor` properties.
    const text = JSON.stringify(events);
    expect(text).toContain('"__proto__"');
    expect(text).toContain('"constructor"');
  });

  it('[9.2, 9.3] generated actions cover all three types and the hostile numbers', () => {
    const actions = fc.sample(arbAction, { numRuns: 600, seed: SEED });
    expect(new Set(actions.map((a) => a.type))).toEqual(new Set(['moveCursor', 'step', 'select']));
    const numbers = actions.map((a) => (a.type === 'moveCursor' ? a.to : a.type === 'step' ? a.by : a.order));
    expect(numbers.some((n) => Number.isNaN(n))).toBe(true);
    expect(numbers.some((n) => n === Number.POSITIVE_INFINITY)).toBe(true);
    expect(numbers.some((n) => n === Number.NEGATIVE_INFINITY)).toBe(true);
    expect(numbers.some((n) => n < 0 && Number.isFinite(n))).toBe(true);
    expect(numbers.some((n) => Math.abs(n) > 1e15 && Number.isFinite(n))).toBe(true);
    expect(numbers.some((n) => Number.isFinite(n) && !Number.isInteger(n))).toBe(true);
    expect(numbers.some((n) => Number.isInteger(n) && n >= 0 && n <= 40)).toBe(true);
    expect(fc.sample(arbActions, { numRuns: 50, seed: SEED }).every((l) => l.length <= 12)).toBe(true);
  });
});
