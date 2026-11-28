// Validator for the log contract (1.9). It never throws, whatever it is given, so it can check hostile data too.

import { ACTORS, DECIDER_BASES, DECIDERS, EVENT_KINDS, ORIGINS, PERMISSION_DECISIONS, TOOL_NAME_SOURCES } from './event.js';
import { MAX_JSON_DEPTH } from './json.js';

export type ViolationCode =
  | 'not-array' // the input is not an array
  | 'not-object' // an element is not a plain object
  | 'unreadable' // reading the value threw (for example a throwing getter)
  | 'too-many-violations' // output was cut at the cap
  | 'missing-field'
  | 'unexpected-field'
  | 'bad-type' // a field inside `data` has the wrong type or value
  | 'bad-order'
  | 'duplicate-order'
  | 'order-not-increasing'
  | 'bad-actor'
  | 'bad-kind'
  | 'bad-origin'
  | 'bad-time'
  | 'bad-source'
  | 'source-not-increasing'
  | 'bad-raw'
  | 'bad-data'
  | 'bad-link' // a link points at no Event, or at an Event of the wrong kind
  | 'resolved-without-outcome'
  | 'unresolved-with-outcome'
  | 'multiple-outcomes'
  | 'not-json' // undefined, NaN, Infinity, -0, bigint, function, symbol, class instance, sparse array
  | 'too-deep'
  | 'cyclic';

export interface Violation {
  // The Event's order, or null when the Event has no usable order.
  order: number | null;
  // Path of the field, for example `data.gatesOrder` or `source.position`.
  field: string;
  code: ViolationCode;
  message: string;
}

const MAX_VIOLATIONS = 1000;

type Report = (field: string, code: ViolationCode, message: string) => void;
type Check = (value: unknown, path: string, report: Report) => void;
type PlainObject = Record<string, unknown>;

function isPlainObject(v: unknown): v is PlainObject {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const proto: unknown = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function isNonNegativeSafeInteger(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
}

// --- JSON purity: an iterative walk, so deep input cannot overflow the stack ---

interface Frame {
  value: object;
  path: string;
  keys: string[] | null; // null for arrays
  length: number;
  index: number;
}

function walkJson(root: unknown, rootPath: string, report: Report): void {
  const onPath = new Set<object>();
  const done = new Set<object>(); // fully visited, so heavily shared (acyclic) data is walked once
  const stack: Frame[] = [];

  const visit = (v: unknown, path: string): void => {
    if (v === null || typeof v === 'string' || typeof v === 'boolean') return;
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) report(path, 'not-json', 'a number must be finite');
      else if (Object.is(v, -0)) report(path, 'not-json', 'negative zero does not survive serialization');
      return;
    }
    if (typeof v !== 'object') {
      report(path, 'not-json', `a value of type ${typeof v} is not JSON`);
      return;
    }
    const isArray = Array.isArray(v);
    if (!isArray && !isPlainObject(v)) {
      report(path, 'not-json', 'only plain objects and arrays are allowed');
      return;
    }
    if (onPath.has(v)) {
      report(path, 'cyclic', 'the value contains itself');
      return;
    }
    if (done.has(v)) return;
    if (stack.length >= MAX_JSON_DEPTH) {
      report(path, 'too-deep', `nesting is deeper than ${MAX_JSON_DEPTH} levels`);
      return;
    }
    const keys = isArray ? null : Object.keys(v);
    onPath.add(v);
    stack.push({ value: v, path, keys, length: isArray ? (v as unknown[]).length : (keys as string[]).length, index: 0 });
  };

  visit(root, rootPath);
  for (;;) {
    const top = stack[stack.length - 1];
    if (top === undefined) return;
    if (top.index >= top.length) {
      stack.pop();
      onPath.delete(top.value);
      done.add(top.value);
      continue;
    }
    const i = top.index++;
    if (top.keys === null) {
      const arr = top.value as unknown[];
      const childPath = `${top.path}[${i}]`;
      if (!(i in arr)) {
        report(childPath, 'not-json', 'a sparse array hole does not survive serialization');
        continue;
      }
      visit(arr[i], childPath);
    } else {
      const key = top.keys[i] as string;
      visit((top.value as PlainObject)[key], `${top.path}.${key}`);
    }
  }
}

// --- Shape checks for Event.data ---

const leaf =
  (expected: string, ok: (v: unknown) => boolean): Check =>
  (v, path, report) => {
    if (!ok(v)) report(path, 'bad-type', `expected ${expected}`);
  };

const isString = (v: unknown): boolean => typeof v === 'string';
const text = leaf('a string', isString);
const textOrNull = leaf('a string or null', (v) => v === null || isString(v));
const bool = leaf('a boolean', (v) => typeof v === 'boolean');
const boolOrNull = leaf('a boolean or null', (v) => v === null || typeof v === 'boolean');
const safeIntOrNull = leaf('a safe integer or null', (v) => v === null || Number.isSafeInteger(v));
const orderOrNull = leaf('a non-negative safe integer or null', (v) => v === null || isNonNegativeSafeInteger(v));
const jsonObject = leaf('a JSON object', isPlainObject);
const jsonObjectOrNull = leaf('a JSON object or null', (v) => v === null || isPlainObject(v));
const oneOf = (values: readonly string[]): Check =>
  leaf(`one of: ${values.join(', ')}`, (v) => typeof v === 'string' && values.includes(v));

const arrayOf =
  (item: Check): Check =>
  (v, path, report) => {
    if (!Array.isArray(v)) {
      report(path, 'bad-type', 'expected an array');
      return;
    }
    for (let i = 0; i < v.length; i++) item(v[i], `${path}[${i}]`, report);
  };

const shape =
  (spec: Record<string, Check>, nullable = false): Check =>
  (v, path, report) => {
    if (nullable && v === null) return;
    if (!isPlainObject(v)) {
      report(path, 'bad-type', nullable ? 'expected an object or null' : 'expected an object');
      return;
    }
    for (const [key, check] of Object.entries(spec)) {
      if (!Object.hasOwn(v, key)) report(`${path}.${key}`, 'missing-field', 'the field is missing');
      else check(v[key], `${path}.${key}`, report);
    }
    for (const key of Object.keys(v)) {
      if (!Object.hasOwn(spec, key)) report(`${path}.${key}`, 'unexpected-field', 'the contract has no such field');
    }
  };

// A Source pointer inside `data` (the records folded into a tool call, 2.18). Positions are not compared with those
// of the Events here: the Event's own pointer is checked by `checkSource`.
const sourcePointer = leaf(
  'a Source pointer',
  (v) =>
    isPlainObject(v) &&
    Object.keys(v).length === 3 &&
    typeof v['label'] === 'string' &&
    (v['unit'] === 'line' || v['unit'] === 'stream-index') &&
    typeof v['position'] === 'number' &&
    Number.isSafeInteger(v['position']) &&
    v['position'] >= (v['unit'] === 'line' ? 1 : 0),
);

const toolRefOrNull = shape({ name: text, nameSource: oneOf(TOOL_NAME_SOURCES) }, true);

const DATA_SHAPES: Record<(typeof EVENT_KINDS)[number], Check> = {
  prompt: shape({ text }),
  message: shape({ text, channel: oneOf(['say', 'reasoning']), partial: bool, turnId: textOrNull }),
  tool_call: shape({
    toolCallId: textOrNull,
    tool: toolRefOrNull,
    args: jsonObjectOrNull,
    phase: oneOf(['start', 'progress']),
    status: textOrNull,
    toolKind: textOrNull,
    updates: arrayOf(shape({ source: sourcePointer, raw: jsonObject, phase: oneOf(['start', 'progress']), status: textOrNull })),
  }),
  tool_result: shape({
    toolCallId: textOrNull,
    tool: toolRefOrNull,
    args: jsonObjectOrNull,
    success: boolOrNull,
    status: textOrNull,
  }),
  permission_request: shape({
    interaction: oneOf(['tool_approval', 'user_input', 'turn_approval', 'other']),
    askId: textOrNull,
    toolCallId: textOrNull,
    modelToolUseId: textOrNull,
    consentRound: safeIntOrNull,
    question: textOrNull,
    tool: toolRefOrNull,
    args: jsonObjectOrNull,
    options: arrayOf(shape({ optionId: text, name: textOrNull, kind: textOrNull })),
    gatesOrder: orderOrNull,
    resolved: bool,
    trigger: shape(
      {
        capability: textOrNull,
        resource: textOrNull,
        askType: textOrNull,
        scope: textOrNull,
        source: textOrNull,
        matchedRule: jsonObjectOrNull,
        workspaceRoot: textOrNull,
      },
      true,
    ),
  }),
  permission_outcome: shape({
    decision: oneOf(PERMISSION_DECISIONS),
    selectedOption: textOrNull,
    optionKind: textOrNull,
    appliesTo: textOrNull,
    decider: oneOf(DECIDERS),
    deciderBasis: oneOf(DECIDER_BASES),
    requestOrder: orderOrNull,
    gatesOrder: orderOrNull,
    askId: textOrNull,
    toolCallId: textOrNull,
    modelToolUseId: textOrNull,
    consentRound: safeIntOrNull,
  }),
  hook_run: shape({
    hookName: textOrNull,
    status: textOrNull,
    actionType: textOrNull,
    hookId: textOrNull,
    operationId: textOrNull,
  }),
  usage: shape({ category: oneOf(['turn', 'credits', 'context', 'session']), values: jsonObject }),
  turn_boundary: shape({
    boundary: oneOf(['session_start', 'turn_start', 'turn_end', 'run_start', 'run_end', 'run_error']),
    stopReason: textOrNull,
    status: textOrNull,
    error: textOrNull,
    executionId: textOrNull,
    turnId: textOrNull,
  }),
  unrecognized: shape({ recordType: text }),
};

const EVENT_FIELDS = ['order', 'actor', 'kind', 'time', 'source', 'origin', 'raw', 'data'] as const;

// --- The validator ---

export function validateEvents(events: unknown): Violation[] {
  const violations: Violation[] = [];
  let overflow = false;
  const add = (order: number | null, field: string, code: ViolationCode, message: string): void => {
    if (violations.length >= MAX_VIOLATIONS) overflow = true;
    else violations.push({ order, field, code, message });
  };

  try {
    if (!Array.isArray(events)) {
      add(null, '(events)', 'not-array', 'expected an array of events');
    } else {
      checkEvents(events, add);
    }
  } catch {
    add(null, '(events)', 'unreadable', 'the input could not be read');
  }
  if (overflow) violations.push({ order: null, field: '(events)', code: 'too-many-violations', message: `output stops at ${MAX_VIOLATIONS} violations` });
  return violations;
}

type Add = (order: number | null, field: string, code: ViolationCode, message: string) => void;

function checkEvents(events: readonly unknown[], add: Add): void {
  const seenOrders = new Set<number>();
  const kindByOrder = new Map<number, string>();
  const lastPosition = new Map<string, number>();
  let previousOrder = -1;

  events.forEach((ev, index) => {
    if (!isPlainObject(ev)) {
      add(null, `(events)[${index}]`, 'not-object', `element ${index} is not a plain object`);
      return;
    }
    const order = isNonNegativeSafeInteger(ev['order']) ? ev['order'] : null;
    const report: Report = (field, code, message) => add(order, field, code, message);
    try {
      checkOneEvent(ev, order, report, { seenOrders, kindByOrder, lastPosition, getPrevious: () => previousOrder, setPrevious: (n) => (previousOrder = n) });
    } catch {
      report('(event)', 'unreadable', 'the event could not be read');
    }
  });

  try {
    checkLinks(events, kindByOrder, add);
  } catch {
    add(null, '(events)', 'unreadable', 'the links could not be checked');
  }
}

interface Context {
  seenOrders: Set<number>;
  kindByOrder: Map<number, string>;
  lastPosition: Map<string, number>;
  getPrevious: () => number;
  setPrevious: (n: number) => void;
}

function checkOneEvent(ev: PlainObject, order: number | null, report: Report, ctx: Context): void {
  // JSON purity of every top-level field. Depth is counted from each field's own value (see MAX_JSON_DEPTH).
  for (const key of Object.keys(ev)) walkJson(ev[key], key, report);

  for (const key of EVENT_FIELDS) {
    if (!Object.hasOwn(ev, key)) report(key, 'missing-field', 'the field is missing');
  }
  for (const key of Object.keys(ev)) {
    if (!(EVENT_FIELDS as readonly string[]).includes(key)) report(key, 'unexpected-field', 'the contract has no such field');
  }

  // order (1.4)
  if (Object.hasOwn(ev, 'order')) {
    if (order === null) {
      report('order', 'bad-order', 'order must be a non-negative safe integer');
    } else if (ctx.seenOrders.has(order)) {
      report('order', 'duplicate-order', 'order is not unique');
    } else {
      if (order < ctx.getPrevious()) report('order', 'order-not-increasing', 'order must increase with the position in the log');
      ctx.seenOrders.add(order);
      ctx.setPrevious(order);
    }
  }

  const kind = ev['kind'];
  const kindOk = typeof kind === 'string' && (EVENT_KINDS as readonly string[]).includes(kind);
  if (Object.hasOwn(ev, 'kind') && !kindOk) report('kind', 'bad-kind', 'kind is not one of the contract kinds');
  if (order !== null && kindOk && !ctx.kindByOrder.has(order)) ctx.kindByOrder.set(order, kind);

  // actor (1.2): `unknown` only for unrecognized events
  const actor = ev['actor'];
  if (Object.hasOwn(ev, 'actor')) {
    const okActor = typeof actor === 'string' && ((ACTORS as readonly string[]).includes(actor) || (actor === 'unknown' && kind === 'unrecognized'));
    if (!okActor) report('actor', 'bad-actor', 'actor must be user, agent, hook or policy (unknown is allowed for unrecognized events only)');
  }

  if (Object.hasOwn(ev, 'origin') && !(typeof ev['origin'] === 'string' && (ORIGINS as readonly string[]).includes(ev['origin']))) {
    report('origin', 'bad-origin', 'origin must be session-jsonl, acp-stream or approval-log');
  }

  // time (1.5)
  if (Object.hasOwn(ev, 'time')) checkTime(ev['time'], report);

  // source (1.7)
  if (Object.hasOwn(ev, 'source')) checkSource(ev['source'], report, ctx.lastPosition);

  if (Object.hasOwn(ev, 'raw') && !isPlainObject(ev['raw'])) report('raw', 'bad-raw', 'raw must be a JSON object');

  // data
  if (Object.hasOwn(ev, 'data')) {
    if (!isPlainObject(ev['data'])) report('data', 'bad-data', 'data must be an object');
    else if (kindOk) DATA_SHAPES[kind as (typeof EVENT_KINDS)[number]](ev['data'], 'data', report);
  }
}

function checkTime(time: unknown, report: Report): void {
  if (!isPlainObject(time) || typeof time['known'] !== 'boolean') {
    report('time', 'bad-time', 'time must be { known: true, epochMs } or { known: false }');
    return;
  }
  const allowed = time['known'] ? ['known', 'epochMs'] : ['known'];
  if (time['known'] && !(typeof time['epochMs'] === 'number' && Number.isFinite(time['epochMs']))) {
    report('time.epochMs', 'bad-time', 'epochMs must be a finite number when time is known');
  }
  for (const key of Object.keys(time)) {
    if (!allowed.includes(key)) report(`time.${key}`, 'bad-time', 'unexpected field for this time');
  }
}

function checkSource(source: unknown, report: Report, lastPosition: Map<string, number>): void {
  if (!isPlainObject(source)) {
    report('source', 'bad-source', 'source must be an object');
    return;
  }
  const { label, unit, position } = source;
  let ok = true;
  if (typeof label !== 'string') {
    report('source.label', 'bad-source', 'label must be a string');
    ok = false;
  }
  if (unit !== 'line' && unit !== 'stream-index') {
    report('source.unit', 'bad-source', 'unit must be line or stream-index');
    ok = false;
  }
  const minimum = unit === 'line' ? 1 : 0;
  if (!(typeof position === 'number' && Number.isSafeInteger(position) && position >= minimum)) {
    report('source.position', 'bad-source', unit === 'line' ? 'position must be an integer of at least 1' : 'position must be an integer of at least 0');
    ok = false;
  }
  for (const key of Object.keys(source)) {
    if (key !== 'label' && key !== 'unit' && key !== 'position') report(`source.${key}`, 'bad-source', 'unexpected field');
  }
  if (!ok) return;
  // Positions increase with order within one label: one record gives one Event.
  const key = JSON.stringify([unit, label]);
  const last = lastPosition.get(key);
  if (last !== undefined && (position as number) <= last) {
    report('source.position', 'source-not-increasing', 'positions must increase with order within one label');
  }
  lastPosition.set(key, position as number);
}

// Links (design 4.4): targets exist and have the right kind, and a resolved request has exactly one outcome pointing back.
function checkLinks(events: readonly unknown[], kindByOrder: ReadonlyMap<number, string>, add: Add): void {
  const outcomesPerRequest = new Map<number, number>();
  const linkTo = (order: number | null, field: string, target: unknown, wanted: string): void => {
    if (target === null || target === undefined) return;
    if (!isNonNegativeSafeInteger(target)) return; // the shape check already reported the type
    const kind = kindByOrder.get(target);
    if (kind === undefined) add(order, field, 'bad-link', 'no event has this order');
    else if (kind !== wanted) add(order, field, 'bad-link', `the target is a ${kind} event, expected ${wanted}`);
  };

  for (const ev of events) {
    if (!isPlainObject(ev) || !isPlainObject(ev['data'])) continue;
    const order = isNonNegativeSafeInteger(ev['order']) ? ev['order'] : null;
    const data = ev['data'];
    if (ev['kind'] === 'permission_request') {
      linkTo(order, 'data.gatesOrder', data['gatesOrder'], 'tool_call');
    } else if (ev['kind'] === 'permission_outcome') {
      linkTo(order, 'data.requestOrder', data['requestOrder'], 'permission_request');
      // An answer never comes before its question (the link pass pairs an outcome only with an earlier request).
      const asked = data['requestOrder'];
      if (order !== null && isNonNegativeSafeInteger(asked) && kindByOrder.get(asked) === 'permission_request' && asked > order) {
        add(order, 'data.requestOrder', 'bad-link', 'the request this outcome answers must come before it');
      }
      linkTo(order, 'data.gatesOrder', data['gatesOrder'], 'tool_call');
      const target = data['requestOrder'];
      if (isNonNegativeSafeInteger(target) && kindByOrder.get(target) === 'permission_request') {
        outcomesPerRequest.set(target, (outcomesPerRequest.get(target) ?? 0) + 1);
      }
    }
  }

  for (const ev of events) {
    if (!isPlainObject(ev) || ev['kind'] !== 'permission_request' || !isPlainObject(ev['data'])) continue;
    const order = isNonNegativeSafeInteger(ev['order']) ? ev['order'] : null;
    const resolved = ev['data']['resolved'];
    if (typeof resolved !== 'boolean' || order === null) continue;
    const count = outcomesPerRequest.get(order) ?? 0;
    if (count > 1) add(order, 'data.resolved', 'multiple-outcomes', 'more than one outcome points at this request');
    else if (resolved && count === 0) add(order, 'data.resolved', 'resolved-without-outcome', 'the request is marked resolved but no outcome points back to it');
    else if (!resolved && count > 0) add(order, 'data.resolved', 'unresolved-with-outcome', 'an outcome points at this request but it is marked unresolved');
  }
}
