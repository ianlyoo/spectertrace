// The shape both front ends produce, and the session front end (design 5.2).
//
// A front end turns one parsed line of one format into a NormalizedRecord in the IDE vocabulary. One mapper
// (map.ts) then turns it into an Event. Supporting a new record type is a row in the mapper's table, not new
// control flow in an adapter.

import type { ToolNameSource } from '../contract/event.js';
import type { JsonObject } from '../contract/json.js';
import type { RejectReason } from './lines.js';

export interface NormalizedRecord {
  // The record type in the IDE vocabulary: 'user', 'assistant', 'tool_call', 'pending_interaction', and so on.
  recordType: string;
  // The record's payload in the IDE shape. Permission metadata sits under `_meta.kiro`, as in the IDE files.
  fields: JsonObject;
  // The timestamp as written, or null when the record has none. The mapper converts it.
  timestamp: string | null;
  // True for a streamed fragment (ACP text chunks).
  partial: boolean;
  // Where a tool name in `fields.toolName` came from. Null means the IDE `toolName` field.
  toolNameSource: ToolNameSource | null;
}

export interface FrontEndReject {
  reject: Extract<RejectReason, 'bad-envelope'>;
}

export type FrontEnd = (line: JsonObject) => NormalizedRecord | FrontEndReject;

function isRecord(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function own(object: JsonObject, key: string): unknown {
  return Object.hasOwn(object, key) ? object[key] : undefined;
}

// Kiro's session file: each line is `{ id, timestamp, payload }` and the record type is `payload.type`.
// A line without that envelope is rejected as `bad-envelope`. Only the envelope the IDE writes is known, so any
// other shape is rejected and never guessed at.
export const sessionFrontEnd: FrontEnd = (line) => {
  const payload = own(line, 'payload');
  if (!isRecord(payload)) return { reject: 'bad-envelope' };
  const type = own(payload, 'type');
  if (typeof type !== 'string') return { reject: 'bad-envelope' };
  const timestamp = own(line, 'timestamp');
  return {
    recordType: type,
    fields: payload,
    timestamp: typeof timestamp === 'string' ? timestamp : null,
    partial: false,
    toolNameSource: null,
  };
};
