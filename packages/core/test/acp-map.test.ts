import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { mapAcpLines } from '../src/adapters/acp-stream.js';
import { mapSessionLines } from '../src/adapters/session-jsonl.js';
import type { AcpParseResult } from '../src/adapters/lines.js';
import { validateEvents } from '../src/index.js';
import type { Event } from '../src/index.js';
import { readText } from './support/files.js';
import { jsonEqual } from './support/jsonEqual.js';
import { arbAcpText, arbApprovalPayload } from './support/arbitraries-text.js';
import { recordsAccounted } from './support/accounted.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const fixtureText = (name: string): string => readText(join(root, 'fixtures/synthetic', name));
const parse = (text: string, label = 's.stream'): AcpParseResult => mapAcpLines(text, label);
const wrap = (update: unknown): string => JSON.stringify({ type: 'sessionUpdate', data: { sessionId: 's', update } });
const one = (update: unknown): Event => {
  const r = parse(wrap(update) + '\n');
  expect(r.events).toHaveLength(1);
  return r.events[0] as Event;
};
const kinds = (r: AcpParseResult): string[] => r.events.map((e) => e.kind);
const info = (kiro: unknown): unknown => ({ sessionUpdate: 'session_info_update', _meta: { kiro } });

describe('mapAcpLines: the tools fixture', () => {
  const r = parse(fixtureText('acp-tools.jsonl'), 'acp-tools.jsonl');

  it('[3.4] every record is an Event, in stream order, and the validator accepts them', () => {
    expect(r.recordsRead).toBe(15);
    expect(r.rejected).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.runStatus).toBe('finished');
    expect(validateEvents(r.events)).toEqual([]);
    expect(kinds(r)).toEqual([
      'turn_boundary', 'message', 'message', 'message', 'tool_call', 'tool_call', 'tool_call', 'tool_result', 'tool_call', 'tool_result',
      'unrecognized', 'unrecognized', 'unrecognized', 'unrecognized', 'turn_boundary',
    ]);
  });

  it('[3.4] thought chunks are partial reasoning messages and message chunks are partial say messages', () => {
    expect(r.events[1]).toMatchObject({ kind: 'message', actor: 'agent', data: { text: 'I should list the folder.', channel: 'reasoning', partial: true } });
    expect(r.events[2]).toMatchObject({ kind: 'message', data: { text: 'Listing ', channel: 'say', partial: true } });
    expect(r.events[3]).toMatchObject({ kind: 'message', data: { text: 'the folder.', channel: 'say', partial: true } });
  });

  it('[3.15, 1.6] a tool call is named by its title, with the source acp-title, and its rawInput is the arguments', () => {
    expect(r.events[4]).toMatchObject({
      kind: 'tool_call',
      data: { toolCallId: 'tool-0001', tool: { name: 'Run Command', nameSource: 'acp-title' }, args: {}, phase: 'start', status: null, toolKind: 'execute' },
    });
  });

  it('[3.4, 1.6] progress updates are tool_call events in the progress phase, with the arguments as they stood, and no tool name', () => {
    expect(r.events[5]).toMatchObject({ kind: 'tool_call', data: { toolCallId: 'tool-0001', tool: null, args: { command: 'ls -la' }, phase: 'progress', status: 'in_progress', toolKind: null } });
    expect(r.events[6]).toMatchObject({ kind: 'tool_call', data: { phase: 'progress', args: { command: 'ls -la', run_in_background: false } } });
  });

  it('[3.4, 3.15] a completed update is a successful tool_result, named by its title, with the arguments', () => {
    expect(r.events[7]).toMatchObject({
      kind: 'tool_result',
      data: { toolCallId: 'tool-0001', tool: { name: 'Run Command', nameSource: 'acp-title' }, args: { command: 'ls -la', run_in_background: false }, success: true, status: 'completed' },
    });
  });

  it('[3.4] a failed update is an unsuccessful tool_result, and a tool_call may start already in progress', () => {
    expect(r.events[8]).toMatchObject({ kind: 'tool_call', data: { toolCallId: 'tool-0002', tool: { name: 'Read File' }, args: { path: '/workspace/project/missing.txt' }, phase: 'start', status: 'in_progress', toolKind: 'read' } });
    expect(r.events[9]).toMatchObject({ kind: 'tool_result', data: { toolCallId: 'tool-0002', tool: { name: 'Read File' }, success: false, status: 'failed' } });
  });

  it('[3.5] updates the adapter does not map are unrecognized, named by their type (and kind), with their raw record', () => {
    expect(r.events.slice(10, 14).map((e) => (e.kind === 'unrecognized' ? e.data.recordType : null))).toEqual([
      'available_commands_update',
      'config_option_update',
      'session_info_update/focus_update',
      'plan',
    ]);
    const lines = fixtureText('acp-tools.jsonl').split('\n');
    r.events.slice(10, 14).forEach((e, i) => expect(e.raw).toEqual(JSON.parse(lines[10 + i] as string)));
  });

  it('[3.10] pointers are 0-based stream indexes, and times are unknown', () => {
    r.events.forEach((e, i) => {
      expect(e.source).toEqual({ label: 'acp-tools.jsonl', unit: 'stream-index', position: i });
      expect(e.time).toEqual({ known: false });
    });
  });
});

describe('mapAcpLines: the approvals fixture', () => {
  const r = parse(fixtureText('acp-approvals.jsonl'), 'acp-approvals.jsonl');

  it('[3.13] permission records, hook runs, turn boundaries and usage inside session_info_update are mapped to their kinds', () => {
    expect(r.recordsRead).toBe(12);
    expect(r.rejected).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(validateEvents(r.events)).toEqual([]);
    expect(kinds(r)).toEqual([
      'turn_boundary', // runStarted
      'turn_boundary', // turn_start
      'tool_call',
      'permission_request',
      'permission_outcome',
      'tool_result',
      'hook_run',
      'usage', // context_usage
      'usage', // turn_completion
      'usage', // session_usage
      'turn_boundary', // turn_end
      'turn_boundary', // runFinished
    ]);
  });

  it('[3.13] turn_start and turn_end carry a time, the ids and the stop reason; no other record has a time', () => {
    const T = Date.UTC(2026, 0, 4, 8, 0, 0);
    expect(r.events[1]).toMatchObject({ kind: 'turn_boundary', time: { known: true, epochMs: T }, data: { boundary: 'turn_start', executionId: 'exec-0003', turnId: 'turn-0003', stopReason: null } });
    expect(r.events[10]).toMatchObject({ kind: 'turn_boundary', time: { known: true, epochMs: T + 4000 }, data: { boundary: 'turn_end', stopReason: 'end_turn', executionId: 'exec-0003' } });
    expect(r.events.filter((e) => e.time.known).map((e) => e.order)).toEqual([1, 10]);
  });

  it('[3.13] the permission request has the fields of the session file record, and its tool, command and consent', () => {
    expect(r.events[3]).toMatchObject({
      kind: 'permission_request',
      actor: 'policy',
      origin: 'acp-stream',
      data: {
        interaction: 'tool_approval',
        askId: 'ask-0003',
        toolCallId: 'run_command_tool-0003',
        consentRound: 1,
        question: 'ls -la',
        tool: { name: 'run_command', nameSource: 'ide-tool-id' },
        args: { command: 'ls -la' },
        trigger: { capability: 'shell', resource: 'ls -la', askType: 'implicit' },
        gatesOrder: null,
        resolved: false,
      },
    });
    expect((r.events[3] as Event & { kind: 'permission_request' }).data.options.map((o) => o.optionId)).toEqual(['accept', 'always-accept', 'reject', 'always-reject']);
  });

  it('[3.11, 1.11] the outcome records what was chosen, and the decider is unknown because the stream does not show who answered', () => {
    expect(r.events[4]).toMatchObject({
      kind: 'permission_outcome',
      actor: 'policy',
      data: {
        decision: 'accept',
        selectedOption: 'accept',
        appliesTo: 'invocation',
        decider: 'unknown',
        deciderBasis: 'acp-no-decider-field',
        askId: 'ask-0003',
        toolCallId: 'run_command_tool-0003',
        consentRound: 1,
        requestOrder: null,
        gatesOrder: null,
      },
    });
  });

  it('[3.13] hook_update is a hook run by the actor hook, with the fields of the hook record', () => {
    expect(r.events[6]).toMatchObject({
      kind: 'hook_run',
      actor: 'hook',
      data: { hookName: 'Example hook', status: 'completed', actionType: 'runCommand', hookId: '.kiro/hooks/example-hook.json', operationId: 'op-0003' },
    });
  });

  it('[3.13] context_usage, turn_completion and session_usage are usage records of the context, turn and session categories', () => {
    expect(r.events[7]).toMatchObject({ kind: 'usage', data: { category: 'context', values: { kind: 'context_usage', usagePercentage: 4 } } });
    expect(r.events[8]).toMatchObject({ kind: 'usage', data: { category: 'turn', values: { kind: 'turn_completion', elapsedTime: 3100, status: 'success' } } });
    expect(r.events[9]).toMatchObject({ kind: 'usage', data: { category: 'session', values: { kind: 'session_usage', credits: [{ unit: 'credit', value: 1 }] } } });
  });
});

describe('mapAcpLines: update types, one by one', () => {
  it('[3.4] a chunk whose content has no text string is kept as unrecognized, named by its update type, with a warning', () => {
    for (const content of [undefined, null, 5, 'text', [], { type: 'image' }, { type: 'text', text: 5 }, { text: null }]) {
      const r = parse(wrap({ sessionUpdate: 'agent_message_chunk', content }) + '\n');
      expect(r.events[0], JSON.stringify(content)).toMatchObject({ kind: 'unrecognized', actor: 'unknown', data: { recordType: 'agent_message_chunk' } });
      expect(r.warnings.map((w) => w.code)).toEqual(['malformed-record']);
      expect(r.warnings[0]?.message.startsWith('agent_message_chunk:')).toBe(true);
    }
    expect(parse(wrap({ sessionUpdate: 'agent_thought_chunk' }) + '\n').events[0]).toMatchObject({ data: { recordType: 'agent_thought_chunk' } });
  });

  it('[3.4] an empty text chunk is still a message', () => {
    expect(one({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '' } })).toMatchObject({ kind: 'message', data: { text: '', partial: true } });
  });

  it('[3.4] a chunk with a text field but another content type is read by its text', () => {
    expect(one({ sessionUpdate: 'agent_message_chunk', content: { type: 'other', text: 'hi' } })).toMatchObject({ kind: 'message', data: { text: 'hi' } });
  });

  it('[3.4, 1.6] a tool_call with missing or odd fields keeps null for what it does not give', () => {
    expect(one({ sessionUpdate: 'tool_call' })).toMatchObject({ kind: 'tool_call', data: { toolCallId: null, tool: null, args: null, status: null, toolKind: null, phase: 'start' } });
    expect(one({ sessionUpdate: 'tool_call', toolCallId: 5, title: 7, rawInput: [1], status: {}, kind: [] })).toMatchObject({ data: { toolCallId: null, tool: null, args: null, status: null, toolKind: null } });
    expect(one({ sessionUpdate: 'tool_call', title: '', rawInput: {} })).toMatchObject({ data: { tool: { name: '', nameSource: 'acp-title' }, args: {} } });
  });

  it('[3.4] a tool_call_update is a result only when its status is completed or failed, and a progress call for every other status', () => {
    const kindFor = (status: unknown): unknown => one({ sessionUpdate: 'tool_call_update', toolCallId: 't', status }).kind;
    expect(kindFor('completed')).toBe('tool_result');
    expect(kindFor('failed')).toBe('tool_result');
    for (const status of ['in_progress', 'pending', 'cancelled', 'Completed', '', 5, null, undefined]) expect(kindFor(status), String(status)).toBe('tool_call');
    expect(one({ sessionUpdate: 'tool_call_update', status: 'completed' })).toMatchObject({ data: { success: true, toolCallId: null, tool: null, args: null } });
    expect(one({ sessionUpdate: 'tool_call_update', status: 'failed' })).toMatchObject({ data: { success: false } });
    expect(one({ sessionUpdate: 'tool_call_update', status: 'pending' })).toMatchObject({ data: { phase: 'progress', status: 'pending' } });
  });

  it('[3.5] an update type the adapter does not know is unrecognized with the type as recordType, whatever it is named', () => {
    for (const type of ['plan', 'user_message_chunk', 'new_thing', 'constructor', '__proto__', 'toString', 'user', 'assistant', 'pending_interaction', 'run_start', 'hook_update', '']) {
      const r = parse(wrap({ sessionUpdate: type, content: { type: 'text', text: 'x' }, toolName: 'y' }) + '\n');
      expect(r.events[0], type).toMatchObject({ kind: 'unrecognized', actor: 'unknown', data: { recordType: type } });
      expect(r.rejected).toEqual([]);
    }
  });

  it('[3.5] an update with no usable type, or no update at all, is unrecognized as sessionUpdate', () => {
    for (const data of [{}, { update: 5 }, { update: [] }, { update: {} }, { update: { sessionUpdate: 5 } }, { update: { sessionUpdate: null } }, 'x', null]) {
      const r = parse(JSON.stringify({ type: 'sessionUpdate', data }) + '\n');
      expect(r.events[0], JSON.stringify(data)).toMatchObject({ kind: 'unrecognized', data: { recordType: 'sessionUpdate' } });
    }
    expect(parse('{"type":"sessionUpdate"}\n').events[0]).toMatchObject({ data: { recordType: 'sessionUpdate' } });
  });

  it('[3.5, 3.13] a session_info_update is named by its kind when unrecognized, and by itself when it has none', () => {
    const name = (kiro: unknown): unknown => (one(info(kiro)) as Event & { kind: 'unrecognized' }).data.recordType;
    expect(name({ kind: 'focus_update' })).toBe('session_info_update/focus_update');
    expect(name({ kind: 'steering_inclusion' })).toBe('session_info_update/steering_inclusion');
    expect(name({ kind: 'user_message_id_assigned' })).toBe('session_info_update/user_message_id_assigned');
    expect(name({ kind: 'constructor' })).toBe('session_info_update/constructor');
    expect(name({ kind: 'user' })).toBe('session_info_update/user'); // not read as a prompt
    expect(name({ kind: 'tool_call' })).toBe('session_info_update/tool_call'); // not read as a tool call
    expect(name({ kind: '' })).toBe('session_info_update/');
    expect(name({})).toBe('session_info_update');
    expect(name({ kind: 5 })).toBe('session_info_update');
    expect(name(null)).toBe('session_info_update');
    expect(name('x')).toBe('session_info_update');
    expect(one({ sessionUpdate: 'session_info_update' })).toMatchObject({ data: { recordType: 'session_info_update' } });
    expect(one({ sessionUpdate: 'session_info_update', _meta: 5 })).toMatchObject({ data: { recordType: 'session_info_update' } });
  });

  it('[3.13] a hook_update with a missing or odd hook record has null fields, and is still a hook run', () => {
    expect(one(info({ kind: 'hook_update' }))).toMatchObject({ kind: 'hook_run', actor: 'hook', data: { hookName: null, status: null, actionType: null, hookId: null, operationId: null } });
    expect(one(info({ kind: 'hook_update', hook: 'x' }))).toMatchObject({ kind: 'hook_run', data: { hookName: null } });
    expect(one(info({ kind: 'hook_update', hook: { name: 5, status: 'started' } }))).toMatchObject({ data: { hookName: null, status: 'started' } });
  });

  it('[3.13, 1.5] only turn_start and turn_end take a time, and a timestamp that is not a strict UTC time warns', () => {
    const r = parse([wrap(info({ kind: 'turn_start', timestamp: '2026-01-01T00:00:00.000Z' })), wrap(info({ kind: 'turn_end', timestamp: 'later' })), wrap(info({ kind: 'turn_completion', timestamp: '2026-01-01T00:00:00.000Z' }))].join('\n') + '\n');
    expect(r.events.map((e) => e.time.known)).toEqual([true, false, false]);
    expect(r.warnings.map((w) => [w.code, w.source.position])).toEqual([['bad-timestamp', 1]]);
  });

  it('[3.13] the usage kinds map to their categories, and keep the recorded fields as values', () => {
    const category = (kind: string): unknown => (one(info({ kind, n: 1 })) as Event & { kind: 'usage' }).data;
    expect(category('turn_completion')).toMatchObject({ category: 'turn', values: { kind: 'turn_completion', n: 1 } });
    expect(category('session_usage')).toMatchObject({ category: 'session' });
    expect(category('context_usage')).toMatchObject({ category: 'context' });
  });
});

// A session payload and the same payload as the block inside an ACP session_info_update: `type` becomes `kind`.
const acpLineFor = (payload: Record<string, unknown>): string => {
  const { type, ...fields } = payload;
  return wrap(info({ ...fields, kind: type }));
};
const sessionLineFor = (payload: unknown): string => JSON.stringify({ id: 'x', payload });
const stripDecider = (e: Event): unknown => {
  if (e.kind !== 'permission_outcome') return e.data;
  const { decider: _decider, deciderBasis: _basis, ...rest } = e.data;
  return rest;
};

describe('the same record in the session file and in the ACP stream', () => {
  const approval = {
    type: 'pending_interaction',
    interactionType: 'tool_approval',
    toolCallId: 'run_command_tool-1',
    modelToolUseId: 'tool-1',
    question: 'ls -la',
    options: [{ optionId: 'accept', name: 'Accept', kind: 'allow_once' }, { optionId: 'reject', name: 'Reject', kind: 'reject_once' }],
    consentRound: 1,
    _meta: { kiro: { toolId: 'run_command', command: 'ls -la', consent: { capability: 'shell', resource: 'ls -la', askType: 'implicit' }, askId: 'ask-1', askKind: 'tool_call_approval', requester: { sessionId: 's' } } },
  };
  const answer = {
    type: 'interaction_resolved',
    toolCallId: 'run_command_tool-1',
    modelToolUseId: 'tool-1',
    outcome: 'selected',
    selectedOption: 'accept',
    consentRound: 1,
    _meta: { kiro: { consentOutcome: { scope: 'invocation', applied: false }, askId: 'ask-1', askKind: 'tool_call_approval', requester: { sessionId: 's' } } },
  };

  it('[3.13] one approval gives equal request data in both shapes', () => {
    const fromSession = mapSessionLines(sessionLineFor(approval) + '\n', 'f').events[0] as Event;
    const fromAcp = parse(acpLineFor(approval) + '\n').events[0] as Event;
    expect(fromSession.kind).toBe('permission_request');
    expect(fromAcp.kind).toBe('permission_request');
    expect(jsonEqual(fromAcp.data, fromSession.data)).toBe(true);
    expect(fromAcp.actor).toBe(fromSession.actor);
  });

  it('[3.13, 3.11] one answer gives equal outcome data in both shapes, except who decided: the file shows the user, the stream does not', () => {
    const fromSession = mapSessionLines(sessionLineFor(answer) + '\n', 'f').events[0] as Event & { kind: 'permission_outcome' };
    const fromAcp = parse(acpLineFor(answer) + '\n').events[0] as Event & { kind: 'permission_outcome' };
    expect(jsonEqual(stripDecider(fromAcp), stripDecider(fromSession))).toBe(true);
    expect(fromSession.data).toMatchObject({ decider: 'user', deciderBasis: 'ide-option-selected' });
    expect(fromAcp.data).toMatchObject({ decider: 'unknown', deciderBasis: 'acp-no-decider-field' });
    expect([fromSession.actor, fromAcp.actor]).toEqual(['user', 'policy']);
  });

  it('P-S14 [3.13] for any request, outcome or turn boundary payload, the two shapes give the same event data and warnings, decider aside', () => {
    fc.assert(
      fc.property(arbApprovalPayload, (payload) => {
        const s = mapSessionLines(sessionLineFor(payload) + '\n', 'f');
        const a = parse(acpLineFor(payload) + '\n');
        expect(s.events).toHaveLength(1);
        expect(a.events).toHaveLength(1);
        const [se, ae] = [s.events[0] as Event, a.events[0] as Event];
        expect(ae.kind).toBe(se.kind);
        expect(jsonEqual(stripDecider(ae), stripDecider(se))).toBe(true);
        expect(a.warnings.map((w) => w.code)).toEqual(s.warnings.map((w) => w.code));
        if (se.kind === 'permission_outcome' && ae.kind === 'permission_outcome') expect(ae.data.decider).toBe('unknown');
        return true;
      }),
    );
  });
});

describe('mapAcpLines: properties over all update types', () => {
  it('P-3 [1.9, 3.12, 9.4] for any text, the validator finds nothing and orders run 0..n-1', () => {
    fc.assert(
      fc.property(arbAcpText, (text) => {
        const r = parse(text);
        expect(validateEvents(r.events)).toEqual([]);
        expect(r.events.map((e) => e.order)).toEqual(r.events.map((_, i) => i));
        return true;
      }),
    );
  });

  it('P-4 [3.5, 3.9, 9.5] every line is an event or a rejected record, exactly once', () => {
    fc.assert(
      fc.property(arbAcpText, (text) => {
        const r = parse(text);
        const positions = [...r.events.map((e) => e.source.position), ...r.rejected.map((x) => x.source.position)].sort((a, b) => a - b);
        expect(positions).toEqual(positions.map((_, i) => i));
        return recordsAccounted(r) === r.recordsRead;
      }),
    );
  });

  it('P-11 [1.10] every event survives a serialize and parse round trip', () => {
    fc.assert(fc.property(arbAcpText, (text) => parse(text).events.every((e) => jsonEqual(JSON.parse(JSON.stringify(e)), e))));
  });

  it('P-S15 [3.11, 1.11] no outcome read from a stream has a decider other than unknown', () => {
    fc.assert(
      fc.property(arbAcpText, (text) =>
        parse(text).events.every((e) => e.kind !== 'permission_outcome' || (e.data.decider === 'unknown' && e.data.deciderBasis === 'acp-no-decider-field' && e.actor === 'policy')),
      ),
    );
  });

  it('P-S16 [3.5, 2.7, 1.7] every event keeps the record it came from: raw equals its line, at the pointer it names', () => {
    fc.assert(
      fc.property(arbAcpText, (text) => {
        const lines = text.replace(/^\uFEFF/, '').split('\n');
        for (const e of parse(text).events) {
          const line = (lines[e.source.position] ?? '').replace(/\r$/, '');
          expect(jsonEqual(e.raw, zeroNegatives(JSON.parse(line)))).toBe(true);
        }
        return true;
      }),
    );
  });


  it('[9.4] a fixed-seed sample reaches every mapped update kind and the permission, hook and turn records', () => {
    const results = fc.sample(arbAcpText, { numRuns: 2000, seed: 20260106 }).map((t) => parse(t));
    const events = results.flatMap((r) => r.events);
    const has = (pred: (e: Event) => boolean): boolean => events.some(pred);
    for (const k of ['message', 'tool_call', 'tool_result', 'permission_request', 'permission_outcome', 'hook_run', 'usage', 'turn_boundary', 'unrecognized']) {
      expect(has((e) => e.kind === k), k).toBe(true);
    }
    expect(has((e) => e.kind === 'tool_call' && e.data.phase === 'progress')).toBe(true);
    expect(has((e) => e.kind === 'tool_call' && e.data.phase === 'start' && e.data.tool?.nameSource === 'acp-title')).toBe(true);
    expect(has((e) => e.kind === 'tool_result' && e.data.success === true)).toBe(true);
    expect(has((e) => e.kind === 'tool_result' && e.data.success === false)).toBe(true);
    for (const category of ['turn', 'context', 'session']) expect(has((e) => e.kind === 'usage' && e.data.category === category), category).toBe(true);
    for (const b of ['turn_start', 'turn_end']) expect(has((e) => e.kind === 'turn_boundary' && e.data.boundary === b), b).toBe(true);
    expect(has((e) => e.kind === 'turn_boundary' && e.time.known)).toBe(true);
    expect(has((e) => e.kind === 'unrecognized' && e.data.recordType.startsWith('session_info_update/'))).toBe(true);
    expect(has((e) => e.kind === 'permission_request' && e.data.interaction === 'tool_approval')).toBe(true);
    expect(new Set(results.flatMap((r) => r.warnings.map((w) => w.code)))).toContain('malformed-record');
  });
});

// The reader reads -0 as 0 (see lines.ts), so a line is compared with its record read the same way.
function zeroNegatives(value: unknown): unknown {
  if (typeof value === 'number') return Object.is(value, -0) ? 0 : value;
  if (Array.isArray(value)) return value.map(zeroNegatives);
  if (typeof value === 'object' && value !== null) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, zeroNegatives(v)]));
  return value;
}
