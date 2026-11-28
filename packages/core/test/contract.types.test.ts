import { describe, expect, expectTypeOf, it } from 'vitest';
import type {
  Actor,
  Decider,
  DeciderBasis,
  Event,
  EventKind,
  HookRunData,
  MessageData,
  PermissionOutcomeData,
  PermissionRequestData,
  PromptData,
  SourcePointer,
  Time,
  ToolCallData,
  ToolResultData,
  TurnBoundaryData,
  UnrecognizedData,
  UsageData,
} from '../src/index.js';
import { ACTORS, DECIDERS, EVENT_KINDS, TOOL_NAME_SOURCES } from '../src/contract/event.js';

type OfKind<K extends EventKind> = Extract<Event, { kind: K }>;

describe('log contract types', () => {
  it('[1.2] actor is user, agent, hook or policy', () => {
    expectTypeOf<Actor>().toEqualTypeOf<'user' | 'agent' | 'hook' | 'policy'>();
    expect([...ACTORS]).toEqual(['user', 'agent', 'hook', 'policy']);
  });

  it('[1.2] only unrecognized events may have the actor unknown', () => {
    expectTypeOf<OfKind<'unrecognized'>['actor']>().toEqualTypeOf<Actor | 'unknown'>();
    expectTypeOf<OfKind<'prompt'>['actor']>().toEqualTypeOf<Actor>();
    expectTypeOf<OfKind<'message'>['actor']>().toEqualTypeOf<Actor>();
    expectTypeOf<OfKind<'tool_call'>['actor']>().toEqualTypeOf<Actor>();
    expectTypeOf<OfKind<'tool_result'>['actor']>().toEqualTypeOf<Actor>();
    expectTypeOf<OfKind<'permission_request'>['actor']>().toEqualTypeOf<Actor>();
    expectTypeOf<OfKind<'permission_outcome'>['actor']>().toEqualTypeOf<Actor>();
    expectTypeOf<OfKind<'hook_run'>['actor']>().toEqualTypeOf<Actor>();
    expectTypeOf<OfKind<'usage'>['actor']>().toEqualTypeOf<Actor>();
    expectTypeOf<OfKind<'turn_boundary'>['actor']>().toEqualTypeOf<Actor>();
  });

  it('[1.3] kind is one of the ten kinds, and every kind has an event type', () => {
    expectTypeOf<EventKind>().toEqualTypeOf<
      | 'prompt'
      | 'message'
      | 'tool_call'
      | 'tool_result'
      | 'permission_request'
      | 'permission_outcome'
      | 'hook_run'
      | 'usage'
      | 'turn_boundary'
      | 'unrecognized'
    >();
    expectTypeOf<Event['kind']>().toEqualTypeOf<EventKind>();
    expect([...EVENT_KINDS]).toEqual([
      'prompt',
      'message',
      'tool_call',
      'tool_result',
      'permission_request',
      'permission_outcome',
      'hook_run',
      'usage',
      'turn_boundary',
      'unrecognized',
    ]);
    expect(new Set(EVENT_KINDS).size).toBe(EVENT_KINDS.length);
  });

  it('[1.1] every event has actor, kind, time, order and a source pointer', () => {
    expectTypeOf<Event['actor']>().toEqualTypeOf<Actor | 'unknown'>();
    expectTypeOf<Event['kind']>().toEqualTypeOf<EventKind>();
    expectTypeOf<Event['time']>().toEqualTypeOf<Time>();
    expectTypeOf<Event['order']>().toEqualTypeOf<number>();
    expectTypeOf<Event['source']>().toEqualTypeOf<SourcePointer>();
  });

  it('[1.5] time is either known with epochMs or unknown', () => {
    expectTypeOf<Time>().toEqualTypeOf<{ known: true; epochMs: number } | { known: false }>();
  });

  it('[1.7] a source pointer is a line (session file) or a stream index (ACP)', () => {
    expectTypeOf<SourcePointer>().toEqualTypeOf<
      { label: string; unit: 'line'; position: number } | { label: string; unit: 'stream-index'; position: number }
    >();
  });

  it('[1.6] tool calls, tool results and permission requests carry the tool name and arguments', () => {
    expectTypeOf<ToolCallData>().toHaveProperty('tool');
    expectTypeOf<ToolCallData>().toHaveProperty('args');
    expectTypeOf<ToolResultData>().toHaveProperty('tool');
    expectTypeOf<ToolResultData>().toHaveProperty('args');
    expectTypeOf<PermissionRequestData>().toHaveProperty('tool');
    expectTypeOf<PermissionRequestData>().toHaveProperty('args');
    expect([...TOOL_NAME_SOURCES]).toContain('acp-title');
  });

  it('[1.8, 1.11] an outcome records the decider (user, policy or unknown) and a basis code', () => {
    expectTypeOf<Decider>().toEqualTypeOf<'user' | 'policy' | 'unknown'>();
    expectTypeOf<PermissionOutcomeData['decider']>().toEqualTypeOf<Decider>();
    expectTypeOf<PermissionOutcomeData['deciderBasis']>().toEqualTypeOf<DeciderBasis>();
    expectTypeOf<DeciderBasis>().toEqualTypeOf<'ide-option-selected' | 'no-selection-recorded' | 'acp-no-decider-field' | 'acp-cancelled-no-responder' | 'approval-reviewer-recorded' | 'approval-no-answer'>();
    expectTypeOf<PermissionOutcomeData['requestOrder']>().toEqualTypeOf<number | null>();
    expectTypeOf<PermissionOutcomeData['gatesOrder']>().toEqualTypeOf<number | null>();
    expect([...DECIDERS]).toEqual(['user', 'policy', 'unknown']);
  });

  it('[2.13] a request may gate no tool call', () => {
    expectTypeOf<PermissionRequestData['gatesOrder']>().toEqualTypeOf<number | null>();
  });

  it('each kind carries its own data type', () => {
    expectTypeOf<OfKind<'prompt'>['data']>().toEqualTypeOf<PromptData>();
    expectTypeOf<OfKind<'message'>['data']>().toEqualTypeOf<MessageData>();
    expectTypeOf<OfKind<'tool_call'>['data']>().toEqualTypeOf<ToolCallData>();
    expectTypeOf<OfKind<'tool_result'>['data']>().toEqualTypeOf<ToolResultData>();
    expectTypeOf<OfKind<'permission_request'>['data']>().toEqualTypeOf<PermissionRequestData>();
    expectTypeOf<OfKind<'permission_outcome'>['data']>().toEqualTypeOf<PermissionOutcomeData>();
    expectTypeOf<OfKind<'hook_run'>['data']>().toEqualTypeOf<HookRunData>();
    expectTypeOf<OfKind<'usage'>['data']>().toEqualTypeOf<UsageData>();
    expectTypeOf<OfKind<'turn_boundary'>['data']>().toEqualTypeOf<TurnBoundaryData>();
    expectTypeOf<OfKind<'unrecognized'>['data']>().toEqualTypeOf<UnrecognizedData>();
  });
});

describe('DeciderBasis', () => {
  it('[10.8] is exactly the codes that the mappers produce, and every code is a value of the list', async () => {
    const { DECIDER_BASES } = await import('../src/contract/event.js');
    expect([...DECIDER_BASES]).toEqual(['ide-option-selected', 'no-selection-recorded', 'acp-no-decider-field', 'acp-cancelled-no-responder', 'approval-reviewer-recorded', 'approval-no-answer']);
    expect(new Set(DECIDER_BASES).size).toBe(DECIDER_BASES.length);
  });
});
