import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { mapSessionLines } from '../src/adapters/session-jsonl.js';
import { validateEvents } from '../src/index.js';
import type { Event, ParseResult } from '../src/index.js';
import { readText } from './support/files.js';
import { jsonEqual } from './support/jsonEqual.js';
import { arbSessionText } from './support/arbitraries-text.js';
import { recordsAccounted } from './support/accounted.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const basicText = readText(join(root, 'fixtures/synthetic/session-basic.jsonl'));
const basicLines = basicText.split('\n').filter((l) => l !== '');

const T0 = Date.UTC(2026, 0, 1, 10, 0, 0);
const parse = (text: string, label = 'session-basic.jsonl'): ParseResult => mapSessionLines(text, label);
const rec = (payload: unknown, timestamp: unknown = '2026-01-01T00:00:00.000Z'): string => JSON.stringify({ id: 'x', timestamp, payload });
const one = (payload: unknown, timestamp?: unknown): Event => {
  const r = parse(rec(payload, timestamp) + '\n');
  expect(r.events).toHaveLength(1);
  return r.events[0] as Event;
};
const codes = (r: ParseResult): string[] => r.warnings.map((w) => w.code);

describe('mapSessionLines: the synthetic fixture, record by record', () => {
  const r = parse(basicText);

  it('[2.1] reads all 17 records, rejects none, and keeps file order', () => {
    expect(r.recordsRead).toBe(17);
    expect(r.rejected).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.events).toHaveLength(17);
    expect(r.events.map((e) => e.order)).toEqual(r.events.map((_, i) => i));
    expect(validateEvents(r.events)).toEqual([]);
  });

  it('[1.4, 1.7, 2.10] every event has a 1-based line pointer with the caller label, the parsed record as raw, and origin session-jsonl', () => {
    r.events.forEach((e, i) => {
      expect(e.source).toEqual({ label: 'session-basic.jsonl', unit: 'line', position: i + 1 });
      expect(e.raw).toEqual(JSON.parse(basicLines[i] as string));
      expect(e.origin).toBe('session-jsonl');
    });
  });

  it('[1.5] times come from the envelope timestamps', () => {
    r.events.forEach((e, i) => expect(e.time).toEqual({ known: true, epochMs: T0 + i * 1000 }));
  });

  it('[2.12] session_start, turn_start and turn_end map to turn_boundary', () => {
    expect(r.events[0]).toMatchObject({ kind: 'turn_boundary', actor: 'agent', data: { boundary: 'session_start', stopReason: null, executionId: null, turnId: null } });
    expect(r.events[2]).toMatchObject({ kind: 'turn_boundary', data: { boundary: 'turn_start', executionId: 'exec-0001', turnId: 'turn-0001', stopReason: null } });
    expect(r.events[16]).toMatchObject({ kind: 'turn_boundary', data: { boundary: 'turn_end', stopReason: 'end_turn', executionId: 'exec-0001', turnId: 'turn-0001' } });
  });

  it('[2.2] user maps to prompt', () => {
    expect(r.events[1]).toMatchObject({ kind: 'prompt', actor: 'user', data: { text: 'Read notes.txt and list the folder.' } });
  });

  it('[2.12] session_metadata maps to usage, by key', () => {
    expect(r.events[3]).toMatchObject({ kind: 'usage', actor: 'agent', data: { category: 'credits', values: { key: 'creditSplit', value: { main: 1, delegated: 0, auxiliary: 0 }, executionId: 'exec-0001' } } });
    expect(r.events[4]).toMatchObject({ kind: 'usage', data: { category: 'context', values: { key: 'contextUsage', value: { usagePercentage: 3 } } } });
  });

  it('[2.2] assistant maps to message, with the channel from operationType', () => {
    expect(r.events[5]).toMatchObject({ kind: 'message', actor: 'agent', data: { text: 'I will read the file first.', channel: 'reasoning', partial: false } });
    expect(r.events[12]).toMatchObject({ kind: 'message', data: { text: 'Both steps are done.', channel: 'say', partial: false } });
  });

  it('[2.2, 1.6] tool_call maps to tool_call with the name, its source and the arguments as recorded', () => {
    expect(r.events[6]).toMatchObject({
      kind: 'tool_call',
      actor: 'agent',
      data: {
        toolCallId: 'tool-0001',
        tool: { name: 'read_file', nameSource: 'ide-tool-name' },
        args: { path: '/workspace/project/notes.txt', limit: 50 },
        phase: 'start',
        status: 'pending',
        toolKind: null,
      },
    });
    expect(r.events[8]).toMatchObject({ kind: 'tool_call', data: { toolCallId: 'tool-0002', tool: { name: 'execute_bash' }, args: { command: 'ls -la', description: 'List the folder' } } });
  });

  it('[2.2, 1.6] tool_result maps to tool_result, naming the tool by its actionType', () => {
    expect(r.events[7]).toMatchObject({
      kind: 'tool_result',
      data: { toolCallId: 'tool-0001', tool: { name: 'read_files', nameSource: 'ide-action-type' }, args: null, success: true, status: 'approved' },
    });
    expect(r.events[11]).toMatchObject({ kind: 'tool_result', data: { toolCallId: 'tool-0002', tool: { name: 'run_command' }, success: true, status: 'completed' } });
  });

  it('[2.3] pending_interaction maps to an unlinked permission_request', () => {
    expect(r.events[9]).toMatchObject({
      kind: 'permission_request',
      actor: 'policy',
      data: {
        interaction: 'tool_approval',
        askId: 'ask-0001',
        toolCallId: 'run_command_tool-0002',
        modelToolUseId: 'tool-0002',
        consentRound: 1,
        question: 'ls -la',
        tool: { name: 'run_command', nameSource: 'ide-tool-id' },
        args: { command: 'ls -la' },
        options: [
          { optionId: 'accept', name: 'Accept', kind: 'allow_once' },
          { optionId: 'always-accept', name: 'Always accept', kind: 'allow_always' },
          { optionId: 'reject', name: 'Reject', kind: 'reject_once' },
          { optionId: 'always-reject', name: 'Always reject', kind: 'reject_always' },
        ],
        gatesOrder: null,
        resolved: false,
        trigger: { capability: 'shell', resource: 'ls -la', askType: 'implicit', scope: null, source: null, matchedRule: null, workspaceRoot: '/workspace/project' },
      },
    });
  });

  it('[2.4, 2.14] interaction_resolved maps to an unlinked permission_outcome decided by the user', () => {
    expect(r.events[10]).toMatchObject({
      kind: 'permission_outcome',
      actor: 'user',
      data: {
        decision: 'accept',
        selectedOption: 'accept',
        optionKind: null,
        appliesTo: 'invocation',
        decider: 'user',
        deciderBasis: 'ide-option-selected',
        requestOrder: null,
        gatesOrder: null,
      },
    });
  });

  it('[2.7] session_event and sub_agent_start are kept as unrecognized, with their type and raw record', () => {
    expect(r.events[13]).toMatchObject({ kind: 'unrecognized', actor: 'unknown', data: { recordType: 'session_event' } });
    expect(r.events[14]).toMatchObject({ kind: 'unrecognized', actor: 'unknown', data: { recordType: 'sub_agent_start' } });
    expect((r.events[14] as Event).raw).toEqual(JSON.parse(basicLines[14] as string));
  });

  it('[2.2] usage_summary maps to usage (turn), keeping the fields as recorded without the type', () => {
    expect(r.events[15]).toMatchObject({
      kind: 'usage',
      data: { category: 'turn', values: { elapsedTime: 4200, status: 'success', executionId: 'exec-0001', turnId: 'turn-0001', requestIds: ['req-0001'] } },
    });
    expect(Object.hasOwn((r.events[15] as Event & { kind: 'usage' }).data.values, 'type')).toBe(false);
  });
});

describe('mapSessionLines: envelope, time and unknown types', () => {
  it('[2.8] a line without a usable envelope is rejected as bad-envelope and the rest is still read', () => {
    const text = [
      '{"id":"x","timestamp":"2026-01-01T00:00:00.000Z"}', // no payload
      '{"payload":"text"}', // payload is not an object
      '{"payload":[]}',
      '{"payload":{"content":"no type"}}', // no type
      '{"payload":{"type":5}}', // type is not a string
      '{}',
      rec({ type: 'user', content: 'ok' }),
    ].join('\n');
    const r = parse(text);
    expect(r.rejected.map((x) => [x.source.position, x.reason, x.class])).toEqual([
      [1, 'bad-envelope', 'malformed'],
      [2, 'bad-envelope', 'malformed'],
      [3, 'bad-envelope', 'malformed'],
      [4, 'bad-envelope', 'malformed'],
      [5, 'bad-envelope', 'malformed'],
      [6, 'bad-envelope', 'malformed'],
    ]);
    expect(r.rejected[0]?.excerpt).toBe('{"id":"x","timestamp":"2026-01-01T00:00:00.000Z"}');
    expect(r.events).toHaveLength(1);
    expect(r.events[0]).toMatchObject({ order: 0, source: { position: 7 } });
    expect(r.recordsRead).toBe(7);
  });

  it('[2.7] record types that are unknown, or are names of Object.prototype members, are unrecognized', () => {
    for (const type of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf', 'isPrototypeOf', 'USER', 'User', 'assistant ', '', 'new_type']) {
      const e = one({ type, content: 'x' });
      expect(e, type).toMatchObject({ kind: 'unrecognized', actor: 'unknown', data: { recordType: type } });
    }
  });

  it('[2.7] an unrecognized event keeps the whole raw record, including the envelope', () => {
    const line = rec({ type: 'agent_note', content: 'note' });
    const e = parse(line + '\n').events[0];
    expect(e?.raw).toEqual(JSON.parse(line));
  });

  it('[1.5] a record with no timestamp has an unknown time, and no warning', () => {
    const r = parse(JSON.stringify({ id: 'x', payload: { type: 'user', content: 'hi' } }) + '\n');
    expect(r.events[0]?.time).toEqual({ known: false });
    expect(r.warnings).toEqual([]);
  });

  it('[1.5] a timestamp that is not a strict UTC time gives an unknown time and a bad-timestamp warning', () => {
    for (const bad of ['yesterday', '2026-01-01T00:00:00+01:00', '2026-02-30T00:00:00.000Z', '', 5, null, [], {}]) {
      const r = parse(rec({ type: 'user', content: 'hi' }, bad) + '\n');
      const typed = typeof bad === 'string';
      expect(r.events[0]?.time, JSON.stringify(bad)).toEqual({ known: false });
      // A non-string timestamp is treated as absent; a string that is not a time is reported.
      expect(codes(r), JSON.stringify(bad)).toEqual(typed ? ['bad-timestamp'] : []);
    }
  });

  it('[1.5] a warning names the record it is about', () => {
    const r = parse(rec({ type: 'user', content: 'a' }) + '\n' + rec({ type: 'user', content: 'b' }, 'later') + '\n', 'f.jsonl');
    expect(r.warnings).toEqual([expect.objectContaining({ code: 'bad-timestamp', source: { label: 'f.jsonl', unit: 'line', position: 2 } })]);
  });

  it('[2.10] pointers count blank and rejected lines, so they match the line numbers in the file', () => {
    const r = parse('\n' + rec({ type: 'user', content: 'a' }) + '\nnot json\n' + rec({ type: 'user', content: 'b' }) + '\n', 'x.jsonl');
    expect(r.events.map((e) => e.source)).toEqual([
      { label: 'x.jsonl', unit: 'line', position: 2 },
      { label: 'x.jsonl', unit: 'line', position: 4 },
    ]);
    expect(r.rejected.map((x) => [x.source.position, x.reason])).toEqual([
      [1, 'blank-line'],
      [3, 'invalid-json'],
    ]);
    expect(r.events.map((e) => e.order)).toEqual([0, 1]);
  });
});

describe('mapSessionLines: known records with unusable fields', () => {
  it('[2.7] a user or assistant record whose content is not a string is kept as unrecognized, with a warning', () => {
    for (const type of ['user', 'assistant']) {
      for (const content of [undefined, 5, null, ['a'], { text: 'x' }]) {
        const r = parse(rec({ type, content }) + '\n');
        expect(r.events[0], `${type} ${JSON.stringify(content)}`).toMatchObject({ kind: 'unrecognized', actor: 'unknown', data: { recordType: type } });
        expect(codes(r)).toEqual(['malformed-record']);
      }
    }
  });

  it('[2.2] an assistant record with an unknown or missing operationType is a say message, with a warning', () => {
    for (const operationType of [undefined, 'Thinking', 5, 'reasoning']) {
      const r = parse(rec({ type: 'assistant', content: 'x', operationType }) + '\n');
      expect(r.events[0], String(operationType)).toMatchObject({ kind: 'message', data: { text: 'x', channel: 'say' } });
      expect(codes(r)).toEqual(['unknown-operation-type']);
    }
  });

  it('[1.6] a tool_call with missing or odd fields keeps null for what the record does not give', () => {
    expect(one({ type: 'tool_call' })).toMatchObject({ kind: 'tool_call', data: { toolCallId: null, tool: null, args: null, status: null, toolKind: null, phase: 'start' } });
    expect(one({ type: 'tool_call', toolCallId: 5, toolName: 7, args: [1], status: {} })).toMatchObject({
      data: { toolCallId: null, tool: null, args: null, status: null },
    });
    expect(one({ type: 'tool_call', toolName: 'x', args: {} })).toMatchObject({ data: { tool: { name: 'x', nameSource: 'ide-tool-name' }, args: {} } });
  });

  it('[1.6] a tool_result with no actionType has no tool, and success stays null when it is not a boolean', () => {
    expect(one({ type: 'tool_result', toolCallId: 'a', success: 'yes' })).toMatchObject({ data: { toolCallId: 'a', tool: null, args: null, success: null, status: null } });
  });

  it('[2.3] the interaction kind follows askKind first, then interactionType', () => {
    const interaction = (interactionType: unknown, askKind: unknown): unknown =>
      (one({ type: 'pending_interaction', interactionType, _meta: { kiro: { askKind } } }) as Event & { kind: 'permission_request' }).data.interaction;
    expect(interaction('tool_approval', 'tool_call_approval')).toBe('tool_approval');
    // A turn approval has the interactionType tool_approval in the session file.
    expect(interaction('tool_approval', 'turn_approval')).toBe('turn_approval');
    expect(interaction('user_input', 'question')).toBe('user_input');
    expect(interaction('tool_approval', 'question')).toBe('user_input');
    expect(interaction('tool_approval', undefined)).toBe('tool_approval');
    expect(interaction('user_input', undefined)).toBe('user_input');
    expect(interaction('something', undefined)).toBe('other');
    expect(interaction(undefined, undefined)).toBe('other');
    expect(interaction('tool_approval', 'new_kind')).toBe('other');
    expect(interaction(5, 5)).toBe('other');
  });

  it('[2.13] a question maps to a request with options named by their title, and keeps its answer choices', () => {
    const e = one({
      type: 'pending_interaction',
      interactionType: 'user_input',
      toolCallId: 'q-1',
      question: 'Which kind of spec?',
      options: [{ title: 'Build a Feature', description: 'd', recommended: true }, { title: 'Fix a Bug', description: 'd2' }],
      _meta: { kiro: { askId: 'pr-1', askKind: 'question', requester: { sessionId: 's' } } },
    });
    expect(e).toMatchObject({
      kind: 'permission_request',
      data: {
        interaction: 'user_input',
        question: 'Which kind of spec?',
        options: [
          { optionId: 'Build a Feature', name: 'Build a Feature', kind: null },
          { optionId: 'Fix a Bug', name: 'Fix a Bug', kind: null },
        ],
        gatesOrder: null,
        resolved: false,
        tool: null,
        args: null,
        trigger: null,
      },
    });
  });

  it('[2.3] an option with neither an optionId nor a title is left out, with a warning, and the request is kept', () => {
    const r = parse(rec({ type: 'pending_interaction', options: [{ name: 'x' }, 'text', null, { optionId: 'accept' }, { title: 'T' }] }) + '\n');
    expect(r.events[0]).toMatchObject({ kind: 'permission_request', data: { options: [{ optionId: 'accept', name: null, kind: null }, { optionId: 'T', name: 'T', kind: null }] } });
    expect(codes(r)).toEqual(['malformed-option', 'malformed-option', 'malformed-option']);
    expect(parse(rec({ type: 'pending_interaction', options: 'none' }) + '\n').events[0]).toMatchObject({ data: { options: [] } });
  });

  it('[2.3] the trigger carries the recorded consent block, and a matched rule only when it is an object', () => {
    const e = one({
      type: 'pending_interaction',
      _meta: { kiro: { consent: { capability: 'fs_write', resource: 'a/b.json', askType: 'explicit', scope: 'kiro', source: 'kiro-scope:protected-path', matchedRule: { capability: 'fs_write', effect: 'ask' } } } },
    });
    expect(e).toMatchObject({ data: { trigger: { capability: 'fs_write', resource: 'a/b.json', askType: 'explicit', scope: 'kiro', source: 'kiro-scope:protected-path', matchedRule: { capability: 'fs_write', effect: 'ask' } } } });
    expect(one({ type: 'pending_interaction', _meta: { kiro: { consent: { matchedRule: 'x', capability: 5 } } } })).toMatchObject({
      data: { trigger: { capability: null, matchedRule: null } },
    });
    expect(one({ type: 'pending_interaction', _meta: { kiro: { consent: 'x' } } })).toMatchObject({ data: { trigger: null } });
  });

  it('[5.18] the trigger carries the workspace root of the consent block, and null when it is absent or not text', () => {
    const root = (consent: unknown): unknown => (one({ type: 'pending_interaction', _meta: { kiro: { consent } } }) as { data: { trigger: { workspaceRoot: unknown } } }).data.trigger.workspaceRoot;
    expect(root({ capability: 'fs_write', workspaceRoot: '/workspace/project' })).toBe('/workspace/project');
    expect(root({ capability: 'fs_write' })).toBeNull();
    expect(root({ workspaceRoot: 5 })).toBeNull();
    expect(root({ workspaceRoot: { a: 1 } })).toBeNull();
  });

  it('[2.3] the consent round is read from the payload, or from the metadata when the payload has none', () => {
    const round = (payload: object): unknown => (one({ type: 'pending_interaction', ...payload }) as Event & { kind: 'permission_request' }).data.consentRound;
    expect(round({ consentRound: 2 })).toBe(2);
    expect(round({ _meta: { kiro: { consentRound: 3 } } })).toBe(3);
    expect(round({ consentRound: 2, _meta: { kiro: { consentRound: 3 } } })).toBe(2);
    expect(round({ consentRound: 1.5 })).toBeNull();
    expect(round({ consentRound: '1' })).toBeNull();
    expect(round({})).toBeNull();
  });

  it('[2.14] the decider is the user when an option was selected or a question answered, and otherwise unknown', () => {
    const outcome = (payload: object): Event & { kind: 'permission_outcome' } => one({ type: 'interaction_resolved', ...payload }) as Event & { kind: 'permission_outcome' };
    expect(outcome({ outcome: 'selected', selectedOption: 'reject' })).toMatchObject({ actor: 'user', data: { decision: 'reject', decider: 'user', deciderBasis: 'ide-option-selected' } });
    expect(outcome({ outcome: 'selected', selectedOption: 'always-accept' })).toMatchObject({ data: { decision: 'accept', decider: 'user' } });
    expect(outcome({ outcome: 'selected', selectedOption: 'always-reject' })).toMatchObject({ data: { decision: 'reject' } });
    expect(outcome({ outcome: 'answered', selectedOption: 'Build a Feature' })).toMatchObject({ actor: 'user', data: { decision: 'answered', selectedOption: 'Build a Feature', decider: 'user' } });
    expect(outcome({ outcome: 'answered' })).toMatchObject({ data: { decision: 'answered', decider: 'user' } });
    expect(outcome({ outcome: 'selected', selectedOption: 'something-else' })).toMatchObject({ data: { decision: 'unknown', decider: 'user' } });
    for (const payload of [{}, { outcome: 'selected' }, { outcome: 'dismissed', selectedOption: 'accept' }, { outcome: 5, selectedOption: 'accept' }]) {
      expect(outcome(payload), JSON.stringify(payload)).toMatchObject({ actor: 'policy', data: { decider: 'unknown', deciderBasis: 'no-selection-recorded' } });
    }
    expect(outcome({ outcome: 'selected', selectedOption: 'accept', _meta: { kiro: { consentOutcome: { scope: 'session', applied: true } } } })).toMatchObject({ data: { appliesTo: 'session' } });
    expect(outcome({ outcome: 'selected', selectedOption: 'accept', _meta: { kiro: { consentOutcome: 'x' } } })).toMatchObject({ data: { appliesTo: null } });
  });

  it('[2.12] session_metadata with another key is usage in the session category, and usage keeps odd values as recorded', () => {
    expect(one({ type: 'session_metadata', key: 'somethingNew', value: 5 })).toMatchObject({ kind: 'usage', data: { category: 'session', values: { key: 'somethingNew', value: 5 } } });
    expect(one({ type: 'session_metadata' })).toMatchObject({ kind: 'usage', data: { category: 'session', values: {} } });
    expect(one({ type: 'session_metadata', key: 'constructor' })).toMatchObject({ data: { category: 'session' } });
  });

  it('[2.12] a payload with an own __proto__ key stays plain data in usage values', () => {
    const line = '{"id":"x","payload":{"type":"usage_summary","__proto__":{"a":1},"elapsedTime":5}}\n';
    const e = parse(line).events[0] as Event & { kind: 'usage' };
    expect(Object.hasOwn(e.data.values, '__proto__')).toBe(true);
    expect(Object.getPrototypeOf(e.data.values)).toBe(Object.prototype);
    expect(validateEvents([e])).toEqual([]);
  });
});

describe('mapSessionLines: properties', () => {
  it('P-3 [1.4, 1.7, 1.9, 2.9, 9.4] for any text, no throw, the validator finds nothing, and orders run 0..n-1', () => {
    fc.assert(
      fc.property(arbSessionText, (text) => {
        const r = parse(text, 'g.jsonl');
        expect(validateEvents(r.events)).toEqual([]);
        expect(r.events.map((e) => e.order)).toEqual(r.events.map((_, i) => i));
        for (const e of r.events) {
          expect(e.origin).toBe('session-jsonl');
          expect(e.source.unit).toBe('line');
          expect(e.source.label).toBe('g.jsonl');
        }
        return true;
      }),
    );
  });

  it('P-4 [2.7, 2.8, 9.5] every line is an event or a rejected record, exactly once, with disjoint positions', () => {
    fc.assert(
      fc.property(arbSessionText, (text) => {
        const r = parse(text);
        expect(recordsAccounted(r)).toBe(r.recordsRead);
        const positions = [...r.events.map((e) => e.source.position), ...r.rejected.map((x) => x.source.position)].sort((a, b) => a - b);
        expect(new Set(positions).size).toBe(positions.length);
        expect(positions).toEqual(positions.map((_, i) => i + 1)); // 1..N: nothing skipped
        const rejectedPositions = r.rejected.map((x) => x.source.position);
        expect(rejectedPositions).toEqual([...rejectedPositions].sort((a, b) => a - b)); // reported in file order
        const eventPositions = r.events.map((e) => e.source.position);
        expect(eventPositions.every((p, i) => i === 0 || p > (eventPositions[i - 1] as number))).toBe(true);
        return true;
      }),
    );
  });

  it('P-11 [1.10] every event survives a serialize and parse round trip, and the whole result is the same on a second read', () => {
    fc.assert(
      fc.property(arbSessionText, (text) => {
        const r = parse(text);
        for (const e of r.events) expect(jsonEqual(JSON.parse(JSON.stringify(e)), e)).toBe(true);
        expect(JSON.stringify(parse(text))).toBe(JSON.stringify(r));
        return true;
      }),
    );
  });

  it('P-S6 [2.7] an event keeps the raw record it came from: raw equals the parsed line, and warnings point at events or lines', () => {
    fc.assert(
      fc.property(arbSessionText, (text) => {
        const r = parse(text);
        const lines = text.replace(/^\uFEFF/, '').split('\n');
        for (const e of r.events) {
          const line = (lines[e.source.position - 1] ?? '').replace(/\r$/, '');
          expect(jsonEqual(e.raw, normalizeNegativeZero(JSON.parse(line)))).toBe(true);
        }
        const positions = new Set(r.events.map((e) => e.source.position));
        for (const w of r.warnings) expect(positions.has(w.source.position)).toBe(true);
        return true;
      }),
    );
  });

  it('P-S7 [2.7] a record with a type the adapter does not know is kept as unrecognized, never dropped', () => {
    const unknownTypes = fc.oneof(fc.string({ maxLength: 12 }), fc.constantFrom('constructor', '__proto__', 'toString'));
    const known = new Set(['user', 'assistant', 'tool_call', 'tool_result', 'pending_interaction', 'interaction_resolved', 'usage_summary', 'session_metadata', 'turn_start', 'turn_end', 'session_start']);
    fc.assert(
      fc.property(unknownTypes, fc.dictionary(fc.string({ maxLength: 6 }), fc.oneof(fc.string({ maxLength: 6 }), fc.integer(), fc.boolean())), (type, rest) => {
        fc.pre(!known.has(type));
        const payload = Object.fromEntries([...Object.entries(rest), ['type', type]]);
        const r = parse(JSON.stringify({ id: 'x', payload }) + '\n');
        expect(r.rejected).toEqual([]);
        expect(r.events).toHaveLength(1);
        expect(r.events[0]).toMatchObject({ kind: 'unrecognized', actor: 'unknown', data: { recordType: type } });
        return true;
      }),
    );
  });
});

describe('arbSessionText coverage', () => {
  it('[9.4] a fixed-seed sample reaches every mapped kind, every interaction type, every warning, and the main rejections', () => {
    const results = fc.sample(arbSessionText, { numRuns: 1500, seed: 20260102 }).map((text) => parse(text));
    const events = results.flatMap((r) => r.events);
    const has = (pred: (e: Event) => boolean): boolean => events.some(pred);
    for (const kind of ['prompt', 'message', 'tool_call', 'tool_result', 'permission_request', 'permission_outcome', 'usage', 'turn_boundary', 'unrecognized']) {
      expect(has((e) => e.kind === kind), kind).toBe(true);
    }
    for (const interaction of ['tool_approval', 'user_input', 'turn_approval', 'other']) {
      expect(has((e) => e.kind === 'permission_request' && e.data.interaction === interaction), interaction).toBe(true);
    }
    expect(has((e) => e.kind === 'permission_request' && e.data.options.length > 0 && e.data.trigger !== null)).toBe(true);
    expect(has((e) => e.kind === 'permission_outcome' && e.data.decider === 'user')).toBe(true);
    expect(has((e) => e.kind === 'permission_outcome' && e.data.decider === 'unknown')).toBe(true);
    expect(has((e) => e.kind === 'message' && e.data.channel === 'reasoning')).toBe(true);
    expect(has((e) => e.kind === 'tool_call' && e.data.tool !== null && e.data.args !== null)).toBe(true);
    expect(has((e) => e.kind === 'unrecognized' && ['constructor', '__proto__', 'toString'].includes(e.data.recordType))).toBe(true);
    expect(has((e) => e.time.known)).toBe(true);
    expect(has((e) => !e.time.known)).toBe(true);
    const warningCodes = new Set(results.flatMap((r) => r.warnings.map((w) => w.code)));
    for (const code of ['bad-timestamp', 'unknown-operation-type', 'malformed-record', 'malformed-option']) expect(warningCodes.has(code as never), code).toBe(true);
    const reasons = new Set(results.flatMap((r) => r.rejected.map((x) => x.reason)));
    for (const reason of ['blank-line', 'invalid-json', 'truncated-final-line', 'not-object', 'bad-envelope', 'number-out-of-range']) {
      expect(reasons.has(reason as never), reason).toBe(true);
    }
  });
});

// The reader reads -0 as 0 (see lines.ts); the property compares raw with the line parsed the same way.
function normalizeNegativeZero(value: unknown): unknown {
  if (typeof value === 'number') return Object.is(value, -0) ? 0 : value;
  if (Array.isArray(value)) return value.map(normalizeNegativeZero);
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, normalizeNegativeZero(v)]));
  }
  return value;
}
