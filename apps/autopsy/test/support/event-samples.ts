// Hand-built Events for unit tests of pure helpers. Every value is invented; `/workspace/project` is the only root.
import type { Event, EventKind } from '../../src/core';

export const KINDS: EventKind[] = [
  'prompt', 'message', 'tool_call', 'tool_result', 'permission_request', 'permission_outcome',
  'hook_run', 'usage', 'turn_boundary', 'unrecognized',
];

export const toolRef = (name: string, nameSource = 'ide-tool-name') => ({ name, nameSource });

const DEFAULTS: Record<EventKind, Record<string, unknown>> = {
  prompt: { text: 'hi' },
  message: { text: 'x', channel: 'say', partial: false, turnId: null },
  tool_call: { toolCallId: 'c1', tool: toolRef('read_file'), args: null, phase: 'start', status: null, toolKind: null, updates: [] },
  tool_result: { toolCallId: 'c1', tool: toolRef('read_file'), args: null, success: true, status: null },
  permission_request: {
    interaction: 'tool_approval', askId: null, toolCallId: 'c1', modelToolUseId: null, consentRound: null, question: null,
    tool: toolRef('read_file'), args: null, options: [], gatesOrder: null, resolved: false, trigger: null,
  },
  permission_outcome: {
    decision: 'accept', selectedOption: null, optionKind: null, appliesTo: null, decider: 'user',
    deciderBasis: 'ide-option-selected', requestOrder: null, gatesOrder: null, askId: null, toolCallId: null,
    modelToolUseId: null, consentRound: null,
  },
  hook_run: { hookName: 'lint', status: null, actionType: null, hookId: null, operationId: null },
  usage: { category: 'turn', values: {} },
  turn_boundary: { boundary: 'turn_start', stopReason: null, status: null, error: null, executionId: null, turnId: null },
  unrecognized: { recordType: 'sub_agent_start' },
};

/** An Event of `kind` with default data, `data` merged over it, and the actor Core would give it. */
export function ev(kind: EventKind, order = 0, data: Record<string, unknown> = {}, actor?: string): Event {
  return {
    order,
    time: { known: false },
    source: { label: 'f.jsonl', unit: 'line', position: order + 1 },
    origin: 'session-jsonl',
    raw: {},
    kind,
    actor: actor ?? (kind === 'unrecognized' ? 'unknown' : kind === 'prompt' ? 'user' : 'agent'),
    data: { ...DEFAULTS[kind], ...data },
  } as unknown as Event;
}
