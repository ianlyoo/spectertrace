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

// Indexes of the log, built once so that a view of thousands of rows does not scan the log for each row.
export function indexRecorded(trailAll: readonly TrailEntry[], events: readonly Event[]): (row: Row) => RecordedView {
  const idByOrder = new Map<number, string | null>();
  const lastResult = new Map<string, ToolResultEvent>();
  for (const e of events) {
    if (e.kind === 'tool_call') idByOrder.set(e.order, e.data.toolCallId);
    else if (e.kind === 'tool_result' && e.data.toolCallId !== null) lastResult.set(e.data.toolCallId, e);
  }
  // The trail entries that gate a call: by tool call id, or for a call with no id by the Event's order. The last wins.
  const entryById = new Map<string, TrailEntry>();
  const entryByOrder = new Map<number, TrailEntry>();
  for (const t of trailAll) {
    if (t.gates === null) continue;
    entryByOrder.set(t.gates.order, t);
    if (t.gates.data.toolCallId !== null) entryById.set(t.gates.data.toolCallId, t);
  }
  return (row) => {
    const id = idByOrder.get(row.eventOrder) ?? null;
    const entry = id === null ? entryByOrder.get(row.eventOrder) : entryById.get(id);
    if (entry !== undefined) return wording(entry);
    const success = id === null ? null : (lastResult.get(id)?.data.success ?? null);
    if (success === true) return { kind: 'no-request', ran: true, label: 'recorded: no permission request in the log; the call ran' };
    if (success === false) return { kind: 'no-request', ran: false, label: 'recorded: no permission request in the log; the call failed' };
    return { kind: 'no-request', ran: null, label: 'recorded: no permission request in the log' };
  };
}

export function recordedOf(trailAll: readonly TrailEntry[], events: readonly Event[], row: Row): RecordedView {
  return indexRecorded(trailAll, events)(row);
}

// True when the log holds a permission request or a tool result for some row (6.1).
export function hasRecorded(events: readonly Event[], rows: readonly Row[]): boolean {
  const idByOrder = new Map<number, string | null>();
  for (const e of events) if (e.kind === 'tool_call') idByOrder.set(e.order, e.data.toolCallId);
  const callOrders = new Map<number, string | null>();
  for (const row of rows) callOrders.set(row.eventOrder, idByOrder.get(row.eventOrder) ?? null);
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
