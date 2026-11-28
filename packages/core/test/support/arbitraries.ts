// fast-check generators for events, logs and reducer actions. Private to tests.
//
// Generated logs are valid by construction: they go through `buildLog`, so orders, source pointers and permission
// links satisfy the log contract. Values are chosen to be awkward on purpose: keys such as `__proto__` and
// `constructor`, empty strings, lone surrogates, extreme numbers, unknown times, and both origins.

import fc from 'fast-check';
import { EVENT_KINDS, TOOL_NAME_SOURCES } from '../../src/contract/event.js';
import type { Event, EventKind, JsonObject, JsonValue, Origin, Time } from '../../src/index.js';
import { buildLog } from './builders.js';
import type { BuildOptions, LogItem } from './builders.js';

// --- JSON ---

const arbKey = fc.oneof(
  { weight: 3, arbitrary: fc.constantFrom('__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty', 'a', 'b', '') },
  { weight: 2, arbitrary: fc.string({ maxLength: 8 }) },
);

// Lone surrogates are included (unit 'binary'). They survive JSON.stringify and JSON.parse unchanged.
const arbString = fc.oneof(
  { weight: 4, arbitrary: fc.string({ maxLength: 12 }) },
  { weight: 1, arbitrary: fc.string({ unit: 'binary', maxLength: 6 }) },
  { weight: 1, arbitrary: fc.constantFrom('', ' ', 'line\nbreak', '\u0000', '"quoted"', 'back\\slash') },
);

// Never -0, NaN or Infinity: those do not survive serialization (and the validator rejects them).
const arbNumber = fc.oneof(
  fc.integer(),
  fc.double({ noNaN: true, noDefaultInfinity: true }).map((n) => (n === 0 ? 0 : n)),
  fc.constantFrom(0, 1, -1, Number.MAX_SAFE_INTEGER, Number.MIN_SAFE_INTEGER, 1e300, -1e300, 5e-324),
);

const scalar = fc.oneof(fc.constant(null), fc.boolean(), arbNumber, arbString);

export const arbJson: fc.Arbitrary<JsonValue> = fc.letrec<{ json: JsonValue; array: JsonValue[]; object: JsonObject }>((tie) => ({
  json: fc.oneof({ maxDepth: 3, depthSize: 'small' }, scalar, tie('array'), tie('object')),
  array: fc.array(tie('json'), { maxLength: 4 }),
  // Object.fromEntries defines own data properties, so a key like `__proto__` stays plain data.
  object: fc.array(fc.tuple(arbKey, tie('json')), { maxLength: 4 }).map((entries) => Object.fromEntries(entries) as JsonObject),
})).json;

export const arbJsonObject: fc.Arbitrary<JsonObject> = fc
  .array(fc.tuple(arbKey, arbJson), { maxLength: 4 })
  .map((entries) => Object.fromEntries(entries) as JsonObject);

// --- Event parts ---

const strN = fc.option(arbString, { nil: null });
// Link keys come from a small pool, so that requests, outcomes and tool calls often share a key (design 5.5).
const keyN = (...values: string[]): fc.Arbitrary<string | null> => fc.option(fc.constantFrom(...values), { nil: null });
const callIdN = keyN('t1', 't2', 't3', 'run_command_t1', 'run_command_t2');
const askIdN = keyN('a1', 'a2', 'a3');
const roundN = fc.option(fc.integer({ min: 1, max: 2 }), { nil: null });
const toolRefN = fc.option(
  fc.record({ name: arbString, nameSource: fc.constantFrom(...TOOL_NAME_SOURCES) }),
  { nil: null },
);
const argsN = fc.option(arbJsonObject, { nil: null });
const orderish = fc.nat({ max: 1_000_000 });

const arbTime: fc.Arbitrary<Time> = fc.oneof(
  { weight: 1, arbitrary: fc.constant<Time>({ known: false }) },
  { weight: 1, arbitrary: fc.integer({ min: 0, max: 4_102_444_800_000 }).map((epochMs): Time => ({ known: true, epochMs })) },
);

// Items for each kind, without references. References are added by `resolveItems`.
type Pick = { pick: number; pick2: number };
type RawItem = { item: LogItem } & Pick;

const withPicks = (item: fc.Arbitrary<LogItem>): fc.Arbitrary<RawItem> =>
  fc.record({ item, pick: orderish, pick2: orderish });

const rawItem: fc.Arbitrary<RawItem> = fc.oneof(
  withPicks(fc.record({ kind: fc.constant('prompt' as const), data: fc.record({ text: arbString }) })),
  withPicks(
    fc.record({
      kind: fc.constant('message' as const),
      data: fc.record({ text: arbString, channel: fc.constantFrom('say' as const, 'reasoning' as const), partial: fc.boolean(), turnId: keyN('turn-1', 'turn-2') }),
    }),
  ),
  withPicks(
    fc.record({
      kind: fc.constant('tool_call' as const),
      data: fc.record({
        toolCallId: callIdN,
        tool: toolRefN,
        args: argsN,
        phase: fc.constantFrom('start' as const, 'progress' as const),
        status: strN,
        toolKind: strN,
        updates: fc.constant([] as never[]),
      }),
    }),
  ),
  withPicks(
    fc.record({
      kind: fc.constant('tool_result' as const),
      data: fc.record({ toolCallId: callIdN, tool: toolRefN, args: argsN, success: fc.option(fc.boolean(), { nil: null }), status: strN }),
    }),
  ),
  withPicks(
    fc.record({
      kind: fc.constant('permission_request' as const),
      data: fc.record({
        interaction: fc.constantFrom('tool_approval' as const, 'user_input' as const, 'turn_approval' as const, 'other' as const),
        askId: askIdN,
        toolCallId: callIdN,
        modelToolUseId: callIdN,
        consentRound: roundN,
        question: strN,
        tool: toolRefN,
        args: argsN,
        options: fc.array(fc.record({ optionId: arbString, name: strN, kind: strN }), { maxLength: 3 }),
        trigger: fc.option(
          fc.record({
            capability: strN,
            resource: strN,
            askType: strN,
            scope: strN,
            source: strN,
            matchedRule: fc.option(arbJsonObject, { nil: null }),
            workspaceRoot: strN,
          }),
          { nil: null },
        ),
      }),
    }),
  ),
  withPicks(
    fc.record({
      kind: fc.constant('permission_outcome' as const),
      data: fc.record({
        decision: fc.constantFrom('accept' as const, 'reject' as const, 'answered' as const, 'unknown' as const),
        selectedOption: strN,
        optionKind: strN,
        appliesTo: strN,
        decider: fc.constantFrom('user' as const, 'policy' as const, 'unknown' as const),
        deciderBasis: fc.constantFrom('ide-option-selected' as const, 'no-selection-recorded' as const, 'acp-no-decider-field' as const),
        askId: askIdN,
        toolCallId: callIdN,
        modelToolUseId: callIdN,
        consentRound: roundN,
      }),
    }),
  ),
  withPicks(
    fc.record({
      kind: fc.constant('hook_run' as const),
      data: fc.record({ hookName: strN, status: strN, actionType: strN, hookId: strN, operationId: strN }),
    }),
  ),
  withPicks(
    fc.record({
      kind: fc.constant('usage' as const),
      data: fc.record({ category: fc.constantFrom('turn' as const, 'credits' as const, 'context' as const, 'session' as const), values: arbJsonObject }),
    }),
  ),
  withPicks(
    fc.record({
      kind: fc.constant('turn_boundary' as const),
      data: fc.record({
        boundary: fc.constantFrom('session_start' as const, 'turn_start' as const, 'turn_end' as const, 'run_start' as const, 'run_end' as const, 'run_error' as const),
        stopReason: strN,
        status: strN,
        error: strN,
        executionId: strN,
        turnId: strN,
      }),
    }),
  ),
  withPicks(fc.record({ kind: fc.constant('unrecognized' as const), data: fc.record({ recordType: arbString }) })),
);

// Adds keys and references. A request gates a tool call only when it is a tool approval and a tool call exists
// (before or after it). An outcome answers an earlier, still unanswered request when there is one, and otherwise
// stays unmatched, which the contract allows (2.6).
function resolveItems(raw: readonly RawItem[]): LogItem[] {
  const toolKeys = raw.flatMap((r, i) => (r.item.kind === 'tool_call' ? [`t${i}`] : []));
  const open: string[] = [];
  return raw.map(({ item, pick, pick2 }, i): LogItem => {
    if (item.kind === 'tool_call') return { ...item, key: `t${i}` };
    if (item.kind === 'permission_request') {
      const key = `r${i}`;
      open.push(key);
      const gated = item.data?.interaction === 'tool_approval' && toolKeys.length > 0 && pick % (toolKeys.length + 1) < toolKeys.length;
      const target = gated ? toolKeys[pick % (toolKeys.length + 1)] : undefined;
      return target === undefined ? { ...item, key } : { ...item, key, gates: target };
    }
    if (item.kind === 'permission_outcome') {
      if (open.length > 0 && pick % 4 !== 0) {
        const [answered] = open.splice(pick2 % open.length, 1);
        return answered === undefined ? item : { ...item, answers: answered };
      }
      return item;
    }
    return item;
  });
}

// --- Logs and events ---

export interface LogOptions {
  minLength?: number;
  maxLength?: number;
}

export function arbEventLog(options: LogOptions = {}): fc.Arbitrary<Event[]> {
  const { minLength = 0, maxLength = 25 } = options;
  const arbOptions: fc.Arbitrary<BuildOptions> = fc.record({
    origin: fc.constantFrom<Origin>('session-jsonl', 'acp-stream'),
    label: fc.constantFrom('session.jsonl', 'run.stream', 'a b.jsonl', 'ünï.jsonl'),
  });
  return fc
    .tuple(fc.array(rawItem, { minLength, maxLength }), arbOptions, fc.array(arbTime, { minLength: 0, maxLength }))
    .map(([raw, defaults, times]) => {
      const items = resolveItems(raw).map((item, i): LogItem => {
        const time = times[i];
        return time === undefined ? item : { ...item, opts: { time } };
      });
      return buildLog(items, defaults);
    });
}

// One valid event (an unlinked one: a request is unresolved and gates nothing, an outcome matches nothing).
export const arbEvent: fc.Arbitrary<Event> = arbEventLog({ minLength: 1, maxLength: 1 }).map((log) => log[0] as Event);

export function arbEventOfKind(kind: EventKind): fc.Arbitrary<Event> {
  if (!EVENT_KINDS.includes(kind)) throw new Error(`unknown kind ${kind}`);
  return arbEventLog({ minLength: 1, maxLength: 12 })
    .map((log) => log.filter((e) => e.kind === kind))
    .filter((events) => events.length > 0)
    .map((events) => events[0] as Event);
}

// --- Reducer actions (design 6.1) ---
// Declared here because the reducer arrives in a later task; task 12 checks that these match its action type.
export type TestAction =
  | { type: 'moveCursor'; to: number }
  | { type: 'step'; by: number }
  | { type: 'select'; order: number };

// Mostly small indexes, plus values that must be handled: NaN, infinities, fractions, negatives, huge numbers,
// and orders or positions that do not exist.
const arbHostileNumber = fc.oneof(
  { weight: 6, arbitrary: fc.integer({ min: -5, max: 40 }) },
  { weight: 2, arbitrary: fc.double() },
  {
    weight: 2,
    arbitrary: fc.constantFrom(
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      Number.MAX_SAFE_INTEGER,
      Number.MIN_SAFE_INTEGER,
      2 ** 53,
      1e300,
      -1e300,
      -0,
      0.5,
      -0.5,
    ),
  },
);

export const arbAction: fc.Arbitrary<TestAction> = fc.oneof(
  arbHostileNumber.map((to): TestAction => ({ type: 'moveCursor', to })),
  arbHostileNumber.map((by): TestAction => ({ type: 'step', by })),
  arbHostileNumber.map((order): TestAction => ({ type: 'select', order })),
);

export const arbActions: fc.Arbitrary<TestAction[]> = fc.array(arbAction, { maxLength: 12 });

// --- Logs for chunk merging ---

// Mostly partial messages (fragments) drawn from small pools of channel, turn and origin, so that neighbours often
// could merge and often differ in exactly one respect. A few non-partial messages and other Events break runs.
const arbFragmentItem: fc.Arbitrary<LogItem> = fc
  .record({
    channel: fc.constantFrom('say' as const, 'reasoning' as const),
    turnId: fc.constantFrom<string | null>(null, 'turn-1', 'turn-2'),
    origin: fc.constantFrom<Origin>('acp-stream', 'acp-stream', 'acp-stream', 'session-jsonl'),
    text: fc.oneof({ weight: 4, arbitrary: fc.string({ maxLength: 6 }) }, { weight: 1, arbitrary: fc.constantFrom('', ' ', '\ud83d', '\ude00', '\n') }),
    partial: fc.constantFrom(true, true, true, true, true, false),
  })
  .map(({ channel, turnId, origin, text, partial }): LogItem => ({ kind: 'message', data: { text, channel, partial, turnId }, opts: { origin } }));

const arbBreakItem: fc.Arbitrary<LogItem> = fc.constantFrom<LogItem>({ kind: 'tool_call' }, { kind: 'usage' }, { kind: 'prompt' }, { kind: 'unrecognized' }, { kind: 'hook_run' }, { kind: 'turn_boundary' });

export const arbChunkyLog: fc.Arbitrary<Event[]> = fc
  .array(fc.oneof({ weight: 8, arbitrary: arbFragmentItem }, { weight: 2, arbitrary: arbBreakItem }), { maxLength: 40 })
  .map((items) => buildLog(items));
