// The shape both front ends produce, and the two front ends (design 5.2).
//
// A front end turns one parsed line of one format into a NormalizedRecord in the IDE vocabulary. One mapper
// (map.ts) then turns it into an Event. Supporting a new record type is a row in the mapper's table, not new
// control flow in an adapter.

import type { Origin, ToolNameSource } from '../contract/event.js';
import type { JsonObject, JsonValue } from '../contract/json.js';
import type { RejectReason } from './lines.js';

export interface NormalizedRecord {
  // The record type in the IDE vocabulary: 'user', 'assistant', 'tool_call', 'pending_interaction', and so on, or
  // an ACP-only type that the ACP mapper table adds.
  recordType: string;
  // The record's payload in the IDE shape. Permission metadata sits under `_meta.kiro`, as in the IDE files.
  fields: JsonObject;
  // The timestamp as written, or null when the record has none. The mapper converts it.
  timestamp: string | null;
  // True for a streamed fragment (ACP text chunks).
  partial: boolean;
  // Where a tool name in `fields.toolName` came from. Null means the IDE `toolName` field.
  toolNameSource: ToolNameSource | null;
  // Which format the record was read from. Some facts depend on it: only the session file shows who answered.
  origin: Origin;
  // ACP sends several records for one tool call: the first is the start, later ones are progress.
  phase: 'start' | 'progress';
  // The record's own type name in its format, when that differs from `recordType` (for example
  // `agent_message_chunk`). It names the record if it has to be kept as unrecognized.
  sourceType?: string;
}

export interface FrontEndReject {
  reject: Extract<RejectReason, 'bad-envelope'>;
}

export type FrontEnd = (line: JsonObject) => NormalizedRecord | FrontEndReject;

function asObject(value: JsonValue | undefined): JsonObject | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : null;
}

function own(object: JsonObject | null, key: string): JsonValue | undefined {
  return object !== null && Object.hasOwn(object, key) ? object[key] : undefined;
}

function text(value: JsonValue | undefined): string | null {
  return typeof value === 'string' ? value : null;
}

// Kiro's session file: each line is `{ id, timestamp, payload }` and the record type is `payload.type`.
// A line without that envelope is rejected as `bad-envelope`. Only the envelope the IDE writes is known, so any
// other shape is rejected and never guessed at.
export const sessionFrontEnd: FrontEnd = (line) => {
  const payload = asObject(own(line, 'payload'));
  const type = own(payload, 'type');
  if (payload === null || typeof type !== 'string') return { reject: 'bad-envelope' };
  return {
    recordType: type,
    fields: payload,
    timestamp: text(own(line, 'timestamp')),
    partial: false,
    toolNameSource: null,
    origin: 'session-jsonl',
    phase: 'start',
  };
};

// --- ACP `sessionUpdate` records (design 5.4) ---

// An ACP update the adapter keeps as an `unrecognized` Event. It does not go through the mapper table, so an update
// type that happens to be named like a session record type is never read as one.
export interface FrontEndUnrecognized {
  unrecognized: string;
}

// `session_info_update` kinds that carry what the session file has as separate records. Each is also a row in the
// ACP mapper table. Any other kind is unrecognized.
const INFO_KINDS: ReadonlySet<string> = new Set([
  'pending_interaction',
  'interaction_resolved',
  'hook_update',
  'turn_start',
  'turn_end',
  'turn_completion',
  'session_usage',
  'context_usage',
]);

// Only the keys that are present, so a missing field stays missing and the mapper reads it as null.
function present(entries: Record<string, JsonValue | undefined>): JsonObject {
  const out: JsonObject = {};
  for (const [key, value] of Object.entries(entries)) {
    if (value !== undefined) out[key] = value;
  }
  return out;
}

function acpRecord(recordType: string, sourceType: string, fields: JsonObject, extra: Partial<NormalizedRecord> = {}): NormalizedRecord {
  return { recordType, sourceType, fields, timestamp: null, partial: false, toolNameSource: null, origin: 'acp-stream', phase: 'start', ...extra };
}

function kiroOf(update: JsonObject): JsonObject | null {
  return asObject(own(asObject(own(update, '_meta')), 'kiro'));
}

function chunkRecord(update: JsonObject, sourceType: string, operationType: 'Say' | 'Reasoning'): NormalizedRecord {
  const kiro = kiroOf(update);
  const content = text(own(asObject(own(update, 'content')), 'text'));
  return acpRecord(
    'assistant',
    sourceType,
    present({
      content: content ?? undefined,
      operationType,
      executionId: own(kiro, 'executionId'),
      turnId: own(kiro, 'turnId'),
    }),
    { partial: true },
  );
}

function toolFields(update: JsonObject): JsonObject {
  return present({
    toolCallId: own(update, 'toolCallId'),
    // The ACP stream has no tool name field. The title is what names the tool, and the source says so.
    toolName: text(own(update, 'title')) ?? undefined,
    args: asObject(own(update, 'rawInput')) ?? undefined,
    status: own(update, 'status'),
    kind: own(update, 'kind'),
  });
}

function toolCallRecord(update: JsonObject, sourceType: string, phase: 'start' | 'progress'): NormalizedRecord {
  return acpRecord('tool_call', sourceType, toolFields(update), { toolNameSource: 'acp-title', phase });
}

function toolUpdateRecord(update: JsonObject): NormalizedRecord {
  const status = own(update, 'status');
  if (status === 'completed' || status === 'failed') {
    return acpRecord('tool_result', 'tool_call_update', { ...toolFields(update), success: status === 'completed' }, { toolNameSource: 'acp-title' });
  }
  return toolCallRecord(update, 'tool_call_update', 'progress');
}

function infoRecord(update: JsonObject): NormalizedRecord | FrontEndUnrecognized {
  const kiro = kiroOf(update);
  const kind = text(own(kiro, 'kind'));
  if (kiro === null || kind === null) return { unrecognized: 'session_info_update' };
  if (!INFO_KINDS.has(kind)) return { unrecognized: `session_info_update/${kind}` };
  // The block under `_meta.kiro` has the fields of the session file's record, so the shared mapper reads it as is.
  // Only turn boundaries carry a timestamp.
  const boundary = kind === 'turn_start' || kind === 'turn_end';
  return acpRecord(kind, `session_info_update/${kind}`, kiro, { timestamp: boundary ? text(own(kiro, 'timestamp')) : null });
}

// Maps the `data` of an ACP `sessionUpdate` record to a record for the shared mapper, or to an unrecognized one.
export function acpUpdateFrontEnd(data: JsonObject): NormalizedRecord | FrontEndUnrecognized {
  const update = asObject(own(data, 'update'));
  const type = own(update, 'sessionUpdate');
  if (update === null || typeof type !== 'string') return { unrecognized: 'sessionUpdate' };
  switch (type) {
    case 'agent_message_chunk':
      return chunkRecord(update, type, 'Say');
    case 'agent_thought_chunk':
      return chunkRecord(update, type, 'Reasoning');
    case 'tool_call':
      return toolCallRecord(update, type, 'start');
    case 'tool_call_update':
      return toolUpdateRecord(update);
    case 'session_info_update':
      return infoRecord(update);
    default:
      return { unrecognized: type };
  }
}
