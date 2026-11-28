import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { validateEvents } from '../src/index.js';
import type { Violation, ViolationCode } from '../src/index.js';
import { outcomeEv, requestEv } from './support/builders.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = Record<string, any>;

// Every code the validator can return. The type forces this list to stay complete; the last test checks coverage.
const ALL_CODES: Record<ViolationCode, true> = {
  'not-array': true,
  'not-object': true,
  unreadable: true,
  'too-many-violations': true,
  'missing-field': true,
  'unexpected-field': true,
  'bad-type': true,
  'bad-order': true,
  'duplicate-order': true,
  'order-not-increasing': true,
  'bad-actor': true,
  'bad-kind': true,
  'bad-origin': true,
  'bad-time': true,
  'bad-source': true,
  'source-not-increasing': true,
  'bad-raw': true,
  'bad-data': true,
  'bad-link': true,
  'resolved-without-outcome': true,
  'unresolved-with-outcome': true,
  'multiple-outcomes': true,
  'not-json': true,
  'too-deep': true,
  cyclic: true,
};
const seenCodes = new Set<string>();

type Expected = { order: number | null; field: string; code: ViolationCode };

function expectViolations(events: unknown, expected: Expected[]): void {
  const got = validateEvents(events);
  for (const v of got) seenCodes.add(v.code);
  expect(got.map(({ order, field, code }) => ({ order, field, code }))).toEqual(expected);
  for (const v of got) expect(v.message.length).toBeGreaterThan(0);
}

function ev(order: number, kind: string, data: Loose, extra: Loose = {}): Loose {
  return {
    order,
    actor: 'agent',
    kind,
    time: { known: false },
    source: { label: 'f.jsonl', unit: 'line', position: order + 1 },
    origin: 'session-jsonl',
    raw: {},
    data,
    ...extra,
  };
}

const toolRef = { name: 'read_file', nameSource: 'ide-tool-name' };

// A valid log with one event of every kind, a resolved tool approval and a user question that gates no tool call.
function log(): Loose[] {
  return [
    ev(0, 'prompt', { text: 'hello' }, { actor: 'user' }),
    ev(1, 'message', { text: 'hi', channel: 'say', partial: false, turnId: 't1' }),
    ev(2, 'tool_call', { toolCallId: 'c1', tool: toolRef, args: { path: 'a.txt' }, phase: 'start', status: 'pending', toolKind: null, updates: [] }),
    ev(
      3,
      'permission_request',
      {
        interaction: 'tool_approval',
        askId: 'a1',
        toolCallId: 'c1',
        modelToolUseId: null,
        consentRound: 1,
        question: 'ok?',
        tool: toolRef,
        args: null,
        options: [{ optionId: 'accept', name: 'Accept', kind: 'allow_once' }],
        gatesOrder: 2,
        resolved: true,
        trigger: { capability: 'fs_read', resource: 'a.txt', askType: 'implicit', scope: null, source: null, matchedRule: { effect: 'ask' }, workspaceRoot: '/workspace/project' },
      },
      { actor: 'policy' },
    ),
    ev(
      4,
      'permission_outcome',
      {
        decision: 'accept',
        selectedOption: 'accept',
        optionKind: 'allow_once',
        appliesTo: 'invocation',
        decider: 'user',
        deciderBasis: 'ide-option-selected',
        requestOrder: 3,
        gatesOrder: 2,
        askId: 'a1',
        toolCallId: 'c1',
        modelToolUseId: null,
        consentRound: 1,
      },
      { actor: 'user' },
    ),
    ev(5, 'tool_result', { toolCallId: 'c1', tool: null, args: null, success: true, status: 'completed' }),
    ev(6, 'hook_run', { hookName: 'scan', status: 'completed', actionType: 'runCommand', hookId: 'h', operationId: 'o' }, { actor: 'hook' }),
    ev(7, 'usage', { category: 'turn', values: { elapsedTime: 5 } }),
    ev(8, 'turn_boundary', { boundary: 'turn_end', stopReason: 'end_turn', status: null, error: null, executionId: 'e', turnId: 't' }),
    ev(9, 'unrecognized', { recordType: 'sub_agent_start' }, { actor: 'unknown' }),
    ev(
      10,
      'permission_request',
      {
        interaction: 'user_input',
        askId: null,
        toolCallId: null,
        modelToolUseId: null,
        consentRound: null,
        question: 'which?',
        tool: null,
        args: null,
        options: [],
        gatesOrder: null,
        resolved: false,
        trigger: null,
      },
      { actor: 'policy' },
    ),
  ];
}

describe('validateEvents: valid input', () => {
  it('[1.9] a valid log with every kind has no violations', () => {
    expect(validateEvents(log())).toEqual([]);
  });

  it('[1.9] an empty log has no violations', () => {
    expect(validateEvents([])).toEqual([]);
  });

  it('[1.2] the actor unknown is accepted for unrecognized events', () => {
    expect(validateEvents([ev(0, 'unrecognized', { recordType: 'x' }, { actor: 'unknown' })])).toEqual([]);
  });

  it('[1.7] a stream-index pointer may start at 0 and a line pointer at 1', () => {
    const e = ev(0, 'prompt', { text: 'x' }, { origin: 'acp-stream', source: { label: 's', unit: 'stream-index', position: 0 } });
    expect(validateEvents([e])).toEqual([]);
  });

  it('[1.5] a known time with a finite epochMs is accepted', () => {
    expect(validateEvents([ev(0, 'prompt', { text: 'x' }, { time: { known: true, epochMs: 1700000000000 } })])).toEqual([]);
  });

  it('[1.4] orders need not start at 0 or be contiguous, only unique and increasing', () => {
    const l = [ev(5, 'prompt', { text: 'a' }, { source: { label: 'f', unit: 'line', position: 1 } }), ev(9, 'prompt', { text: 'b' }, { source: { label: 'f', unit: 'line', position: 2 } })];
    expect(validateEvents(l)).toEqual([]);
  });
});

describe('validateEvents: one test per violation code', () => {
  it('[1.9] not-array', () => {
    for (const input of ['x', null, undefined, 5, {}, { length: 0 }]) {
      expectViolations(input, [{ order: null, field: '(events)', code: 'not-array' }]);
    }
  });

  it('[1.9] not-object', () => {
    expectViolations([null], [{ order: null, field: '(events)[0]', code: 'not-object' }]);
    expectViolations([1, []], [
      { order: null, field: '(events)[0]', code: 'not-object' },
      { order: null, field: '(events)[1]', code: 'not-object' },
    ]);
    expectViolations([new Date(0)], [{ order: null, field: '(events)[0]', code: 'not-object' }]);
  });

  it('[1.9] unreadable (a getter that throws)', () => {
    const e = log()[0] as Loose;
    Object.defineProperty(e, 'raw', {
      enumerable: true,
      get() {
        throw new Error('boom');
      },
    });
    expectViolations([e], [{ order: 0, field: '(event)', code: 'unreadable' }]);
  });

  it('[1.9] too-many-violations (output is capped)', () => {
    const e = ev(0, 'prompt', { text: 'x' }, { raw: { a: Array.from({ length: 2000 }, () => Number.NaN) } });
    const got = validateEvents([e]);
    expect(got).toHaveLength(1001);
    expect(got[1000]).toMatchObject({ order: null, field: '(events)', code: 'too-many-violations' });
    seenCodes.add('too-many-violations');
  });

  it('[1.9] missing-field (event and data)', () => {
    const a = log();
    delete (a[0] as Loose)['time'];
    expectViolations(a, [{ order: 0, field: 'time', code: 'missing-field' }]);
    const b = log();
    delete (b[0] as Loose)['data'].text;
    expectViolations(b, [{ order: 0, field: 'data.text', code: 'missing-field' }]);
    const c = log();
    delete (c[3] as Loose)['data'].options[0].kind;
    expectViolations(c, [{ order: 3, field: 'data.options[0].kind', code: 'missing-field' }]);
  });

  it('[5.18] the workspace root of a trigger: text and null are valid; missing or another type is reported at its field', () => {
    const present = log();
    expect((present[3] as Loose)['data'].trigger.workspaceRoot).toBe('/workspace/project');
    expect(validateEvents(present)).toEqual([]);
    const none = log();
    (none[3] as Loose)['data'].trigger.workspaceRoot = null;
    expect(validateEvents(none)).toEqual([]);
    const missing = log();
    delete (missing[3] as Loose)['data'].trigger.workspaceRoot;
    expectViolations(missing, [{ order: 3, field: 'data.trigger.workspaceRoot', code: 'missing-field' }]);
    const wrong = log();
    (wrong[3] as Loose)['data'].trigger.workspaceRoot = 5;
    expectViolations(wrong, [{ order: 3, field: 'data.trigger.workspaceRoot', code: 'bad-type' }]);
  });

  it('[1.9] unexpected-field (event and data)', () => {
    const a = log();
    (a[1] as Loose)['extra'] = 1;
    expectViolations(a, [{ order: 1, field: 'extra', code: 'unexpected-field' }]);
    const b = log();
    (b[1] as Loose)['data'].extra = 1;
    expectViolations(b, [{ order: 1, field: 'data.extra', code: 'unexpected-field' }]);
  });

  it('[1.9] bad-type (data fields)', () => {
    const a = log();
    (a[0] as Loose)['data'].text = 5;
    expectViolations(a, [{ order: 0, field: 'data.text', code: 'bad-type' }]);
    const b = log();
    (b[1] as Loose)['data'].channel = 'shout';
    expectViolations(b, [{ order: 1, field: 'data.channel', code: 'bad-type' }]);
    const c = log();
    (c[2] as Loose)['data'].tool = { name: 'x', nameSource: 'guess' };
    expectViolations(c, [{ order: 2, field: 'data.tool.nameSource', code: 'bad-type' }]);
    const d = log();
    (d[4] as Loose)['data'].decider = 'robot';
    expectViolations(d, [{ order: 4, field: 'data.decider', code: 'bad-type' }]);
    for (const bad of ['', 'because', 'IDE-OPTION-SELECTED', 5, null, ['acp-no-decider-field']]) {
      const e = log();
      (e[4] as Loose)['data'].deciderBasis = bad;
      expectViolations(e, [{ order: 4, field: 'data.deciderBasis', code: 'bad-type' }]);
    }
    for (const good of ['ide-option-selected', 'no-selection-recorded', 'acp-no-decider-field', 'acp-cancelled-no-responder']) {
      const e = log();
      (e[4] as Loose)['data'].deciderBasis = good;
      expect(validateEvents(e), good).toEqual([]);
    }
    const f = log();
    (f[3] as Loose)['data'].options = 'none';
    expectViolations(f, [{ order: 3, field: 'data.options', code: 'bad-type' }]);
    const g = log();
    (g[3] as Loose)['data'].gatesOrder = -1;
    expectViolations(g, [{ order: 3, field: 'data.gatesOrder', code: 'bad-type' }]);
  });

  it('[1.4] bad-order', () => {
    for (const bad of [-1, 1.5, '1', 2 ** 53, null]) {
      const l = log();
      (l[0] as Loose)['order'] = bad;
      const got = validateEvents(l);
      expect(got.find((v) => v.code === 'bad-order'), String(bad)).toMatchObject({ order: null, field: 'order' });
      got.forEach((v) => seenCodes.add(v.code));
    }
  });

  it('[1.4] duplicate-order', () => {
    const l = [ev(0, 'prompt', { text: 'a' }), ev(0, 'prompt', { text: 'b' }, { source: { label: 'f.jsonl', unit: 'line', position: 3 } })];
    expectViolations(l, [{ order: 0, field: 'order', code: 'duplicate-order' }]);
  });

  it('[1.4] order-not-increasing', () => {
    const l = [ev(0, 'prompt', { text: 'a' }), ev(2, 'prompt', { text: 'b' }, { source: { label: 'f.jsonl', unit: 'line', position: 2 } }), ev(1, 'prompt', { text: 'c' }, { source: { label: 'f.jsonl', unit: 'line', position: 3 } })];
    expectViolations(l, [{ order: 1, field: 'order', code: 'order-not-increasing' }]);
  });

  it('[1.2] bad-actor (and unknown only for unrecognized)', () => {
    const a = log();
    (a[0] as Loose)['actor'] = 'robot';
    expectViolations(a, [{ order: 0, field: 'actor', code: 'bad-actor' }]);
    const b = log();
    (b[0] as Loose)['actor'] = 'unknown';
    expectViolations(b, [{ order: 0, field: 'actor', code: 'bad-actor' }]);
    const c = log();
    (c[9] as Loose)['actor'] = 5;
    expectViolations(c, [{ order: 9, field: 'actor', code: 'bad-actor' }]);
  });

  it('[1.3] bad-kind (and the data is not checked against a guess)', () => {
    const a = log();
    (a[0] as Loose)['kind'] = 'thought';
    expectViolations(a, [{ order: 0, field: 'kind', code: 'bad-kind' }]);
  });

  it('[1.9] bad-origin', () => {
    const a = log();
    (a[0] as Loose)['origin'] = 'file';
    expectViolations(a, [{ order: 0, field: 'origin', code: 'bad-origin' }]);
  });

  it('[1.5] bad-time', () => {
    const cases: [unknown, string][] = [
      [{ known: true }, 'time.epochMs'],
      [{ known: true, epochMs: '5' }, 'time.epochMs'],
      [{ known: 'yes' }, 'time'],
      [{ known: false, epochMs: 1 }, 'time.epochMs'],
      [{ known: true, epochMs: 1, extra: 1 }, 'time.extra'],
      ['now', 'time'],
      [null, 'time'],
    ];
    for (const [time, field] of cases) {
      const a = log();
      (a[0] as Loose)['time'] = time;
      expectViolations(a, [{ order: 0, field, code: 'bad-time' }]);
    }
  });

  it('[1.7] bad-source', () => {
    const cases: [unknown, string][] = [
      [{ label: 'f', unit: 'line', position: 0 }, 'source.position'],
      [{ label: 'f', unit: 'stream-index', position: -1 }, 'source.position'],
      [{ label: 'f', unit: 'line', position: 1.5 }, 'source.position'],
      [{ label: 5, unit: 'line', position: 1 }, 'source.label'],
      [{ label: 'f', unit: 'row', position: 1 }, 'source.unit'],
      [{ label: 'f', unit: 'line', position: 1, extra: 1 }, 'source.extra'],
      ['f:1', 'source'],
    ];
    for (const [source, field] of cases) {
      const l = [ev(0, 'prompt', { text: 'a' }, { source })];
      expectViolations(l, [{ order: 0, field, code: 'bad-source' }]);
    }
  });

  it('[1.7] source-not-increasing (per label)', () => {
    const l = [
      ev(0, 'prompt', { text: 'a' }, { source: { label: 'f', unit: 'line', position: 5 } }),
      ev(1, 'prompt', { text: 'b' }, { source: { label: 'f', unit: 'line', position: 5 } }),
      ev(2, 'prompt', { text: 'c' }, { source: { label: 'g', unit: 'line', position: 1 } }), // other label: independent
      ev(3, 'prompt', { text: 'd' }, { source: { label: 'f', unit: 'line', position: 4 } }),
    ];
    expectViolations(l, [
      { order: 1, field: 'source.position', code: 'source-not-increasing' },
      { order: 3, field: 'source.position', code: 'source-not-increasing' },
    ]);
  });

  it('[1.9] bad-raw', () => {
    for (const raw of [[], 'x', 5, null]) {
      const a = log();
      (a[0] as Loose)['raw'] = raw;
      expectViolations(a, [{ order: 0, field: 'raw', code: 'bad-raw' }]);
    }
  });

  it('[1.9] bad-data', () => {
    for (const data of ['x', null, [], 5]) {
      const a = log();
      (a[0] as Loose)['data'] = data;
      expectViolations(a, [{ order: 0, field: 'data', code: 'bad-data' }]);
    }
  });

  it('[1.8] bad-link: missing target and wrong kind', () => {
    const a = log();
    (a[3] as Loose)['data'].gatesOrder = 99;
    expectViolations(a, [{ order: 3, field: 'data.gatesOrder', code: 'bad-link' }]);
    const b = log();
    (b[3] as Loose)['data'].gatesOrder = 0; // a prompt, not a tool call
    expectViolations(b, [{ order: 3, field: 'data.gatesOrder', code: 'bad-link' }]);
    const c = log();
    (c[4] as Loose)['data'].requestOrder = 2; // a tool call, not a request
    const got = validateEvents(c);
    expect(got).toContainEqual(expect.objectContaining({ order: 4, field: 'data.requestOrder', code: 'bad-link' }));
    got.forEach((v) => seenCodes.add(v.code));
    const d = log();
    (d[4] as Loose)['data'].gatesOrder = 3; // a request, not a tool call
    const got2 = validateEvents(d);
    expect(got2).toContainEqual(expect.objectContaining({ order: 4, field: 'data.gatesOrder', code: 'bad-link' }));
  });

  it('[4.5] bad-link: an outcome that comes before the request it answers', () => {
    const events = [outcomeEv(0, { requestOrder: 1 }), requestEv(1, { resolved: true })];
    expectViolations(events, [{ order: 0, field: 'data.requestOrder', code: 'bad-link' }]);
    // The same pair in the right order is valid.
    expect(validateEvents([requestEv(0, { resolved: true }), outcomeEv(1, { requestOrder: 0 })])).toEqual([]);
  });

  it('[2.5] resolved-without-outcome', () => {
    const l = log();
    l.splice(4, 1); // remove the outcome (orders stay unique and increasing)
    expectViolations(l, [{ order: 3, field: 'data.resolved', code: 'resolved-without-outcome' }]);
  });

  it('[2.5] unresolved-with-outcome', () => {
    const l = log();
    (l[3] as Loose)['data'].resolved = false;
    expectViolations(l, [{ order: 3, field: 'data.resolved', code: 'unresolved-with-outcome' }]);
  });

  it('[2.4] multiple-outcomes', () => {
    const l = log();
    l.push(ev(11, 'permission_outcome', { ...(l[4] as Loose)['data'] }, { actor: 'user' }));
    expectViolations(l, [{ order: 3, field: 'data.resolved', code: 'multiple-outcomes' }]);
  });

  it('[1.10] not-json: values that do not survive serialization', () => {
    class Thing {
      x = 1;
    }
    const sparse: unknown[] = [1, , 3]; // eslint-disable-line no-sparse-arrays
    const cases: [string, unknown, string][] = [
      ['undefined', undefined, 'raw.a'],
      ['NaN', Number.NaN, 'raw.a'],
      ['Infinity', Number.POSITIVE_INFINITY, 'raw.a'],
      ['negative zero', -0, 'raw.a'],
      ['bigint', 10n, 'raw.a'],
      ['function', () => 1, 'raw.a'],
      ['symbol', Symbol('s'), 'raw.a'],
      ['Date', new Date(0), 'raw.a'],
      ['Map', new Map(), 'raw.a'],
      ['class instance', new Thing(), 'raw.a'],
      ['nested in array', [1, Number.NaN], 'raw.a[1]'],
      ['sparse array', sparse, 'raw.a[1]'],
    ];
    for (const [name, value, field] of cases) {
      const e = ev(0, 'prompt', { text: 'x' }, { raw: { a: value } });
      const got = validateEvents([e]);
      expect(got.map((v) => ({ order: v.order, field: v.field, code: v.code })), name).toEqual([{ order: 0, field, code: 'not-json' }]);
      got.forEach((v) => seenCodes.add(v.code));
    }
  });

  it('[1.10] not-json also applies inside data', () => {
    const l = log();
    (l[7] as Loose)['data'].values = { n: Number.NaN };
    expectViolations(l, [{ order: 7, field: 'data.values.n', code: 'not-json' }]);
  });

  it('[1.9] too-deep: 64 levels are accepted, 65 are not (counted from the field value)', () => {
    const deep = (levels: number): Loose => {
      let v: Loose = {};
      for (let i = 1; i < levels; i++) v = { a: v };
      return v;
    };
    expect(validateEvents([ev(0, 'prompt', { text: 'x' }, { raw: deep(64) })])).toEqual([]);
    const got = validateEvents([ev(0, 'prompt', { text: 'x' }, { raw: deep(65) })]);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ order: 0, code: 'too-deep' });
    expect(got[0]?.field.startsWith('raw.a.a')).toBe(true);
    seenCodes.add('too-deep');
  });

  it('[1.9] cyclic', () => {
    const raw: Loose = {};
    raw['self'] = raw;
    expectViolations([ev(0, 'prompt', { text: 'x' }, { raw })], [{ order: 0, field: 'raw.self', code: 'cyclic' }]);
    const a: Loose = { b: {} };
    a['b'].back = a;
    expectViolations([ev(0, 'prompt', { text: 'x' }, { raw: a })], [{ order: 0, field: 'raw.b.back', code: 'cyclic' }]);
  });

  it('[9.4] every violation code has a test above', () => {
    expect([...seenCodes].sort()).toEqual(Object.keys(ALL_CODES).sort());
  });
});

describe('validateEvents: hostile input', () => {
  it('[1.9] a 10000-level nested object returns one too-deep violation and does not hang', () => {
    let v: Loose = {};
    for (let i = 0; i < 10000; i++) v = { a: v };
    const got = validateEvents([ev(0, 'prompt', { text: 'x' }, { raw: v })]);
    expect(got.map((x) => x.code)).toEqual(['too-deep']);
  });

  it('[1.9] a 10000-level nested array returns too-deep and does not hang', () => {
    let v: unknown[] = [];
    for (let i = 0; i < 10000; i++) v = [v];
    const got = validateEvents([ev(0, 'prompt', { text: 'x' }, { raw: { a: v } })]);
    expect(got.map((x) => x.code)).toEqual(['too-deep']);
  });

  it('[1.9] heavily shared (acyclic) data is walked in linear time', () => {
    let x: Loose = {};
    for (let i = 0; i < 40; i++) x = { l: x, r: x }; // 2^40 paths, 41 objects
    expect(validateEvents([ev(0, 'prompt', { text: 'x' }, { raw: x })])).toEqual([]);
  });

  it('[1.9] __proto__ and constructor are plain keys, not special', () => {
    const raw = JSON.parse('{"__proto__": {"x": 1}, "constructor": {"y": 2}}') as Loose;
    expect(validateEvents([ev(0, 'prompt', { text: 'x' }, { raw })])).toEqual([]);
    const e = JSON.parse('{"__proto__": 1}') as Loose;
    const got = validateEvents([e]);
    expect(got.some((v) => v.code === 'unexpected-field' && v.field === '__proto__')).toBe(true);
  });

  it('[1.9] an object with a null prototype is accepted as plain data', () => {
    const raw = Object.assign(Object.create(null) as Loose, { a: 1 });
    expect(validateEvents([ev(0, 'prompt', { text: 'x' }, { raw })])).toEqual([]);
  });
});

const wellFormed = (violations: unknown): boolean =>
  Array.isArray(violations) &&
  violations.every((v: Violation) => (v.order === null || Number.isSafeInteger(v.order)) && typeof v.field === 'string' && typeof v.code === 'string' && typeof v.message === 'string' && v.code in ALL_CODES);

const anything = fc.anything({
  withBigInt: true,
  withBoxedValues: true,
  withDate: true,
  withMap: true,
  withSet: true,
  withNullPrototype: true,
  withObjectString: true,
  withSparseArray: true,
  withTypedArray: true,
});

describe('validateEvents: properties', () => {
  it('P-V1 [1.9, 9.4] never throws for any value, and always returns well-formed violations', () => {
    fc.assert(fc.property(anything, (v) => wellFormed(validateEvents(v))));
  });

  it('P-V2 [1.9, 9.4] never throws for any array of values', () => {
    fc.assert(fc.property(fc.array(anything, { maxLength: 8 }), (vs) => wellFormed(validateEvents(vs))));
  });

  it('P-V3 [1.9, 9.4] replacing or removing any one field of a valid log never throws and gives well-formed violations', () => {
    // All key paths (objects only) of the valid log, down to depth 4.
    const paths: (string | number)[][] = [];
    const collect = (value: unknown, path: (string | number)[]): void => {
      if (path.length >= 4 || typeof value !== 'object' || value === null) return;
      for (const [k, child] of Object.entries(value)) {
        const p = [...path, Array.isArray(value) ? Number(k) : k];
        paths.push(p);
        collect(child, p);
      }
    };
    collect(log(), []);
    expect(paths.length).toBeGreaterThan(100);
    fc.assert(
      fc.property(fc.nat({ max: paths.length - 1 }), anything, fc.boolean(), (i, value, remove) => {
        const l = log();
        const path = paths[i] as (string | number)[];
        let target: Loose = l as unknown as Loose;
        for (const key of path.slice(0, -1)) target = target[key as string] as Loose;
        const last = path[path.length - 1] as string;
        if (remove) delete target[last];
        else target[last] = value;
        return wellFormed(validateEvents(l));
      }),
    );
  });

  it('P-V4 [1.9] the result depends only on the input (same input, same violations)', () => {
    fc.assert(fc.property(fc.array(anything, { maxLength: 6 }), (vs) => JSON.stringify(validateEvents(vs)) === JSON.stringify(validateEvents(vs))));
  });
});
