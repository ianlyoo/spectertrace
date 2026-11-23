// Linking pass (design 5.5): pairs permission requests with the tool calls they gate, and outcomes with their
// requests. A pure function over Events: it never changes its input and returns new Events for requests and
// outcomes, and the same Event objects for everything else.
//
// It computes every link from the recorded keys alone, ignoring links already on the Events, so running it twice
// gives the same result as running it once, and stale links never survive.
//
// Request to tool call, tool approvals only (a question or a turn approval gates no tool call and gets no warning):
//   1. the request's toolCallId matches a tool call's toolCallId;
//   2. else the request's modelToolUseId matches (a shell approval's toolCallId carries a `run_command_` prefix
//      and the real id is in modelToolUseId).
//   Among tool calls with one id, the first `start` record wins, then the first record of any phase.
// Outcome to request, the strongest key first, among earlier requests that have no outcome yet:
//   1. the same askId; 2. the same toolCallId and consentRound; 3. the same toolCallId.
//   A request that provably belongs to another ask (a different askId, or a different consentRound) is never a
//   candidate, so a second round of approval for one tool call does not pair with the first round.
// Each request pairs with at most one outcome, and the earliest unpaired candidate is taken.

import type { Event, PermissionOutcomeEvent, PermissionRequestEvent } from '../contract/event.js';
import type { Warning } from './lines.js';

export interface LinkResult {
  events: Event[];
  warnings: Warning[];
}

type Candidates = readonly PermissionRequestEvent[];

function push<K>(index: Map<K, PermissionRequestEvent[]>, key: K, request: PermissionRequestEvent): void {
  const list = index.get(key);
  if (list === undefined) index.set(key, [request]);
  else list.push(request);
}

export function link(events: readonly Event[]): LinkResult {
  // --- Tool calls by id ---
  const startById = new Map<string, number>();
  const anyById = new Map<string, number>();
  for (const e of events) {
    if (e.kind !== 'tool_call' || e.data.toolCallId === null) continue;
    const id = e.data.toolCallId;
    if (e.data.phase === 'start' && !startById.has(id)) startById.set(id, e.order);
    if (!anyById.has(id)) anyById.set(id, e.order);
  }
  const callFor = (id: string | null): number | null => (id === null ? null : (startById.get(id) ?? anyById.get(id) ?? null));

  // --- Requests: which tool call each gates, and indexes for pairing ---
  const gateOf = new Map<number, number | null>();
  const byAskId = new Map<string, PermissionRequestEvent[]>();
  const byCallAndRound = new Map<string, PermissionRequestEvent[]>();
  const byCall = new Map<string, PermissionRequestEvent[]>();
  for (const e of events) {
    if (e.kind !== 'permission_request') continue;
    gateOf.set(e.order, e.data.interaction === 'tool_approval' ? (callFor(e.data.toolCallId) ?? callFor(e.data.modelToolUseId)) : null);
    if (e.data.askId !== null) push(byAskId, e.data.askId, e);
    if (e.data.toolCallId !== null) {
      push(byCall, e.data.toolCallId, e);
      if (e.data.consentRound !== null) push(byCallAndRound, JSON.stringify([e.data.toolCallId, e.data.consentRound]), e);
    }
  }

  // --- Outcomes: the request each answers ---
  const requestOf = new Map<number, PermissionRequestEvent>();
  const answered = new Set<number>();
  for (const e of events) {
    if (e.kind !== 'permission_outcome') continue;
    const d = e.data;
    const free = (list: Candidates | undefined, check: (r: PermissionRequestEvent) => boolean): PermissionRequestEvent | undefined =>
      list?.find((r) => r.order < e.order && !answered.has(r.order) && check(r));
    // A request that provably belongs to another ask is not a candidate.
    const sameAsk = (r: PermissionRequestEvent): boolean => d.askId === null || r.data.askId === null || r.data.askId === d.askId;
    const sameRound = (r: PermissionRequestEvent): boolean => d.consentRound === null || r.data.consentRound === null || r.data.consentRound === d.consentRound;
    const found =
      (d.askId === null ? undefined : free(byAskId.get(d.askId), () => true)) ??
      (d.toolCallId === null || d.consentRound === null
        ? undefined
        : free(byCallAndRound.get(JSON.stringify([d.toolCallId, d.consentRound])), sameAsk)) ??
      (d.toolCallId === null ? undefined : free(byCall.get(d.toolCallId), (r) => sameAsk(r) && sameRound(r)));
    if (found !== undefined) {
      requestOf.set(e.order, found);
      answered.add(found.order);
    }
  }

  // --- Build the result ---
  const warnings: Warning[] = [];
  const linked = events.map((e): Event => {
    if (e.kind === 'permission_request') {
      const gate = gateOf.get(e.order) ?? null;
      if (e.data.interaction === 'tool_approval' && gate === null) {
        warnings.push({
          source: e.source,
          code: 'request-without-tool-call',
          message: 'no tool call has the id of this approval request, so it gates no tool call',
        });
      }
      return { ...e, data: { ...e.data, gatesOrder: gate, resolved: answered.has(e.order) } } satisfies PermissionRequestEvent;
    }
    if (e.kind === 'permission_outcome') {
      const request = requestOf.get(e.order);
      if (request === undefined) {
        warnings.push({
          source: e.source,
          code: 'outcome-without-request',
          message: 'no earlier permission request matches this outcome, so it answers nothing',
        });
        return { ...e, data: { ...e.data, requestOrder: null, gatesOrder: null, optionKind: null } } satisfies PermissionOutcomeEvent;
      }
      const gate = gateOf.get(request.order) ?? null;
      if (request.data.interaction === 'tool_approval' && gate === null) {
        warnings.push({
          source: e.source,
          code: 'outcome-without-tool-call',
          message: 'this outcome answers a tool approval whose tool call was not found, so it gates no tool call',
        });
      }
      // The option the user chose, as the request listed it. Its kind says what the choice meant.
      const option = e.data.selectedOption === null ? undefined : request.data.options.find((o) => o.optionId === e.data.selectedOption);
      const optionKind = option?.kind ?? null;
      let decision = e.data.decision;
      if (decision !== 'answered' && optionKind !== null) {
        if (optionKind.startsWith('allow_')) decision = 'accept';
        else if (optionKind.startsWith('reject_')) decision = 'reject';
      }
      return { ...e, data: { ...e.data, decision, optionKind, requestOrder: request.order, gatesOrder: gate } } satisfies PermissionOutcomeEvent;
    }
    return e;
  });

  return { events: linked, warnings };
}
