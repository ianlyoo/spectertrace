// Generators for adapter input text. Private to tests.
// Later tasks add record-level generators for each adapter here (arbSessionText, arbAcpText).

import fc from 'fast-check';
import type { JsonObject, JsonValue } from '../../src/index.js';
import { arbJson, arbJsonObject } from './arbitraries.js';

// Text built from fragments that are easy to get wrong in a line reader: brackets, quotes, escapes, line endings,
// a byte order mark, NUL, lone surrogates. Most of it is not valid JSON, which is the point.
const TOKENS = [
  '{', '}', '[', ']', '"', '\\', ':', ',', ' ', '\t', '\n', '\n', '\r\n', '\r', '\uFEFF', '\u0000',
  '\ud800', '\udc00', 'a', 'b', '1', '-', 'null', 'true', '"a"', '{"a":1}', '[INFO] ', '[ERROR]', '\u2028',
] as const;

export const arbTokenSoup: fc.Arbitrary<string> = fc
  .array(fc.constantFrom(...TOKENS), { maxLength: 60 })
  .map((tokens) => tokens.join(''));

// Any text: arbitrary code units (including lone surrogates), arbitrary full Unicode, or token soup.
export const arbRawText: fc.Arbitrary<string> = fc.oneof(
  { weight: 3, arbitrary: arbTokenSoup },
  { weight: 2, arbitrary: fc.string({ unit: 'binary', maxLength: 80 }) },
  { weight: 1, arbitrary: fc.string({ unit: 'grapheme', maxLength: 40 }) },
  { weight: 1, arbitrary: fc.constant('') },
);

// A string with no line break characters, so it stays on one line.
export const arbOneLine: fc.Arbitrary<string> = fc
  .string({ maxLength: 30 })
  .map((s) => s.replace(/[\r\n]/g, ''));

// --- Session JSONL records ---
// Records have the shape the IDE writes, but any field may be missing or hold any JSON value, and the record
// type may be unknown. Most values are plausible so that the mapper's real paths are exercised.

const plausibleString = fc.oneof(
  { weight: 2, arbitrary: fc.string({ maxLength: 10 }) },
  {
    weight: 3,
    arbitrary: fc.constantFrom(
      '', 'accept', 'always-accept', 'reject', 'always-reject', 'selected', 'answered', 'tool_approval', 'user_input',
      'tool_call_approval', 'turn_approval', 'question', 'Reasoning', 'Say', 'invocation', 'run_command', 'read_file',
      'execute_bash', 'read_files', 'creditSplit', 'contextUsage', 'end_turn', 'pending', 'completed', 'success',
      // Keys that requests, outcomes and tool calls share, so that linking has something to link.
      'ask-1', 'ask-2', 'tool-1', 'tool-2', 'run_command_tool-1', 'run_command_tool-2',
    ),
  },
);

// Mostly the plausible value, sometimes any JSON.
const field = (plausible: fc.Arbitrary<JsonValue>): fc.Arbitrary<JsonValue> =>
  fc.oneof({ weight: 6, arbitrary: plausible }, { weight: 1, arbitrary: arbJson });

// Values that requests, outcomes and tool calls share, so that linking finds pairs often (design 5.5).
const pick = (...values: string[]): fc.Arbitrary<JsonValue> => fc.constantFrom(...values);
const callIds = fc.oneof({ weight: 5, arbitrary: pick('tool-1', 'tool-2', 'run_command_tool-1', 'run_command_tool-2', 'turn_approval_1') }, { weight: 1, arbitrary: plausibleString });
const askIds = fc.oneof({ weight: 5, arbitrary: pick('ask-1', 'ask-2', 'ask-3') }, { weight: 1, arbitrary: plausibleString });
const optionIds = pick('accept', 'always-accept', 'reject', 'always-reject', 'Build a Feature', 'custom');
const optionKinds = pick('allow_once', 'allow_always', 'reject_once', 'reject_always', 'other_kind');

const optionLike = fc.oneof(
  { weight: 4, arbitrary: fc.record({ optionId: optionIds, name: plausibleString, kind: optionKinds }, { requiredKeys: [] }) },
  fc.record({ optionId: plausibleString, name: plausibleString, kind: plausibleString }, { requiredKeys: [] }),
  fc.record({ title: plausibleString, description: plausibleString, recommended: fc.boolean() }, { requiredKeys: [] }),
  arbJsonObject,
);

const consentLike = fc.record(
  {
    capability: plausibleString,
    resource: plausibleString,
    askType: plausibleString,
    scope: plausibleString,
    source: plausibleString,
    matchedRule: fc.oneof(arbJsonObject, plausibleString),
    scopes: fc.array(plausibleString, { maxLength: 3 }),
  },
  { requiredKeys: [] },
);

const kiroMetaLike = fc.record(
  {
    toolId: plausibleString,
    command: plausibleString,
    consent: fc.oneof(consentLike, arbJson),
    consentRound: fc.integer({ min: 1, max: 2 }),
    askId: askIds,
    askKind: fc.oneof({ weight: 5, arbitrary: pick('tool_call_approval', 'turn_approval', 'question') }, { weight: 1, arbitrary: plausibleString }),
    consentOutcome: fc.oneof(fc.record({ scope: plausibleString, applied: fc.boolean() }, { requiredKeys: [] }), arbJson),
    requester: arbJsonObject,
  },
  { requiredKeys: [] },
);

const metaLike = fc.oneof({ weight: 5, arbitrary: fc.record({ kiro: field(kiroMetaLike) }, { requiredKeys: [] }) }, { weight: 1, arbitrary: arbJson });

const FIELD_GENERATORS: Record<string, fc.Arbitrary<JsonValue>> = {
  content: field(plausibleString),
  operationType: field(fc.oneof({ weight: 5, arbitrary: pick('Reasoning', 'Say') }, { weight: 1, arbitrary: plausibleString })),
  toolCallId: field(callIds),
  toolName: field(plausibleString),
  args: field(arbJsonObject),
  status: field(plausibleString),
  kind: field(plausibleString),
  actionType: field(plausibleString),
  success: field(fc.boolean()),
  interactionType: field(fc.oneof({ weight: 5, arbitrary: pick('tool_approval', 'user_input') }, { weight: 1, arbitrary: plausibleString })),
  question: field(plausibleString),
  options: field(fc.array(optionLike, { maxLength: 4 })),
  consentRound: field(fc.integer({ min: 1, max: 2 })),
  modelToolUseId: field(fc.oneof({ weight: 5, arbitrary: pick('tool-1', 'tool-2') }, { weight: 1, arbitrary: plausibleString })),
  outcome: field(fc.oneof({ weight: 5, arbitrary: pick('selected', 'answered') }, { weight: 1, arbitrary: plausibleString })),
  selectedOption: field(fc.oneof({ weight: 5, arbitrary: optionIds }, { weight: 1, arbitrary: plausibleString })),
  key: field(fc.oneof({ weight: 5, arbitrary: pick('creditSplit', 'contextUsage') }, { weight: 1, arbitrary: plausibleString })),
  value: field(arbJson),
  stopReason: field(fc.oneof({ weight: 5, arbitrary: pick('end_turn', 'max_tokens') }, { weight: 1, arbitrary: plausibleString })),
  executionId: field(plausibleString),
  turnId: field(plausibleString),
  elapsedTime: field(fc.integer({ min: 0, max: 100000 })),
  requestIds: field(fc.array(plausibleString, { maxLength: 3 })),
  _meta: metaLike,
};

// Fields each session record type has in the IDE files. Unknown types get a mix.
const SESSION_TYPE_FIELDS: Record<string, readonly string[]> = {
  user: ['content', '_meta'],
  assistant: ['content', 'operationType', 'executionId', 'turnId', '_meta'],
  tool_call: ['toolCallId', 'toolName', 'args', 'status', 'kind', 'executionId', 'turnId', '_meta'],
  tool_result: ['toolCallId', 'content', 'success', 'status', 'kind', 'actionType', 'args', 'toolName', '_meta'],
  pending_interaction: ['interactionType', 'toolCallId', 'question', 'options', 'executionId', 'consentRound', 'modelToolUseId', '_meta'],
  interaction_resolved: ['toolCallId', 'outcome', 'selectedOption', 'executionId', 'consentRound', 'modelToolUseId', '_meta'],
  usage_summary: ['elapsedTime', 'status', 'executionId', 'turnId', 'requestIds'],
  session_metadata: ['key', 'value', 'executionId'],
  turn_start: ['executionId', 'turnId'],
  turn_end: ['stopReason', 'executionId', 'turnId'],
  session_start: ['content'],
  session_event: ['status', 'executionId'],
  sub_agent_start: ['toolName', 'args'],
  agent_note: ['content'],
};

const UNKNOWN_TYPES = ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf', 'USER', 'Assistant', '', 'something_new'];

const arbSessionTypeName: fc.Arbitrary<JsonValue> = fc.oneof(
  { weight: 12, arbitrary: fc.constantFrom(...Object.keys(SESSION_TYPE_FIELDS)) },
  { weight: 2, arbitrary: fc.constantFrom(...UNKNOWN_TYPES) },
  { weight: 1, arbitrary: arbJson }, // a type that is not even a string
);

function payloadFor(type: JsonValue): fc.Arbitrary<JsonObject> {
  // Own properties only: a type named `constructor` must not find Object.prototype members.
  const known = typeof type === 'string' && Object.hasOwn(SESSION_TYPE_FIELDS, type) ? SESSION_TYPE_FIELDS[type] : undefined;
  const names = known ?? Object.keys(FIELD_GENERATORS);
  const shape = Object.fromEntries(names.map((n) => [n, FIELD_GENERATORS[n] as fc.Arbitrary<JsonValue>]));
  return fc.record(shape, { requiredKeys: [] }).map((fields) => ({ type, ...fields }) as JsonObject);
}

const arbTimestamp: fc.Arbitrary<JsonValue> = fc.oneof(
  { weight: 6, arbitrary: fc.date({ min: new Date('1970-01-01T00:00:00Z'), max: new Date('2100-01-01T00:00:00Z'), noInvalidDate: true }).map((d) => d.toISOString()) },
  { weight: 1, arbitrary: fc.string({ maxLength: 12 }) },
  { weight: 1, arbitrary: fc.constantFrom('2026-02-30T00:00:00.000Z', '2026-01-01T00:00:00+01:00', '2026-01-01', '') },
  { weight: 1, arbitrary: arbJson },
);

// A session record as a JSON object: the envelope `{ id, timestamp, payload }`. Sometimes the envelope is wrong.
const envelopeOf = (payload: fc.Arbitrary<JsonObject>): fc.Arbitrary<JsonObject> =>
  fc
  .tuple(payload, arbTimestamp, fc.boolean(), fc.oneof({ weight: 12, arbitrary: fc.constant(true) }, { weight: 1, arbitrary: fc.constant(false) }))
  .chain(([payload, timestamp, hasTimestamp, goodEnvelope]) =>
    goodEnvelope
      ? fc.constant<JsonObject>({ id: 'syn', ...(hasTimestamp ? { timestamp } : {}), payload })
      : fc.oneof(
          fc.constant<JsonObject>({ id: 'syn', timestamp: '2026-01-01T00:00:00.000Z' }),
          fc.constant<JsonObject>({ id: 'syn', payload: 'text' }),
          fc.constant<JsonObject>({ payload: [] }),
          arbJsonObject,
        ),
  );

// Any record type, with fields that may be missing or wrong.
export const arbSessionEnvelope: fc.Arbitrary<JsonObject> = envelopeOf(arbSessionTypeName.chain(payloadFor));

// Records that take part in linking, with keys from the shared pools, so that requests, outcomes and tool calls
// in one text often belong together.
const arbLinkingEnvelope: fc.Arbitrary<JsonObject> = fc
  .constantFrom('pending_interaction', 'pending_interaction', 'interaction_resolved', 'interaction_resolved', 'tool_call')
  .chain((type) => envelopeOf(payloadFor(type)));

// Damages a line: cut it, drop a character, add a stray character, or break a quote.
export function corrupt(line: string): fc.Arbitrary<string> {
  return fc.tuple(fc.nat({ max: Math.max(line.length, 1) }), fc.constantFrom('cut', 'drop', 'insert', 'quote')).chain(([at, how]) => {
    const i = at % (line.length + 1);
    switch (how) {
      case 'cut':
        return fc.constant(line.slice(0, i));
      case 'drop':
        return fc.constant(line.slice(0, i) + line.slice(i + 1));
      case 'insert':
        return fc.constantFrom('{', '}', '"', '\\', ',', '\u0000', '\ud800').map((c) => line.slice(0, i) + c + line.slice(i));
      case 'quote':
        return fc.constant(line.replace('"', ''));
    }
  });
}

// A line of session text: usually a good record, sometimes a damaged one, a blank, JSON that is not an object, or junk.
export const arbSessionLine: fc.Arbitrary<string> = fc.oneof(
  { weight: 8, arbitrary: arbSessionEnvelope.map((e) => JSON.stringify(e)) },
  { weight: 8, arbitrary: arbLinkingEnvelope.map((e) => JSON.stringify(e)) },
  { weight: 3, arbitrary: arbSessionEnvelope.chain((e) => corrupt(JSON.stringify(e))) },
  { weight: 1, arbitrary: fc.constantFrom('', ' ', '\t') },
  { weight: 1, arbitrary: fc.constantFrom('[]', '"x"', '5', 'null', '{"a":-0}', '{"a":1e999}') },
  { weight: 1, arbitrary: arbOneLine.map((s) => '@' + s) },
);

// Session text: lines joined with \n or \r\n, with or without a final newline, sometimes with a byte order mark.
export const arbSessionText: fc.Arbitrary<string> = fc
  .tuple(fc.array(arbSessionLine, { maxLength: 14 }), fc.constantFrom('\n', '\r\n'), fc.boolean(), fc.boolean())
  .map(([lines, eol, finalEol, bom]) => (bom ? '\uFEFF' : '') + lines.join(eol) + (finalEol && lines.length > 0 ? eol : ''));

// --- Approval sessions: requests, outcomes and tool calls interleaved, with the expected links known ---

export type ApprovalStyle = 'exact' | 'prefixed' | 'missing-call' | 'question' | 'turn';
export type ApprovalOption = 'accept' | 'always-accept' | 'reject' | 'always-reject';

export interface ApprovalUnit {
  style: ApprovalStyle;
  // The request comes before the tool call it gates (only meaningful when there is a tool call).
  requestFirst: boolean;
  answered: boolean;
  option: ApprovalOption;
  // 0-based line indexes in the text. Every line is a valid record, so a line index is also the Event order.
  toolLine: number | null;
  requestLine: number;
  outcomeLine: number | null;
}

export interface ApprovalSession {
  text: string;
  units: ApprovalUnit[];
}

const OPTION_KIND: Record<ApprovalOption, string> = {
  accept: 'allow_once',
  'always-accept': 'allow_always',
  reject: 'reject_once',
  'always-reject': 'reject_always',
};
export const APPROVAL_EXPECTED_DECISION: Record<ApprovalOption, 'accept' | 'reject'> = {
  accept: 'accept',
  'always-accept': 'accept',
  reject: 'reject',
  'always-reject': 'reject',
};
export const APPROVAL_EXPECTED_KIND = OPTION_KIND;

const approvalOptions = (Object.keys(OPTION_KIND) as ApprovalOption[]).map((optionId) => ({ optionId, name: optionId, kind: OPTION_KIND[optionId] }));

interface UnitSpec {
  style: ApprovalStyle;
  requestFirst: boolean;
  answered: boolean;
  option: ApprovalOption;
}

const arbUnitSpec: fc.Arbitrary<UnitSpec> = fc.record({
  style: fc.constantFrom<ApprovalStyle>('exact', 'prefixed', 'missing-call', 'question', 'turn'),
  requestFirst: fc.boolean(),
  answered: fc.boolean(),
  option: fc.constantFrom<ApprovalOption>('accept', 'always-accept', 'reject', 'always-reject'),
});

// The payloads of one unit, in the order they are written: [tool call], request, [outcome] (or request first).
function unitPayloads(u: UnitSpec, n: number): { payload: JsonObject; role: 'tool' | 'request' | 'outcome' }[] {
  const tool = `tool-${n}`;
  const ask = `ask-${n}`;
  const requester = { sessionId: 'session' };
  const prefixed = u.style === 'prefixed';
  const requestCallId = prefixed ? `run_command_${tool}` : u.style === 'question' ? `question-${n}` : u.style === 'turn' ? `turn_approval_${n}` : tool;
  const askKind = u.style === 'question' ? 'question' : u.style === 'turn' ? 'turn_approval' : 'tool_call_approval';
  const modelToolUseId = prefixed ? { modelToolUseId: tool } : {};
  const request: JsonObject = {
    type: 'pending_interaction',
    interactionType: u.style === 'question' ? 'user_input' : 'tool_approval',
    toolCallId: requestCallId,
    question: `question ${n}`,
    options: u.style === 'question' ? [{ title: 'One' }, { title: 'Two' }] : approvalOptions,
    consentRound: 1,
    ...modelToolUseId,
    _meta: { kiro: { askId: ask, askKind, requester } },
  };
  const outcome: JsonObject = {
    type: 'interaction_resolved',
    toolCallId: requestCallId,
    outcome: u.style === 'question' ? 'answered' : 'selected',
    selectedOption: u.style === 'question' ? 'One' : u.option,
    consentRound: 1,
    ...modelToolUseId,
    _meta: { kiro: { askId: ask, askKind, requester } },
  };
  const call: JsonObject = { type: 'tool_call', toolCallId: tool, toolName: 'execute_bash', args: { command: 'echo' }, status: 'pending' };
  const hasCall = u.style === 'exact' || prefixed;
  const out: { payload: JsonObject; role: 'tool' | 'request' | 'outcome' }[] = [];
  if (hasCall && !u.requestFirst) out.push({ payload: call, role: 'tool' });
  out.push({ payload: request, role: 'request' });
  if (hasCall && u.requestFirst) out.push({ payload: call, role: 'tool' });
  if (u.answered) out.push({ payload: outcome, role: 'outcome' });
  return out;
}

export const arbApprovalSession: fc.Arbitrary<ApprovalSession> = fc
  .array(arbUnitSpec, { minLength: 1, maxLength: 6 })
  .chain((specs) => fc.tuple(fc.constant(specs), fc.array(fc.nat({ max: specs.length - 1 }), { maxLength: 30 })))
  .map(([specs, picks]) => {
    const queues = specs.map((s, n) => unitPayloads(s, n));
    const next = specs.map(() => 0);
    const units: ApprovalUnit[] = specs.map((s) => ({ ...s, toolLine: null, requestLine: -1, outcomeLine: null }));
    const lines: string[] = [];
    // Take one line from the unit a pick names (or the next unit that has a line left), keeping each unit's order.
    const take = (u: number): boolean => {
      const queue = queues[u] as (typeof queues)[number];
      const at = next[u] as number;
      if (at >= queue.length) return false;
      const item = queue[at] as (typeof queue)[number];
      const unit = units[u] as ApprovalUnit;
      const line = lines.length;
      if (item.role === 'tool') unit.toolLine = line;
      else if (item.role === 'request') unit.requestLine = line;
      else unit.outcomeLine = line;
      lines.push(JSON.stringify({ id: `id-${line}`, timestamp: new Date(Date.UTC(2026, 0, 3, 0, 0, line)).toISOString(), payload: item.payload }));
      next[u] = at + 1;
      return true;
    };
    for (const pick of picks) {
      for (let k = 0; k < specs.length; k++) if (take((pick + k) % specs.length)) break;
    }
    for (let u = 0; u < specs.length; u++) while (take(u));
    return { text: lines.join('\n') + '\n', units };
  });

// --- ACP stream records ---

const UPDATE_TYPES = [
  'agent_message_chunk', 'agent_thought_chunk', 'tool_call', 'tool_call_update', 'session_info_update',
  'available_commands_update', 'config_option_update', 'user_message_chunk', 'plan', 'constructor', '__proto__', '',
] as const;

const arbSchema: fc.Arbitrary<JsonValue> = fc.oneof(
  { weight: 8, arbitrary: fc.constant('acp') },
  { weight: 2, arbitrary: fc.constantFrom('legacy-v0', 'ACP', 'acp ', '') },
  { weight: 1, arbitrary: arbJson },
);

// An update of any type, with random extra fields. Mostly types the adapter does not map.
const arbGenericUpdate: fc.Arbitrary<JsonObject> = fc
  .tuple(fc.oneof({ weight: 8, arbitrary: fc.constantFrom(...UPDATE_TYPES) }, { weight: 1, arbitrary: arbJson }), arbJsonObject)
  .map(([sessionUpdate, rest]) => ({ ...rest, sessionUpdate }));

const arbTextContent: fc.Arbitrary<JsonValue> = fc.oneof(
  { weight: 5, arbitrary: fc.record({ type: pick('text'), text: plausibleString }, { requiredKeys: [] }) },
  { weight: 1, arbitrary: arbJson },
);
const arbExecutionMeta = fc.record({ kiro: fc.record({ executionId: plausibleString, turnId: plausibleString, replayId: plausibleString }, { requiredKeys: [] }) }, { requiredKeys: [] });
const arbToolStatus = fc.oneof({ weight: 5, arbitrary: pick('in_progress', 'completed', 'failed', 'pending') }, { weight: 1, arbitrary: plausibleString });
const arbRawInput = field(arbJsonObject);

const arbChunkUpdate: fc.Arbitrary<JsonObject> = fc.record(
  { sessionUpdate: pick('agent_message_chunk', 'agent_thought_chunk'), content: arbTextContent, _meta: arbExecutionMeta },
  { requiredKeys: ['sessionUpdate'] },
);
const arbToolCallUpdate: fc.Arbitrary<JsonObject> = fc.record(
  { sessionUpdate: pick('tool_call'), toolCallId: callIds, title: plausibleString, kind: plausibleString, status: arbToolStatus, rawInput: arbRawInput },
  { requiredKeys: ['sessionUpdate'] },
);
const arbToolProgressUpdate: fc.Arbitrary<JsonObject> = fc.record(
  { sessionUpdate: pick('tool_call_update'), toolCallId: callIds, status: arbToolStatus, title: plausibleString, rawInput: arbRawInput, rawOutput: arbJsonObject, content: arbJson },
  { requiredKeys: ['sessionUpdate'] },
);

// The block under `_meta.kiro` of a session_info_update: the fields of a session file record, plus a kind.
const INFO_KINDS_GEN = ['pending_interaction', 'interaction_resolved', 'hook_update', 'turn_start', 'turn_end', 'turn_completion', 'session_usage', 'context_usage', 'focus_update', 'steering_inclusion', 'something_new'];
const infoField = (name: string): fc.Arbitrary<JsonValue> => FIELD_GENERATORS[name] as fc.Arbitrary<JsonValue>;
const arbInfoKiro: fc.Arbitrary<JsonObject> = fc.record(
  {
    kind: fc.oneof({ weight: 12, arbitrary: pick(...INFO_KINDS_GEN) }, { weight: 1, arbitrary: arbJson }),
    toolCallId: infoField('toolCallId'),
    interactionType: infoField('interactionType'),
    question: infoField('question'),
    options: infoField('options'),
    consentRound: infoField('consentRound'),
    modelToolUseId: infoField('modelToolUseId'),
    outcome: infoField('outcome'),
    selectedOption: infoField('selectedOption'),
    executionId: infoField('executionId'),
    turnId: infoField('turnId'),
    stopReason: infoField('stopReason'),
    timestamp: arbTimestamp,
    hook: fc.oneof({ weight: 5, arbitrary: fc.record({ hookId: plausibleString, name: plausibleString, status: plausibleString, actionType: plausibleString, operationId: plausibleString }, { requiredKeys: [] }) }, { weight: 1, arbitrary: arbJson }),
    elapsedTime: infoField('elapsedTime'),
    _meta: metaLike,
  },
  { requiredKeys: [] },
);
const arbInfoUpdate: fc.Arbitrary<JsonObject> = fc.oneof(
  { weight: 9, arbitrary: arbInfoKiro.map((kiro): JsonObject => ({ sessionUpdate: 'session_info_update', _meta: { kiro } })) },
  { weight: 1, arbitrary: arbJson.map((meta): JsonObject => ({ sessionUpdate: 'session_info_update', _meta: meta })) },
);

const arbAcpUpdate: fc.Arbitrary<JsonObject> = fc.oneof(
  { weight: 3, arbitrary: arbChunkUpdate },
  { weight: 2, arbitrary: arbToolCallUpdate },
  { weight: 3, arbitrary: arbToolProgressUpdate },
  { weight: 7, arbitrary: arbInfoUpdate },
  { weight: 2, arbitrary: arbGenericUpdate },
);

// The payload of a session record that has an ACP counterpart inside session_info_update: a permission request or
// outcome, or a turn boundary. The ACP form of a payload is its fields with `type` replaced by `kind`.
export const arbApprovalPayload: fc.Arbitrary<JsonObject> = fc
  .constantFrom('pending_interaction', 'pending_interaction', 'interaction_resolved', 'interaction_resolved', 'turn_start', 'turn_end')
  .chain((type) => payloadFor(type));

const dataOf = (fields: fc.Arbitrary<JsonObject>): fc.Arbitrary<JsonValue> =>
  fc.oneof({ weight: 9, arbitrary: fields }, { weight: 1, arbitrary: arbJson });

// One ACP record as a JSON object: `{ type, data }`. Types and fields are mostly right and sometimes not.
export const arbAcpRecord: fc.Arbitrary<JsonObject> = fc.oneof(
  dataOf(
    fc.record({ payloadSchema: arbSchema, acpProtocolVersion: fc.integer({ min: 0, max: 3 }), engine: plausibleString }, { requiredKeys: [] }),
  ).map((data): JsonObject => ({ type: 'runStarted', data })),
  dataOf(
    fc.record({ sessionId: plausibleString, status: plausibleString, stopReason: plausibleString, finalText: plausibleString, finalTextTruncated: fc.boolean() }, { requiredKeys: [] }),
  ).map((data): JsonObject => ({ type: 'runFinished', data })),
  dataOf(
    fc.record({ sessionId: plausibleString, status: plausibleString, error: fc.oneof(plausibleString, fc.record({ message: plausibleString }), arbJson), message: plausibleString }, { requiredKeys: [] }),
  ).map((data): JsonObject => ({ type: 'runError', data })),
  dataOf(fc.record({ sessionId: plausibleString, update: fc.oneof({ weight: 9, arbitrary: arbAcpUpdate }, { weight: 1, arbitrary: arbJson }) }, { requiredKeys: [] })).map(
    (data): JsonObject => ({ type: 'sessionUpdate', data }),
  ),
  fc.tuple(fc.oneof(fc.constantFrom('constructor', '__proto__', 'toString', 'user', 'tool_call', 'newType', ''), arbJson), arbJson).map(([type, data]): JsonObject => ({ type, data })),
  arbJsonObject, // no type at all, usually
);

const arbAcpLine: fc.Arbitrary<string> = fc.oneof(
  { weight: 10, arbitrary: arbAcpRecord.map((r) => JSON.stringify(r)) },
  { weight: 3, arbitrary: arbAcpRecord.chain((r) => corrupt(JSON.stringify(r))) },
  { weight: 3, arbitrary: arbOneLine.map((s) => '[INFO] ' + s) },
  { weight: 1, arbitrary: fc.constantFrom('[WARN] x', '[ERROR] y', '[DEBUG]', '[TRACE] z') },
  { weight: 1, arbitrary: fc.constantFrom('', ' ', '\t') },
  { weight: 1, arbitrary: fc.constantFrom('[]', '"x"', '5', 'null', '{"type":"runStarted","data":{"payloadSchema":"acp","n":1e999}}') },
  { weight: 1, arbitrary: arbOneLine.map((s) => '@' + s) },
);

// ACP text: lines joined with \n or \r\n, with or without a final newline, sometimes with a byte order mark.
export const arbAcpText: fc.Arbitrary<string> = fc
  .tuple(fc.array(arbAcpLine, { maxLength: 14 }), fc.constantFrom('\n', '\r\n'), fc.boolean(), fc.boolean())
  .map(([lines, eol, finalEol, bom]) => (bom ? '\uFEFF' : '') + lines.join(eol) + (finalEol && lines.length > 0 ? eol : ''));

// --- Runs: blocks of one runStarted, some updates and an end record, with the expected result known ---

export interface RunBlock {
  schema: 'acp' | 'other' | 'missing';
  updates: number;
  end: 'finished' | 'error' | 'none';
}

export const arbRunBlock: fc.Arbitrary<RunBlock> = fc.record({
  schema: fc.constantFrom<RunBlock['schema']>('acp', 'acp', 'acp', 'other', 'missing'),
  updates: fc.integer({ min: 0, max: 3 }),
  end: fc.constantFrom<RunBlock['end']>('finished', 'error', 'none'),
});

export function runBlockLines(blocks: readonly RunBlock[]): string[] {
  const lines: string[] = [];
  blocks.forEach((b, n) => {
    const schema = b.schema === 'acp' ? { payloadSchema: 'acp' } : b.schema === 'other' ? { payloadSchema: `other-${n}` } : {};
    lines.push(JSON.stringify({ type: 'runStarted', data: { ...schema, engine: 'v3' } }));
    for (let i = 0; i < b.updates; i++) {
      lines.push(JSON.stringify({ type: 'sessionUpdate', data: { sessionId: 's', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `b${n}u${i}` } } } }));
    }
    if (b.end === 'finished') lines.push(JSON.stringify({ type: 'runFinished', data: { status: 'success', stopReason: 'end_turn' } }));
    if (b.end === 'error') lines.push(JSON.stringify({ type: 'runError', data: { status: 'error', error: `failure ${n}` } }));
  });
  return lines;
}
// --- Approval log records (design 5.10) ---
const approvalItem = fc.oneof({ weight: 5, arbitrary: fc.constantFrom('R-1', 'R-2', 'R-3') }, { weight: 1, arbitrary: plausibleString });
const approvalAt = fc.oneof(
  { weight: 6, arbitrary: fc.constantFrom('2026-01-01T09:00:00Z', '2026-01-01T09:04:00.250Z', '2026-12-31T23:59:59Z') },
  { weight: 1, arbitrary: fc.constantFrom('2026-02-30T00:00:00Z', 'soon', '') },
  { weight: 1, arbitrary: arbJson },
);
const approvalText = fc.oneof({ weight: 5, arbitrary: fc.constantFrom('reviewer-1', 'build-bot', 'read', 'write', 'deploy', '/workspace/project/a.md', 'fine') }, { weight: 1, arbitrary: arbJson });
const approvalType = fc.oneof({ weight: 12, arbitrary: fc.constantFrom('submitted', 'review_requested', 'decided') }, { weight: 1, arbitrary: fc.constantFrom('constructor', '__proto__', 'other', '') }, { weight: 1, arbitrary: arbJson });
const approvalDecision = fc.oneof({ weight: 6, arbitrary: fc.constantFrom('approve', 'reject', 'no_answer') }, { weight: 1, arbitrary: fc.constantFrom('maybe', 'toString', '') }, { weight: 1, arbitrary: arbJson });
export const arbApprovalLogRecord: fc.Arbitrary<JsonObject> = fc
  .record(
    { type: approvalType, itemId: approvalItem, at: approvalAt, requestedBy: approvalText, action: approvalText, target: approvalText, summary: approvalText, reviewer: approvalText, decision: approvalDecision, note: approvalText },
    { requiredKeys: ['type'] },
  )
  .map((r) => r as JsonObject);
const arbApprovalLogLine: fc.Arbitrary<string> = fc.oneof(
  { weight: 10, arbitrary: arbApprovalLogRecord.map((r) => JSON.stringify(r)) },
  { weight: 3, arbitrary: arbApprovalLogRecord.chain((r) => corrupt(JSON.stringify(r))) },
  { weight: 1, arbitrary: fc.constantFrom('', ' ', '\t') },
  { weight: 1, arbitrary: fc.constantFrom('[]', '"x"', '5', 'null', '{"type":"submitted","itemId":"R-1","at":"x","n":1e999}') },
  { weight: 1, arbitrary: arbOneLine.map((s) => '@' + s) },
);
// Approval log text: lines joined with \n or \r\n, with or without a final newline, sometimes with a byte order mark.
export const arbApprovalLogText: fc.Arbitrary<string> = fc
  .tuple(fc.array(arbApprovalLogLine, { maxLength: 14 }), fc.constantFrom('\n', '\r\n'), fc.boolean(), fc.boolean())
  .map(([lines, eol, finalEol, bom]) => (bom ? '\uFEFF' : '') + lines.join(eol) + (finalEol && lines.length > 0 ? eol : ''));
