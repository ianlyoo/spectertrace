// The log contract: one normalized event model for every record the apps show (Requirement 1).
// Events are plain JSON-serializable data (1.10). Optional values are `null`, never missing or `undefined`.

import type { JsonObject } from './json.js';
import type { SourcePointer } from './source.js';
import type { Time } from './time.js';

// 1.2: who acted. `unknown` is allowed for `unrecognized` events only (see UnrecognizedEvent).
export const ACTORS = ['user', 'agent', 'hook', 'policy'] as const;
export type Actor = (typeof ACTORS)[number];

// 1.3: what kind of event it is.
export const EVENT_KINDS = [
  'prompt',
  'message',
  'tool_call',
  'tool_result',
  'permission_request',
  'permission_outcome',
  'hook_run',
  'usage',
  'turn_boundary',
  'unrecognized',
] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export const ORIGINS = ['session-jsonl', 'acp-stream', 'approval-log'] as const;
export type Origin = (typeof ORIGINS)[number];

// Who answered a permission request (1.8, 1.11). `unknown` means the record does not show it.
export const DECIDERS = ['user', 'policy', 'unknown'] as const;
export type Decider = (typeof DECIDERS)[number];

// Why an outcome's decider has its value (1.8, 1.11, 10.8). One code for each way that an adapter reaches it:
//  - `ide-option-selected`: the session file shows that an option was selected or a question answered, so the user decided.
//  - `no-selection-recorded`: the session file shows no selection (an automatic answer, a cancel), so nobody is named.
//  - `acp-no-decider-field`: the ACP stream has no field that shows who answered (3.11).
//  - `acp-cancelled-no-responder`: the ACP stream shows the request was cancelled with no option selected, as a headless run does
//    when nobody can answer (3.16, CT-HEADLESS-001 to 007). No rule decided and nobody answered.
//  - `approval-reviewer-recorded`: the approval log names the reviewer who approved or rejected (13.3).
//  - `approval-no-answer`: the approval log records that the review got no answer (13.3).
export const DECIDER_BASES = [
  'ide-option-selected',
  'no-selection-recorded',
  'acp-no-decider-field',
  'acp-cancelled-no-responder',
  'approval-reviewer-recorded',
  'approval-no-answer',
] as const;
export type DeciderBasis = (typeof DECIDER_BASES)[number];

// Where a tool name came from (1.6, 3.15). The same tool has a different name in each source.
export const TOOL_NAME_SOURCES = ['ide-tool-name', 'ide-action-type', 'ide-tool-id', 'acp-title', 'approval-action'] as const;
export type ToolNameSource = (typeof TOOL_NAME_SOURCES)[number];

export interface ToolRef {
  name: string;
  nameSource: ToolNameSource;
}

export interface EventBase {
  // 1.4: unique within the log, strictly increasing with the position of the source record.
  order: number;
  // 1.5: `{ known: false }` when the record has no usable timestamp.
  time: Time;
  // 1.7: the exact source record.
  source: SourcePointer;
  origin: Origin;
  // The parsed source record, unchanged. Drives the "source record" view.
  raw: JsonObject;
}

export interface PromptData {
  text: string;
}

export interface MessageData {
  text: string;
  channel: 'say' | 'reasoning';
  // True for a streamed fragment (ACP chunks).
  partial: boolean;
  // The turn the record belongs to, as recorded (the session file's assistant records and the ACP chunks both
  // carry one), or null. Chunk merging joins fragments only within one turn (4.10).
  turnId: string | null;
}

// A later record that was folded into a tool call (2.17, 2.18): where it is, the record, and two of its fields.
export interface ToolCallUpdate {
  source: SourcePointer;
  raw: JsonObject;
  phase: 'start' | 'progress';
  status: string | null;
}

// 1.6: tool name and arguments as recorded. `null` when the record does not give them.
export interface ToolCallData {
  toolCallId: string | null;
  tool: ToolRef | null;
  args: JsonObject | null;
  // ACP sends several records per call.
  phase: 'start' | 'progress';
  status: string | null;
  // ACP `kind`, kept verbatim.
  toolKind: string | null;
  // The later records of the same call, folded into this Event in stream order (2.17). `[]` for a one-record call.
  updates: ToolCallUpdate[];
}

export interface ToolResultData {
  toolCallId: string | null;
  tool: ToolRef | null;
  args: JsonObject | null;
  success: boolean | null;
  status: string | null;
}

export interface PermissionOption {
  optionId: string;
  name: string | null;
  kind: string | null;
}

// Why Kiro asked, as recorded. Never used to choose an effect (8.8).
export interface PermissionTrigger {
  capability: string | null;
  resource: string | null;
  askType: string | null;
  scope: string | null;
  source: string | null;
  matchedRule: JsonObject | null;
  // The root of the run, as the consent block names it. A fact about the run, not about a decision, so the evaluator
  // may use it (5.18). null when the block does not name one.
  workspaceRoot: string | null;
}

export interface PermissionRequestData {
  interaction: 'tool_approval' | 'user_input' | 'turn_approval' | 'other';
  askId: string | null;
  toolCallId: string | null;
  modelToolUseId: string | null;
  consentRound: number | null;
  question: string | null;
  tool: ToolRef | null;
  args: JsonObject | null;
  options: PermissionOption[];
  // Order of the tool_call Event this request gates. `null` for interactions that gate no tool call (2.13).
  gatesOrder: number | null;
  // 2.5: false while no outcome has been paired with this request.
  resolved: boolean;
  trigger: PermissionTrigger | null;
}

// `cancelled`: the request was cancelled with no option selected (3.16).
export const PERMISSION_DECISIONS = ['accept', 'reject', 'answered', 'cancelled', 'unknown'] as const;
export type PermissionDecision = (typeof PERMISSION_DECISIONS)[number];

export interface PermissionOutcomeData {
  decision: PermissionDecision;
  selectedOption: string | null;
  // Taken from the paired request's options.
  optionKind: string | null;
  // Where the answer applies: 'invocation', 'session', and so on, as recorded.
  appliesTo: string | null;
  // 1.8, 1.11
  decider: Decider;
  // Says why the decider has this value (10.8).
  deciderBasis: DeciderBasis;
  // Order of the permission_request Event this outcome answers, or null when none matched (2.6).
  requestOrder: number | null;
  // Order of the tool_call Event it gates, or null.
  gatesOrder: number | null;
  // The keys the record gives for finding its request, as recorded. Linking pairs on them (design 5.5).
  askId: string | null;
  toolCallId: string | null;
  modelToolUseId: string | null;
  consentRound: number | null;
}

export interface HookRunData {
  hookName: string | null;
  status: string | null;
  actionType: string | null;
  hookId: string | null;
  operationId: string | null;
}

export interface UsageData {
  category: 'turn' | 'credits' | 'context' | 'session';
  values: JsonObject;
}

export interface TurnBoundaryData {
  boundary: 'session_start' | 'turn_start' | 'turn_end' | 'run_start' | 'run_end' | 'run_error';
  stopReason: string | null;
  status: string | null;
  error: string | null;
  executionId: string | null;
  turnId: string | null;
}

export interface UnrecognizedData {
  // The source record type, for example 'sub_agent_start' or 'session_info_update/focus_update'.
  recordType: string;
}

export interface PromptEvent extends EventBase {
  kind: 'prompt';
  actor: Actor;
  data: PromptData;
}
export interface MessageEvent extends EventBase {
  kind: 'message';
  actor: Actor;
  data: MessageData;
}
export interface ToolCallEvent extends EventBase {
  kind: 'tool_call';
  actor: Actor;
  data: ToolCallData;
}
export interface ToolResultEvent extends EventBase {
  kind: 'tool_result';
  actor: Actor;
  data: ToolResultData;
}
export interface PermissionRequestEvent extends EventBase {
  kind: 'permission_request';
  actor: Actor;
  data: PermissionRequestData;
}
export interface PermissionOutcomeEvent extends EventBase {
  kind: 'permission_outcome';
  actor: Actor;
  data: PermissionOutcomeData;
}
export interface HookRunEvent extends EventBase {
  kind: 'hook_run';
  actor: Actor;
  data: HookRunData;
}
export interface UsageEvent extends EventBase {
  kind: 'usage';
  actor: Actor;
  data: UsageData;
}
export interface TurnBoundaryEvent extends EventBase {
  kind: 'turn_boundary';
  actor: Actor;
  data: TurnBoundaryData;
}
// 1.2: the only kind that may have the actor `unknown`.
export interface UnrecognizedEvent extends EventBase {
  kind: 'unrecognized';
  actor: Actor | 'unknown';
  data: UnrecognizedData;
}

export type Event =
  | PromptEvent
  | MessageEvent
  | ToolCallEvent
  | ToolResultEvent
  | PermissionRequestEvent
  | PermissionOutcomeEvent
  | HookRunEvent
  | UsageEvent
  | TurnBoundaryEvent
  | UnrecognizedEvent;
