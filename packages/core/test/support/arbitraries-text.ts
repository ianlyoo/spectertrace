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
    ),
  },
);

// Mostly the plausible value, sometimes any JSON.
const field = (plausible: fc.Arbitrary<JsonValue>): fc.Arbitrary<JsonValue> =>
  fc.oneof({ weight: 6, arbitrary: plausible }, { weight: 1, arbitrary: arbJson });

const optionLike = fc.oneof(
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
    consentRound: fc.integer({ min: 0, max: 4 }),
    askId: plausibleString,
    askKind: plausibleString,
    consentOutcome: fc.oneof(fc.record({ scope: plausibleString, applied: fc.boolean() }, { requiredKeys: [] }), arbJson),
    requester: arbJsonObject,
  },
  { requiredKeys: [] },
);

const metaLike = fc.oneof({ weight: 5, arbitrary: fc.record({ kiro: field(kiroMetaLike) }, { requiredKeys: [] }) }, { weight: 1, arbitrary: arbJson });

const FIELD_GENERATORS: Record<string, fc.Arbitrary<JsonValue>> = {
  content: field(plausibleString),
  operationType: field(plausibleString),
  toolCallId: field(plausibleString),
  toolName: field(plausibleString),
  args: field(arbJsonObject),
  status: field(plausibleString),
  kind: field(plausibleString),
  actionType: field(plausibleString),
  success: field(fc.boolean()),
  interactionType: field(plausibleString),
  question: field(plausibleString),
  options: field(fc.array(optionLike, { maxLength: 4 })),
  consentRound: field(fc.integer({ min: 0, max: 4 })),
  modelToolUseId: field(plausibleString),
  outcome: field(plausibleString),
  selectedOption: field(plausibleString),
  key: field(plausibleString),
  value: field(arbJson),
  stopReason: field(plausibleString),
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

// One session record as a JSON object: the envelope `{ id, timestamp, payload }`. Sometimes the envelope is wrong.
export const arbSessionEnvelope: fc.Arbitrary<JsonObject> = fc
  .tuple(arbSessionTypeName.chain(payloadFor), arbTimestamp, fc.boolean(), fc.oneof({ weight: 12, arbitrary: fc.constant(true) }, { weight: 1, arbitrary: fc.constant(false) }))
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
  { weight: 10, arbitrary: arbSessionEnvelope.map((e) => JSON.stringify(e)) },
  { weight: 3, arbitrary: arbSessionEnvelope.chain((e) => corrupt(JSON.stringify(e))) },
  { weight: 1, arbitrary: fc.constantFrom('', ' ', '\t') },
  { weight: 1, arbitrary: fc.constantFrom('[]', '"x"', '5', 'null', '{"a":-0}', '{"a":1e999}') },
  { weight: 1, arbitrary: arbOneLine.map((s) => '@' + s) },
);

// Session text: lines joined with \n or \r\n, with or without a final newline, sometimes with a byte order mark.
export const arbSessionText: fc.Arbitrary<string> = fc
  .tuple(fc.array(arbSessionLine, { maxLength: 14 }), fc.constantFrom('\n', '\r\n'), fc.boolean(), fc.boolean())
  .map(([lines, eol, finalEol, bom]) => (bom ? '\uFEFF' : '') + lines.join(eol) + (finalEol && lines.length > 0 ? eol : ''));
