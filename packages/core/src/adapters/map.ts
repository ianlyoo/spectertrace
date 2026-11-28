// The one mapper from a NormalizedRecord to an Event body (design 5.2, 5.3).
//
// Rules that apply to every record type:
//  - Nothing is invented. A field that is missing or has the wrong type becomes `null` where the contract allows it.
//  - A known record type whose required field is unusable becomes an `unrecognized` Event plus a warning. The record
//    is never dropped (2.7), and it is not turned into an Event that says something the record does not.
//  - Record types are looked up in a Map, never as object properties, so a type named `constructor` or `__proto__`
//    is an ordinary unknown type.

import type {
  Decider,
  Event,
  EventBase,
  HookRunData,
  MessageData,
  PermissionOption,
  PermissionOutcomeData,
  PermissionRequestData,
  PermissionTrigger,
  PromptData,
  ToolCallData,
  ToolRef,
  ToolResultData,
  TurnBoundaryData,
  UsageData,
} from '../contract/event.js';
import type { JsonObject, JsonValue } from '../contract/json.js';
import { parseIsoTimestamp } from '../contract/time.js';
import type { Time } from '../contract/time.js';
import type { WarningCode } from './lines.js';
import type { NormalizedRecord } from './normalize.js';

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

// An Event without the fields the adapter assigns (order, time, source, origin, raw).
export type EventBody = DistributiveOmit<Event, keyof EventBase>;

export interface MapWarning {
  code: WarningCode;
  message: string;
}

export type MapperTable = ReadonlyMap<string, Mapper>;

export interface MapResult {
  body: EventBody;
  time: Time;
  warnings: MapWarning[];
}

// --- Reading fields safely. Own properties only, so inherited names like `constructor` are never read. ---

function get(object: JsonObject | null, key: string): JsonValue | undefined {
  return object !== null && Object.hasOwn(object, key) ? object[key] : undefined;
}

function str(value: JsonValue | undefined): string | null {
  return typeof value === 'string' ? value : null;
}

function bool(value: JsonValue | undefined): boolean | null {
  return typeof value === 'boolean' ? value : null;
}

function int(value: JsonValue | undefined): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : null;
}

function obj(value: JsonValue | undefined): JsonObject | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : null;
}

// `_meta.kiro` of a payload. In ACP the same block sits one level down, and the front end lifts it, so this works
// for both formats.
function kiroMeta(fields: JsonObject): JsonObject | null {
  return obj(get(obj(get(fields, '_meta')), 'kiro'));
}

function withoutType(fields: JsonObject): JsonObject {
  return Object.fromEntries(Object.entries(fields).filter(([key]) => key !== 'type')) as JsonObject;
}

// --- Mappers ---

interface Malformed {
  malformed: string;
}

export type Mapper = (rec: NormalizedRecord, warn: (code: WarningCode, message: string) => void) => EventBody | Malformed;

function toolRef(name: string | null, nameSource: ToolRef['nameSource']): ToolRef | null {
  return name === null ? null : { name, nameSource };
}

function mapPrompt(rec: NormalizedRecord): EventBody | Malformed {
  const text = str(get(rec.fields, 'content'));
  if (text === null) return { malformed: 'content is missing or is not a string' };
  const data: PromptData = { text };
  return { kind: 'prompt', actor: 'user', data };
}

function mapMessage(rec: NormalizedRecord, warn: (code: WarningCode, message: string) => void): EventBody | Malformed {
  const text = str(get(rec.fields, 'content'));
  if (text === null) return { malformed: 'content is missing or is not a string' };
  const operation = str(get(rec.fields, 'operationType'));
  let channel: MessageData['channel'] = 'say';
  if (operation === 'Reasoning') channel = 'reasoning';
  else if (operation !== 'Say') {
    warn('unknown-operation-type', `operationType is ${operation === null ? 'missing' : 'not recognized'}; read as a say message`);
  }
  const data: MessageData = { text, channel, partial: rec.partial, turnId: str(get(rec.fields, 'turnId')) };
  return { kind: 'message', actor: 'agent', data };
}

function mapToolCall(rec: NormalizedRecord): EventBody {
  const f = rec.fields;
  const data: ToolCallData = {
    toolCallId: str(get(f, 'toolCallId')),
    tool: toolRef(str(get(f, 'toolName')), rec.toolNameSource ?? 'ide-tool-name'),
    args: obj(get(f, 'args')),
    phase: rec.phase,
    status: str(get(f, 'status')),
    toolKind: str(get(f, 'kind')),
    updates: [],
  };
  return { kind: 'tool_call', actor: 'agent', data };
}

function mapToolResult(rec: NormalizedRecord): EventBody {
  const f = rec.fields;
  // The session file gives a result an `actionType` (for example `run_command`) and no tool name.
  const named = toolRef(str(get(f, 'toolName')), rec.toolNameSource ?? 'ide-tool-name');
  const data: ToolResultData = {
    toolCallId: str(get(f, 'toolCallId')),
    tool: named ?? toolRef(str(get(f, 'actionType')), 'ide-action-type'),
    args: obj(get(f, 'args')),
    success: bool(get(f, 'success')),
    status: str(get(f, 'status')),
  };
  return { kind: 'tool_result', actor: 'agent', data };
}

// askKind says what Kiro asked for and is more reliable than interactionType: a turn approval has the
// interactionType `tool_approval` in the session file but is not a tool approval.
function classifyInteraction(askKind: string | null, interactionType: string | null): PermissionRequestData['interaction'] {
  if (askKind === 'tool_call_approval') return 'tool_approval';
  if (askKind === 'turn_approval') return 'turn_approval';
  if (askKind === 'question') return 'user_input';
  if (askKind === null) {
    if (interactionType === 'tool_approval') return 'tool_approval';
    if (interactionType === 'user_input') return 'user_input';
  }
  return 'other';
}

function mapOptions(value: JsonValue | undefined, warn: (code: WarningCode, message: string) => void): PermissionOption[] {
  if (!Array.isArray(value)) return [];
  const options: PermissionOption[] = [];
  value.forEach((item, index) => {
    const o = obj(item);
    // Tool approvals give `optionId`, `name`, `kind`. Questions give `title` (which is also what the answer repeats).
    const optionId = str(get(o, 'optionId')) ?? str(get(o, 'title'));
    if (o === null || optionId === null) {
      warn('malformed-option', `option ${index} has neither an optionId nor a title and was left out`);
      return;
    }
    options.push({ optionId, name: str(get(o, 'name')) ?? str(get(o, 'title')), kind: str(get(o, 'kind')) });
  });
  return options;
}

function mapTrigger(meta: JsonObject | null): PermissionTrigger | null {
  const consent = obj(get(meta, 'consent'));
  if (consent === null) return null;
  return {
    capability: str(get(consent, 'capability')),
    resource: str(get(consent, 'resource')),
    askType: str(get(consent, 'askType')),
    scope: str(get(consent, 'scope')),
    source: str(get(consent, 'source')),
    matchedRule: obj(get(consent, 'matchedRule')),
    workspaceRoot: str(get(consent, 'workspaceRoot')),
  };
}

function mapRequest(rec: NormalizedRecord, warn: (code: WarningCode, message: string) => void): EventBody {
  const f = rec.fields;
  const meta = kiroMeta(f);
  const command = str(get(meta, 'command'));
  const data: PermissionRequestData = {
    interaction: classifyInteraction(str(get(meta, 'askKind')), str(get(f, 'interactionType'))),
    askId: str(get(meta, 'askId')),
    toolCallId: str(get(f, 'toolCallId')),
    modelToolUseId: str(get(f, 'modelToolUseId')),
    consentRound: int(get(f, 'consentRound')) ?? int(get(meta, 'consentRound')),
    question: str(get(f, 'question')),
    tool: toolRef(str(get(meta, 'toolId')), 'ide-tool-id'),
    // The record gives the command as a string beside the tool id; it is carried under its own name.
    args: command === null ? null : { command },
    options: mapOptions(get(f, 'options'), warn),
    gatesOrder: null, // set by linking
    resolved: false, // set by linking
    trigger: mapTrigger(meta),
  };
  return { kind: 'permission_request', actor: 'policy', data };
}

// Fallback from the option id when the paired request is not known. Linking refines it with the option's kind.
function decisionFromOption(outcome: string | null, selectedOption: string | null): PermissionOutcomeData['decision'] {
  if (outcome === 'answered') return 'answered';
  if (selectedOption === 'accept' || selectedOption === 'always-accept') return 'accept';
  if (selectedOption === 'reject' || selectedOption === 'always-reject') return 'reject';
  return 'unknown';
}

function mapOutcome(rec: NormalizedRecord): EventBody {
  const f = rec.fields;
  const meta = kiroMeta(f);
  const outcome = str(get(f, 'outcome'));
  const selectedOption = str(get(f, 'selectedOption'));
  // 2.14: an option was selected or a question was answered, in a prompt that Kiro showed to the user. Only the
  // session file says so. An ACP stream has no field that shows who answered (3.11), so its decider is unknown.
  const fromUser = rec.origin === 'session-jsonl' && (outcome === 'answered' || (outcome === 'selected' && selectedOption !== null));
  const decider: Decider = fromUser ? 'user' : 'unknown';
  // 3.16: an ACP request cancelled with no option selected. No rule decided and nobody answered.
  const cancelled = rec.origin === 'acp-stream' && outcome === 'cancelled' && selectedOption === null;
  const data: PermissionOutcomeData = {
    decision: cancelled ? 'cancelled' : decisionFromOption(outcome, selectedOption),
    selectedOption,
    optionKind: null, // set by linking, from the paired request's options
    appliesTo: str(get(obj(get(meta, 'consentOutcome')), 'scope')),
    decider,
    deciderBasis: fromUser ? 'ide-option-selected' : cancelled ? 'acp-cancelled-no-responder' : rec.origin === 'acp-stream' ? 'acp-no-decider-field' : 'no-selection-recorded',
    requestOrder: null, // set by linking
    gatesOrder: null, // set by linking
    askId: str(get(meta, 'askId')),
    toolCallId: str(get(f, 'toolCallId')),
    modelToolUseId: str(get(f, 'modelToolUseId')),
    consentRound: int(get(f, 'consentRound')) ?? int(get(meta, 'consentRound')),
  };
  return { kind: 'permission_outcome', actor: decider === 'user' ? 'user' : 'policy', data };
}

function usageMapper(category: (rec: NormalizedRecord) => UsageData['category']): Mapper {
  return (rec) => ({ kind: 'usage', actor: 'agent', data: { category: category(rec), values: withoutType(rec.fields) } });
}

const SESSION_METADATA_CATEGORY: ReadonlyMap<string, UsageData['category']> = new Map([
  ['creditSplit', 'credits'],
  ['contextUsage', 'context'],
]);

function boundaryMapper(boundary: TurnBoundaryData['boundary']): Mapper {
  return (rec) => {
    const f = rec.fields;
    const data: TurnBoundaryData = {
      boundary,
      stopReason: str(get(f, 'stopReason')),
      status: null,
      error: null,
      executionId: str(get(f, 'executionId')),
      turnId: str(get(f, 'turnId')),
    };
    return { kind: 'turn_boundary', actor: 'agent', data };
  };
}

// A hook that the IDE delivered into the running agent's own context (2.15). `hookId` is an absolute path to the hook
// file in the record; only the part after the last `/.kiro/hooks/` is kept. A value without that marker gives null,
// because Core cannot tell that it holds no absolute path.
const HOOKS_DIR = '/.kiro/hooks/';

function hookIdWithoutPath(hookId: string | null): string | null {
  if (hookId === null) return null;
  const at = hookId.lastIndexOf(HOOKS_DIR);
  return at === -1 ? null : hookId.slice(at + HOOKS_DIR.length);
}

function mapContextualHook(rec: NormalizedRecord): EventBody {
  const f = rec.fields;
  const data: HookRunData = {
    hookName: str(get(f, 'name')),
    status: str(get(f, 'status')),
    actionType: str(get(f, 'hookActionType')),
    hookId: hookIdWithoutPath(str(get(f, 'hookId'))),
    operationId: str(get(f, 'operationId')),
  };
  return { kind: 'hook_run', actor: 'hook', data };
}

// Record types of the session file (the IDE vocabulary). The ACP front end writes its records in this vocabulary too.
export const SESSION_MAPPERS: MapperTable = new Map<string, Mapper>([
  ['user', mapPrompt],
  ['assistant', mapMessage],
  ['tool_call', mapToolCall],
  ['tool_result', mapToolResult],
  ['pending_interaction', mapRequest],
  ['interaction_resolved', mapOutcome],
  ['usage_summary', usageMapper(() => 'turn')],
  ['session_metadata', usageMapper((rec) => SESSION_METADATA_CATEGORY.get(str(get(rec.fields, 'key')) ?? '') ?? 'session')],
  ['turn_start', boundaryMapper('turn_start')],
  ['turn_end', boundaryMapper('turn_end')],
  ['session_start', boundaryMapper('session_start')],
  ['ContextualHookInvoked', mapContextualHook],
]);

// ACP run records. Their types exist only in the ACP stream, so a session file with a record of the same name
// stays an unknown type.
function errorText(fields: JsonObject): string | null {
  // No runError has been seen yet (design 5.4). These keys are an assumption; anything else gives null, and the
  // whole record is still in `raw`.
  const error = get(fields, 'error');
  return str(error) ?? str(get(obj(error), 'message')) ?? str(get(fields, 'message'));
}

function runBoundaryMapper(boundary: TurnBoundaryData['boundary']): Mapper {
  return (rec) => {
    const f = rec.fields;
    const data: TurnBoundaryData = {
      boundary,
      stopReason: boundary === 'run_end' ? str(get(f, 'stopReason')) : null,
      status: boundary === 'run_start' ? null : str(get(f, 'status')),
      error: boundary === 'run_error' ? errorText(f) : null,
      executionId: null,
      turnId: null,
    };
    return { kind: 'turn_boundary', actor: 'agent', data };
  };
}

function mapHook(rec: NormalizedRecord): EventBody {
  const hook = obj(get(rec.fields, 'hook'));
  const data: HookRunData = {
    hookName: str(get(hook, 'name')),
    status: str(get(hook, 'status')),
    actionType: str(get(hook, 'actionType')),
    hookId: str(get(hook, 'hookId')),
    operationId: str(get(hook, 'operationId')),
  };
  return { kind: 'hook_run', actor: 'hook', data };
}

export const ACP_MAPPERS: MapperTable = new Map<string, Mapper>([
  ...SESSION_MAPPERS,
  ['hook_update', mapHook],
  ['turn_completion', usageMapper(() => 'turn')],
  ['session_usage', usageMapper(() => 'session')],
  ['context_usage', usageMapper(() => 'context')],
  ['run_start', runBoundaryMapper('run_start')],
  ['run_end', runBoundaryMapper('run_end')],
  ['run_error', runBoundaryMapper('run_error')],
]);

export function unrecognizedBody(recordType: string): EventBody {
  return { kind: 'unrecognized', actor: 'unknown', data: { recordType } };
}

export function mapRecord(rec: NormalizedRecord, table: MapperTable = SESSION_MAPPERS): MapResult {
  const warnings: MapWarning[] = [];
  const warn = (code: WarningCode, message: string): void => {
    warnings.push({ code, message });
  };

  let time: Time = { known: false };
  if (rec.timestamp !== null) {
    time = parseIsoTimestamp(rec.timestamp);
    if (!time.known) warn('bad-timestamp', 'the timestamp is not a UTC ISO-8601 time; the event has no time');
  }

  const mapper = table.get(rec.recordType);
  if (mapper === undefined) return { body: unrecognizedBody(rec.recordType), time, warnings };

  const mapped = mapper(rec, warn);
  if ('malformed' in mapped) {
    const name = rec.sourceType ?? rec.recordType;
    warn('malformed-record', `${name}: ${mapped.malformed}; kept as an unrecognized record`);
    return { body: unrecognizedBody(name), time, warnings };
  }
  return { body: mapped, time, warnings };
}
