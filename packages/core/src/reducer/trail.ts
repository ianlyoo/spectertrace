// The decision trail (design 6.2, requirement 4.5): the permission requests and their outcomes up to the cursor, each
// with the tool call it gates and who decided. Pure functions of the Events and the cursor's order.

import type { Decider, Event, PermissionOutcomeData, PermissionOutcomeEvent, PermissionRequestEvent, ToolCallEvent } from '../contract/event.js';

// One decision. It is built from a permission request and the outcome that answers it, or from an outcome that
// answers no request (then `request` is null).
export interface TrailEntry {
  readonly request: PermissionRequestEvent | null;
  // The outcome, once the cursor has reached it. null while the request is still pending at the cursor, and for
  // a request that no outcome ever answered (its `data.resolved` is false).
  readonly outcome: PermissionOutcomeEvent | null;
  // The tool call the request gates, wherever it is in the log (a request may come before its tool call: the link
  // is a fact of the log, not something the cursor reveals). null when the request gates none.
  readonly gates: ToolCallEvent | null;
  // What was decided, or `pending` while there is no outcome at the cursor.
  readonly decision: PermissionOutcomeData['decision'] | 'pending';
  // Who decided (user, policy or unknown), or null while pending.
  readonly decider: Decider | null;
}

// The order of the Event an entry starts at: its request, or its outcome when it has no request.
function startOrder(entry: TrailEntry): number {
  return (entry.request ?? (entry.outcome as PermissionOutcomeEvent)).order;
}

function resolved(request: PermissionRequestEvent | null, outcome: PermissionOutcomeEvent | null, gates: ToolCallEvent | null): TrailEntry {
  return {
    request,
    outcome,
    gates,
    decision: outcome === null ? 'pending' : outcome.data.decision,
    decider: outcome === null ? null : outcome.data.decider,
  };
}

// Every decision of the whole log, in order of the Event each starts at: one entry for each permission request, and
// one for each outcome that answers no request. Each outcome is in exactly one entry. The Events must satisfy the
// log contract (an outcome comes after the request it answers, and links point at Events of the right kind).
export function buildTrail(events: readonly Event[]): TrailEntry[] {
  const byOrder = new Map<number, Event>();
  const answerOf = new Map<number, PermissionOutcomeEvent>();
  for (const e of events) {
    byOrder.set(e.order, e);
    if (e.kind === 'permission_outcome' && e.data.requestOrder !== null) answerOf.set(e.data.requestOrder, e);
  }
  const toolCall = (order: number | null): ToolCallEvent | null => {
    const found = order === null ? undefined : byOrder.get(order);
    return found?.kind === 'tool_call' ? found : null;
  };

  const entries: TrailEntry[] = [];
  for (const e of events) {
    if (e.kind === 'permission_request') {
      entries.push(resolved(e, answerOf.get(e.order) ?? null, toolCall(e.data.gatesOrder)));
    } else if (e.kind === 'permission_outcome' && e.data.requestOrder === null) {
      entries.push(resolved(null, e, toolCall(e.data.gatesOrder)));
    }
  }
  return entries;
}

// The decisions up to a cursor whose Event has the order `cursorOrder`: the entries that start at or before it, in
// order, with the outcome shown only when it too is at or before the cursor. An entry whose outcome is still ahead
// is `pending`. Returns the same entry objects as `trailAll` where nothing is hidden.
export function trailAt(trailAll: readonly TrailEntry[], cursorOrder: number): TrailEntry[] {
  // The entries are in increasing start order, so those that have started are a prefix.
  let low = 0;
  let high = trailAll.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (startOrder(trailAll[mid] as TrailEntry) <= cursorOrder) low = mid + 1;
    else high = mid;
  }
  return trailAll.slice(0, low).map((entry) => (entry.outcome !== null && entry.outcome.order > cursorOrder ? resolved(entry.request, null, entry.gates) : entry));
}
