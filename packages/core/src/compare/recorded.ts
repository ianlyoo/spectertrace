// What the log recorded about each request (design 16.1; requirement 14.4). A statement about the log, not a Verdict:
// nothing here takes a Verdict as input, and no Verdict reads this (8.8).

import type { Decider, Event, ToolResultEvent } from '../contract/event.js';
import { buildTrail } from '../reducer/trail.js';
import type { TrailEntry } from '../reducer/trail.js';

export const ASKED_NO_ANSWER = 'recorded: asked, no answer in the log';

const by = (decider: Decider): string => (decider === 'unknown' ? 'decider not shown in the log' : `by ${decider}`);

function wording(entry: TrailEntry): string {
  const decider = entry.decider;
  if (decider !== null && (entry.decision === 'accept' || entry.decision === 'reject' || entry.decision === 'answered')) {
    const word = entry.decision === 'accept' ? 'accepted' : entry.decision === 'reject' ? 'rejected' : 'answered';
    return decider === 'unknown' ? `recorded: ${word}, decider not shown in the log` : `recorded: ${word} ${by(decider)}`;
  }
  // Pending, cancelled, or an outcome that says nothing about the answer.
  return ASKED_NO_ANSWER;
}

// Built once for a log, so that a log of thousands of calls does not scan the Events for each row. The argument is the
// `eventOrder` of a row: the first tool_call Event of the call.
export function indexRecorded(events: readonly Event[]): (eventOrder: number) => string {
  const idByOrder = new Map<number, string | null>();
  const lastResult = new Map<string, ToolResultEvent>();
  for (const e of events) {
    if (e.kind === 'tool_call') idByOrder.set(e.order, e.data.toolCallId);
    else if (e.kind === 'tool_result' && e.data.toolCallId !== null) lastResult.set(e.data.toolCallId, e);
  }
  // The entries that gate a call: by tool call id, or for a call with no id by the order of its Event. The last wins.
  const entryById = new Map<string, TrailEntry>();
  const entryByOrder = new Map<number, TrailEntry>();
  for (const t of buildTrail(events)) {
    if (t.gates === null) continue;
    entryByOrder.set(t.gates.order, t);
    if (t.gates.data.toolCallId !== null) entryById.set(t.gates.data.toolCallId, t);
  }
  return (eventOrder) => {
    const id = idByOrder.get(eventOrder) ?? null;
    const entry = id === null ? entryByOrder.get(eventOrder) : entryById.get(id);
    if (entry !== undefined) return wording(entry);
    const success = id === null ? null : (lastResult.get(id)?.data.success ?? null);
    if (success === true) return 'recorded: no permission request in the log; the call ran';
    if (success === false) return 'recorded: no permission request in the log; the call failed';
    return 'recorded: no permission request in the log';
  };
}
