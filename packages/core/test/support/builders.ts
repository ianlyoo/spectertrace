// Event builders for tests. Private to tests; not exported from the package.
//
// Each single-event builder takes (order, data overrides, options) and returns a valid, unlinked event.
// `buildLog` builds a whole log from a list of items, assigns orders and source pointers, and links permission
// requests, outcomes and tool calls through explicit keys, so a log is valid by construction. It throws on a
// reference that would make the log invalid, so a mistake in a test shows up where it is made.

import type {
  Actor,
  Event,
  EventKind,
  HookRunData,
  HookRunEvent,
  JsonObject,
  MessageData,
  MessageEvent,
  Origin,
  PermissionOutcomeData,
  PermissionOutcomeEvent,
  PermissionRequestData,
  PermissionRequestEvent,
  PromptData,
  PromptEvent,
  SourcePointer,
  Time,
  ToolCallData,
  ToolCallEvent,
  ToolResultData,
  ToolResultEvent,
  TurnBoundaryData,
  TurnBoundaryEvent,
  UnrecognizedData,
  UnrecognizedEvent,
  UsageData,
  UsageEvent,
} from '../../src/index.js';

export interface BuildOptions {
  actor?: Actor;
  time?: Time;
  origin?: Origin;
  label?: string;
  source?: SourcePointer;
  raw?: JsonObject;
}

function baseFor(order: number, o: BuildOptions) {
  const origin: Origin = o.origin ?? 'session-jsonl';
  const label = o.label ?? (origin === 'session-jsonl' ? 'synthetic.jsonl' : 'synthetic.stream');
  const source: SourcePointer =
    o.source ??
    (origin === 'session-jsonl'
      ? { label, unit: 'line', position: order + 1 }
      : { label, unit: 'stream-index', position: order });
  return { order, time: o.time ?? ({ known: false } as Time), source, origin, raw: o.raw ?? {} };
}

export const promptEv = (order: number, data: Partial<PromptData> = {}, o: BuildOptions = {}): PromptEvent => ({
  ...baseFor(order, o),
  kind: 'prompt',
  actor: o.actor ?? 'user',
  data: { text: 'Please read a file.', ...data },
});

export const messageEv = (order: number, data: Partial<MessageData> = {}, o: BuildOptions = {}): MessageEvent => ({
  ...baseFor(order, o),
  kind: 'message',
  actor: o.actor ?? 'agent',
  data: { text: 'Reading the file now.', channel: 'say', partial: false, turnId: null, ...data },
});

export const toolCallEv = (order: number, data: Partial<ToolCallData> = {}, o: BuildOptions = {}): ToolCallEvent => ({
  ...baseFor(order, o),
  kind: 'tool_call',
  actor: o.actor ?? 'agent',
  data: {
    toolCallId: `call-${order}`,
    tool: { name: 'read_file', nameSource: 'ide-tool-name' },
    args: { path: '/workspace/project/notes.txt' },
    phase: 'start',
    status: null,
    toolKind: null,
    updates: [],
    ...data,
  },
});

export const toolResultEv = (order: number, data: Partial<ToolResultData> = {}, o: BuildOptions = {}): ToolResultEvent => ({
  ...baseFor(order, o),
  kind: 'tool_result',
  actor: o.actor ?? 'agent',
  data: { toolCallId: null, tool: null, args: null, success: true, status: 'completed', ...data },
});

export const requestEv = (
  order: number,
  data: Partial<PermissionRequestData> = {},
  o: BuildOptions = {},
): PermissionRequestEvent => ({
  ...baseFor(order, o),
  kind: 'permission_request',
  actor: o.actor ?? 'policy',
  data: {
    interaction: 'tool_approval',
    askId: `ask-${order}`,
    toolCallId: null,
    modelToolUseId: null,
    consentRound: 1,
    question: null,
    tool: null,
    args: null,
    options: [
      { optionId: 'accept', name: 'Accept', kind: 'allow_once' },
      { optionId: 'reject', name: 'Reject', kind: 'reject_once' },
    ],
    gatesOrder: null,
    resolved: false,
    trigger: null,
    ...data,
  },
});

export const outcomeEv = (
  order: number,
  data: Partial<PermissionOutcomeData> = {},
  o: BuildOptions = {},
): PermissionOutcomeEvent => {
  const merged: PermissionOutcomeData = {
    decision: 'accept',
    selectedOption: 'accept',
    optionKind: 'allow_once',
    appliesTo: 'invocation',
    decider: 'user',
    deciderBasis: 'ide-option-selected',
    requestOrder: null,
    gatesOrder: null,
    askId: null,
    toolCallId: null,
    modelToolUseId: null,
    consentRound: null,
    ...data,
  };
  return {
    ...baseFor(order, o),
    kind: 'permission_outcome',
    // Design 4.2: the actor is the user when the user decided, otherwise the permission system.
    actor: o.actor ?? (merged.decider === 'user' ? 'user' : 'policy'),
    data: merged,
  };
};

export const hookRunEv = (order: number, data: Partial<HookRunData> = {}, o: BuildOptions = {}): HookRunEvent => ({
  ...baseFor(order, o),
  kind: 'hook_run',
  actor: o.actor ?? 'hook',
  data: {
    hookName: 'Example hook',
    status: 'completed',
    actionType: 'runCommand',
    hookId: 'hooks/example.json',
    operationId: `op-${order}`,
    ...data,
  },
});

export const usageEv = (order: number, data: Partial<UsageData> = {}, o: BuildOptions = {}): UsageEvent => ({
  ...baseFor(order, o),
  kind: 'usage',
  actor: o.actor ?? 'agent',
  data: { category: 'turn', values: { elapsedTime: 1000 }, ...data },
});

export const turnBoundaryEv = (order: number, data: Partial<TurnBoundaryData> = {}, o: BuildOptions = {}): TurnBoundaryEvent => ({
  ...baseFor(order, o),
  kind: 'turn_boundary',
  actor: o.actor ?? 'agent',
  data: { boundary: 'turn_start', stopReason: null, status: null, error: null, executionId: null, turnId: null, ...data },
});

export const unrecognizedEv = (order: number, data: Partial<UnrecognizedData> = {}, o: BuildOptions = {}): UnrecognizedEvent => ({
  ...baseFor(order, o),
  kind: 'unrecognized',
  actor: o.actor ?? 'unknown',
  data: { recordType: 'example_record', ...data },
});

// --- buildLog ---

interface Common {
  opts?: BuildOptions;
}
export type LogItem =
  | ({ kind: 'prompt'; data?: Partial<PromptData> } & Common)
  | ({ kind: 'message'; data?: Partial<MessageData> } & Common)
  // `key` names a tool call so a request can gate it.
  | ({ kind: 'tool_call'; key?: string; data?: Partial<ToolCallData> } & Common)
  | ({ kind: 'tool_result'; data?: Partial<ToolResultData> } & Common)
  // `key` names a request so an outcome can answer it. `gates` is the key of the tool call it gates; the tool call
  // may come before or after the request.
  | ({ kind: 'permission_request'; key?: string; gates?: string; data?: Partial<PermissionRequestData> } & Common)
  // `answers` is the key of an earlier, unanswered request.
  | ({ kind: 'permission_outcome'; answers?: string; data?: Partial<PermissionOutcomeData> } & Common)
  | ({ kind: 'hook_run'; data?: Partial<HookRunData> } & Common)
  | ({ kind: 'usage'; data?: Partial<UsageData> } & Common)
  | ({ kind: 'turn_boundary'; data?: Partial<TurnBoundaryData> } & Common)
  | ({ kind: 'unrecognized'; data?: Partial<UnrecognizedData> } & Common);

export function buildLog(items: readonly LogItem[], defaults: BuildOptions = {}): Event[] {
  const events: Event[] = items.map((item, order): Event => {
    const o: BuildOptions = { ...defaults, ...item.opts };
    switch (item.kind) {
      case 'prompt':
        return promptEv(order, item.data, o);
      case 'message':
        return messageEv(order, item.data, o);
      case 'tool_call':
        return toolCallEv(order, item.data, o);
      case 'tool_result':
        return toolResultEv(order, item.data, o);
      case 'permission_request':
        return requestEv(order, item.data, o);
      case 'permission_outcome':
        return outcomeEv(order, item.data, o);
      case 'hook_run':
        return hookRunEv(order, item.data, o);
      case 'usage':
        return usageEv(order, item.data, o);
      case 'turn_boundary':
        return turnBoundaryEv(order, item.data, o);
      case 'unrecognized':
        return unrecognizedEv(order, item.data, o);
    }
  });

  const keyed = new Map<string, number>();
  items.forEach((item, order) => {
    if ((item.kind === 'tool_call' || item.kind === 'permission_request') && item.key !== undefined) {
      if (keyed.has(item.key)) throw new Error(`buildLog: duplicate key "${item.key}"`);
      keyed.set(item.key, order);
    }
  });
  const lookup = (key: string, kind: EventKind, what: string): Event => {
    const order = keyed.get(key);
    const target = order === undefined ? undefined : events[order];
    if (target === undefined) throw new Error(`buildLog: ${what} refers to unknown key "${key}"`);
    if (target.kind !== kind) throw new Error(`buildLog: ${what} refers to "${key}", which is a ${target.kind}, not a ${kind}`);
    return target;
  };

  // Link after all orders are known, so a request may gate a tool call that comes later.
  items.forEach((item, order) => {
    const ev = events[order];
    if (item.kind === 'permission_request' && ev?.kind === 'permission_request' && item.gates !== undefined) {
      const call = lookup(item.gates, 'tool_call', 'a request');
      if (call.kind === 'tool_call') {
        ev.data.gatesOrder = call.order;
        ev.data.toolCallId = call.data.toolCallId;
      }
    }
  });
  const answered = new Set<number>();
  items.forEach((item, order) => {
    const ev = events[order];
    if (item.kind === 'permission_outcome' && ev?.kind === 'permission_outcome' && item.answers !== undefined) {
      const request = lookup(item.answers, 'permission_request', 'an outcome');
      if (request.kind !== 'permission_request') return;
      if (request.order >= order) throw new Error(`buildLog: outcome ${order} answers request ${request.order}, which comes later`);
      if (answered.has(request.order)) throw new Error(`buildLog: request "${item.answers}" is answered twice`);
      answered.add(request.order);
      request.data.resolved = true;
      ev.data.requestOrder = request.order;
      ev.data.gatesOrder = request.data.gatesOrder;
      // The outcome carries the request's keys, as a recorded outcome does, so that linking finds the same pair.
      ev.data.askId = request.data.askId;
      ev.data.toolCallId = request.data.toolCallId;
      ev.data.modelToolUseId = request.data.modelToolUseId;
      ev.data.consentRound = request.data.consentRound;
    }
  });
  return events;
}

// One item of every kind, in an order that exercises the links: a request before the tool call it gates, an
// answered request, an unanswered user question, and an outcome that matches nothing.
export function everyKindItems(): LogItem[] {
  return [
    { kind: 'turn_boundary' },
    { kind: 'prompt' },
    { kind: 'message' },
    { kind: 'permission_request', key: 'r1', gates: 't1' },
    { kind: 'tool_call', key: 't1' },
    { kind: 'permission_outcome', answers: 'r1' },
    { kind: 'tool_result' },
    { kind: 'permission_request', data: { interaction: 'user_input' } },
    { kind: 'permission_outcome', data: { optionKind: null } }, // answers nothing
    { kind: 'hook_run' },
    { kind: 'usage' },
    { kind: 'unrecognized' },
  ];
}
