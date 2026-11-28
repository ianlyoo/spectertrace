// Linked events for the drawer (6.7). Built once per session from `toolCallId`, `gatesOrder` and `requestOrder`.
// Every list is sorted by event order, never by Map iteration order.
import type { Event } from '../core';

export type Relation = 'gated-call' | 'request' | 'outcome' | 'result' | 'call';

export interface LinkGroup {
  readonly relation: Relation;
  readonly orders: readonly number[];
}

export interface Links {
  // Groups for one event, in the fixed relation order, empty groups left out.
  of(order: number): readonly LinkGroup[];
}

const RELATION_ORDER: readonly Relation[] = ['gated-call', 'request', 'outcome', 'call', 'result'];

function push(map: Map<number, number[]>, key: number, value: number): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function pushText(map: Map<string, number[]>, key: string, value: number): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

export function buildLinks(events: readonly Event[]): Links {
  const byOrder = new Map<number, Event>();
  const requestsGating = new Map<number, number[]>(); // call order -> request orders
  const outcomesGating = new Map<number, number[]>(); // call order -> outcome orders
  const outcomesOfRequest = new Map<number, number[]>(); // request order -> outcome orders
  const callsById = new Map<string, number[]>();
  const resultsById = new Map<string, number[]>();

  for (const e of events) {
    byOrder.set(e.order, e);
    switch (e.kind) {
      case 'permission_request':
        if (e.data.gatesOrder !== null) push(requestsGating, e.data.gatesOrder, e.order);
        break;
      case 'permission_outcome':
        if (e.data.gatesOrder !== null) push(outcomesGating, e.data.gatesOrder, e.order);
        if (e.data.requestOrder !== null) push(outcomesOfRequest, e.data.requestOrder, e.order);
        break;
      case 'tool_call':
        if (e.data.toolCallId !== null) pushText(callsById, e.data.toolCallId, e.order);
        break;
      case 'tool_result':
        if (e.data.toolCallId !== null) pushText(resultsById, e.data.toolCallId, e.order);
        break;
      default:
        break;
    }
  }

  const exists = (order: number | null): order is number => order !== null && byOrder.has(order);

  function compute(order: number): LinkGroup[] {
    const e = byOrder.get(order);
    if (!e) return [];
    const acc: Record<Relation, Set<number>> = {
      'gated-call': new Set(),
      request: new Set(),
      outcome: new Set(),
      call: new Set(),
      result: new Set(),
    };
    // The tool calls an event stands at: itself for a call, calls with the same id for a result.
    const callsOf = (id: string | null, self: number | null): number[] => {
      const list = id === null ? [] : (callsById.get(id) ?? []);
      return self !== null && !list.includes(self) ? [self, ...list] : list;
    };
    const addGateLinks = (calls: readonly number[]): void => {
      for (const c of calls) {
        for (const r of requestsGating.get(c) ?? []) acc.request.add(r);
        for (const o of outcomesGating.get(c) ?? []) acc.outcome.add(o);
      }
    };

    switch (e.kind) {
      case 'permission_request': {
        if (exists(e.data.gatesOrder)) {
          acc['gated-call'].add(e.data.gatesOrder);
          const call = byOrder.get(e.data.gatesOrder);
          if (call && call.kind === 'tool_call' && call.data.toolCallId !== null) {
            for (const r of resultsById.get(call.data.toolCallId) ?? []) acc.result.add(r);
          }
        }
        for (const o of outcomesOfRequest.get(e.order) ?? []) acc.outcome.add(o);
        break;
      }
      case 'permission_outcome': {
        if (exists(e.data.requestOrder)) acc.request.add(e.data.requestOrder);
        if (exists(e.data.gatesOrder)) acc['gated-call'].add(e.data.gatesOrder);
        break;
      }
      case 'tool_call': {
        addGateLinks([e.order]);
        if (e.data.toolCallId !== null) for (const r of resultsById.get(e.data.toolCallId) ?? []) acc.result.add(r);
        break;
      }
      case 'tool_result': {
        const calls = callsOf(e.data.toolCallId, null);
        for (const c of calls) acc.call.add(c);
        addGateLinks(calls);
        break;
      }
      default:
        break;
    }
    acc.request.delete(order);
    acc.outcome.delete(order);
    acc.result.delete(order);
    acc.call.delete(order);
    return RELATION_ORDER.flatMap((relation) => {
      const orders = [...acc[relation]].sort((a, b) => a - b);
      return orders.length > 0 ? [{ relation, orders }] : [];
    });
  }

  const cache = new Map<number, readonly LinkGroup[]>();
  return {
    of(order: number): readonly LinkGroup[] {
      let groups = cache.get(order);
      if (!groups) {
        groups = compute(order);
        cache.set(order, groups);
      }
      return groups;
    },
  };
}

export const RELATION_LABEL: Record<Relation, string> = {
  'gated-call': 'Tool call it gates',
  request: 'Permission request',
  outcome: 'Permission outcome',
  call: 'Tool call',
  result: 'Tool result',
};

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The input an ACP record carries: `data.update.rawInput`, or nothing. */
function inputOf(raw: unknown): unknown {
  if (!isObject(raw)) return undefined;
  const data = raw['data'];
  const update = isObject(data) ? data['update'] : undefined;
  return isObject(update) ? update['rawInput'] : undefined;
}

const hasInput = (raw: unknown): boolean => {
  const input = inputOf(raw);
  return isObject(input) && Object.keys(input).length > 0;
};

/**
 * Index in `[call, ...updates]` of the record that the call's Arguments came from (6.20): the last record with
 * non-empty input, as Core's fold picks `args`; 0 when none has any.
 */
export function argumentsRecord(call: { readonly raw: unknown; readonly data: { readonly updates: readonly { readonly raw: unknown }[] } }): number {
  const raws = [call.raw, ...call.data.updates.map((u) => u.raw)];
  for (let i = raws.length - 1; i >= 0; i--) if (hasInput(raws[i])) return i;
  return 0;
}
