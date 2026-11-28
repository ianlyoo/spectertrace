// One tool call, one Event (design 5.4a; requirements 2.17, 2.18). `kiro-cli` announces a call with a `tool_call`
// record and fills it in with later `tool_call_update` records of the same `toolCallId`. The mapper gives each of
// those records an Event; this pass folds the later ones into the first, so the call is one Event that lists the
// records that contributed. A pure function over Events: it never changes its input.
//
// The folded Event keeps `phase`, `source`, `raw` and `time` of the first record. Its `tool` is the first one any
// record has, its `args` the last that is not empty (else the first record's), its `status` the last one any record
// has and its `toolKind` the first. A `tool_call` with a null `toolCallId` is never folded, and a `tool_result` is
// never a candidate: it stays its own Event. Orders are renumbered 0..n-1.

import type { Event, ToolCallEvent, ToolCallUpdate } from '../contract/event.js';
import type { JsonObject } from '../contract/json.js';

const nonEmpty = (args: JsonObject | null): args is JsonObject => args !== null && Object.keys(args).length > 0;

export function foldToolCalls(events: readonly Event[]): Event[] {
  const hosts = new Map<string, ToolCallEvent>();
  const out: Event[] = [];
  let folded = false;
  for (const e of events) {
    if (e.kind !== 'tool_call' || e.data.toolCallId === null) {
      out.push(e);
      continue;
    }
    const host = hosts.get(e.data.toolCallId);
    if (host === undefined) {
      // The host is a copy, so folding never changes an Event of the input.
      const copy: ToolCallEvent = { ...e, data: { ...e.data, updates: [...e.data.updates] } };
      hosts.set(e.data.toolCallId, copy);
      out.push(copy);
      continue;
    }
    folded = true;
    const d = host.data;
    const update: ToolCallUpdate = { source: e.source, raw: e.raw, phase: e.data.phase, status: e.data.status };
    d.updates.push(update, ...e.data.updates);
    d.tool ??= e.data.tool;
    if (nonEmpty(e.data.args)) d.args = e.data.args;
    d.status = e.data.status ?? d.status;
    d.toolKind ??= e.data.toolKind;
  }
  if (!folded) return events.slice();
  return out.map((e, order) => (e.order === order ? e : { ...e, order }));
}
