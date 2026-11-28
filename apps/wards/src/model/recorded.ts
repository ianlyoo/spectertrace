// What the log recorded about a request (6.1 to 6.6, design 4.3). This is a statement about the log, not a verdict:
// nothing here takes a verdict as input, and nothing here says that a rule allowed anything.
import type { Decider, DivergenceRow, Event, TrailEntry, ToolResultEvent } from '../core';

type Row = Pick<DivergenceRow, 'eventOrder'>;

export type RecordedView =
  // No permission request in the log. `ran` is the linked tool result's `success`; null when there is no usable result.
  | { readonly kind: 'no-request'; readonly ran: boolean | null; readonly label: string }
  | { readonly kind: 'accepted' | 'rejected' | 'answered'; readonly decider: Decider; readonly label: string }
  | { readonly kind: 'asked-no-answer'; readonly label: 'recorded: asked, no answer in the log' };

export const ASKED_NO_ANSWER = 'recorded: asked, no answer in the log' as const;

function callIdAt(events: readonly Event[], row: Row): string | null {
  const call = events.find((e) => e.order === row.eventOrder);
  return call !== undefined && call.kind === 'tool_call' ? call.data.toolCallId : null;
}

// The tool result of a row: the last `tool_result` Event with the row's tool call id. A call with no id has none.
function resultOf(events: readonly Event[], id: string | null): ToolResultEvent | null {
  if (id === null) return null;
  let found: ToolResultEvent | null = null;
  for (const e of events) if (e.kind === 'tool_result' && e.data.toolCallId === id) found = e;
  return found;
}

// The trail entries that gate the row's call: by tool call id, or for a call with no id by the Event's order.
function entriesOf(trailAll: readonly TrailEntry[], id: string | null, row: Row): TrailEntry[] {
  return trailAll.filter((t) => t.gates !== null && (id === null ? t.gates.order === row.eventOrder : t.gates.data.toolCallId === id));
}

const by = (decider: Decider): string => (decider === 'unknown' ? 'decider not shown in the log' : `by ${decider}`);

function wording(entry: TrailEntry): RecordedView {
  const decider = entry.decider;
  if (entry.decision === 'accept' && decider !== null) {
    return { kind: 'accepted', decider, label: decider === 'unknown' ? 'recorded: accepted, decider not shown in the log' : `recorded: accepted ${by(decider)}` };
  }
  if (entry.decision === 'reject' && decider !== null) {
    return { kind: 'rejected', decider, label: decider === 'unknown' ? 'recorded: rejected, decider not shown in the log' : `recorded: rejected ${by(decider)}` };
  }
  if (entry.decision === 'answered' && decider !== null) {
    return { kind: 'answered', decider, label: decider === 'unknown' ? 'recorded: answered, decider not shown in the log' : `recorded: answered ${by(decider)}` };
  }
  // Pending, or an outcome that says nothing about the answer.
  return { kind: 'asked-no-answer', label: ASKED_NO_ANSWER };
}

export function recordedOf(trailAll: readonly TrailEntry[], events: readonly Event[], row: Row): RecordedView {
  const id = callIdAt(events, row);
  const entries = entriesOf(trailAll, id, row);
  const last = entries[entries.length - 1];
  if (last !== undefined) return wording(last);
  const success = resultOf(events, id)?.data.success ?? null;
  if (success === true) return { kind: 'no-request', ran: true, label: 'recorded: no permission request in the log; the call ran' };
  if (success === false) return { kind: 'no-request', ran: false, label: 'recorded: no permission request in the log; the call failed' };
  return { kind: 'no-request', ran: null, label: 'recorded: no permission request in the log' };
}

// True when the log holds a permission request or a tool result for some row (6.1).
export function hasRecorded(events: readonly Event[], rows: readonly Row[]): boolean {
  const callOrders = new Map<number, string | null>();
  for (const row of rows) callOrders.set(row.eventOrder, callIdAt(events, row));
  const ids = new Set([...callOrders.values()].filter((id): id is string => id !== null));
  const orders = new Set(callOrders.keys());
  return events.some((e) => {
    if (e.kind === 'tool_result') return e.data.toolCallId !== null && ids.has(e.data.toolCallId);
    if (e.kind === 'permission_request') {
      if (e.data.gatesOrder !== null && orders.has(e.data.gatesOrder)) return true;
      return e.data.toolCallId !== null && ids.has(e.data.toolCallId);
    }
    return false;
  });
}
