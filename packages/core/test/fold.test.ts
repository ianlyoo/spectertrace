import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { bundledSamples, createTimeline, diverge, loadLog, parseAcpStream, parsePermissions, parseSessionJsonl, reduceTimeline, validateEvents } from '../src/index.js';
import type { BundledSample, Event, ToolCallEvent } from '../src/index.js';
import { foldToolCalls } from '../src/adapters/fold.js';
import { arbAcpText, arbSessionText } from './support/arbitraries-text.js';
import { recordsAccounted } from './support/accounted.js';
import { toolCallEv, toolResultEv } from './support/builders.js';
import { readText } from './support/files.js';

const fixtures = join(fileURLToPath(new URL('..', import.meta.url)), 'fixtures', 'synthetic');
const incident = bundledSamples.find((s) => s.id === 'incident-gitignore') as BundledSample;
const calls = (events: readonly Event[]): ToolCallEvent[] => events.filter((e): e is ToolCallEvent => e.kind === 'tool_call');

describe('one tool call, one Event: the Incident', () => {
  const loaded = loadLog(incident.text, incident.fileLabel);
  const list = calls(loaded.events);

  it('[2.17] each of the five calls is one Event, with the final arguments and the title as its name', () => {
    expect(list.map((c) => c.data.toolCallId)).toEqual(['tool-0001', 'tool-0002', 'tool-0003', 'tool-0004', 'tool-0005']);
    expect(list.every((c) => c.data.tool?.nameSource === 'acp-title' && c.data.tool.name.length > 0)).toBe(true);
    expect(list.every((c) => c.data.args !== null && Object.keys(c.data.args).length > 0)).toBe(true);
    expect(list.every((c) => c.data.status === 'in_progress' && c.data.phase === 'start')).toBe(true);
  });

  it('[2.17] the moment carries the /.kiro/ edit in its own arguments, at the Source pointer the sample declares', () => {
    const moment = list.find((c) => c.data.toolCallId === incident.moment.toolCallId) as ToolCallEvent;
    expect(String(moment.data.args?.['newStr'])).toBe('node_modules/\n/.kiro/');
    expect(moment.source).toEqual(incident.moment.source);
  });

  it('[2.18] each call lists the record that filled it in, with its pointer and record, after its own record', () => {
    for (const c of list) {
      expect(c.data.updates).toHaveLength(1);
      const u = c.data.updates[0]!;
      expect(u.source.position).toBe(c.source.position + 1);
      expect(u.source.label).toBe(c.source.label);
      expect(u).toMatchObject({ phase: 'progress', status: 'in_progress' });
      expect(JSON.stringify(u.raw)).toContain(String(c.data.toolCallId));
    }
  });

  it('[2.17] a tool result is its own Event, and each result is linked to the call by id', () => {
    const results = loaded.events.filter((e) => e.kind === 'tool_result');
    expect(results).toHaveLength(5);
    expect(loaded.events.length).toBe(loaded.recordsRead - loaded.rejected.length - 5);
  });

  it('[2.18] orders are contiguous and the log passes the validator', () => {
    expect(loaded.events.map((e) => e.order)).toEqual(loaded.events.map((_, i) => i));
    expect(validateEvents(loaded.events)).toEqual([]);
  });

  it('[2.17] the public diverge on the Incident still gives the five requests, in call order, with the same first difference', () => {
    const rules = (name: string) => parsePermissions(readText(join(fixtures, name)), 'workspace').ruleSet;
    for (const mode of ['interactive', 'headless'] as const) {
      const d = diverge({ a: rules('rules-a.yaml'), b: rules('rules-b.yaml'), events: loaded.events, mode, workspaceRoot: incident.workspaceRoot });
      expect(d.rows).toHaveLength(5);
      expect(d.rows.map((r) => r.source.position)).toEqual(list.map((c) => c.source.position));
      expect(d.rows.map((r) => r.eventOrder)).toEqual(list.map((c) => c.order));
      expect(d.firstDifference).toBe(1);
    }
  });
});

describe('one tool call, one Event: the rules', () => {
  const acp = readText(join(fixtures, 'acp-tools.jsonl'));
  const parsed = parseAcpStream(acp, 'f.jsonl');

  it('[2.17] a call with two progress records is one Event that lists both; a call with none keeps an empty list', () => {
    const [first, second] = calls(parsed.events);
    expect(first!.data.toolCallId).toBe('tool-0001');
    expect(first!.data.updates.map((u) => u.status)).toEqual(['in_progress', 'in_progress']);
    expect(first!.data.args).toEqual({ command: 'ls -la', run_in_background: false });
    expect(first!.data.tool).toEqual({ name: 'Run Command', nameSource: 'acp-title' });
    expect(first!.data.toolKind).toBe('execute');
    expect(second!.data.toolCallId).toBe('tool-0002');
    expect(second!.data.updates).toEqual([]);
  });

  const call = (order: number, id: string | null, data: Partial<ToolCallEvent['data']>, position = order): ToolCallEvent =>
    toolCallEv(order, { toolCallId: id, ...data }, { source: { label: 'x', unit: 'stream-index', position } }) as ToolCallEvent;

  it('[2.17] the name is the first one, the arguments the last that is not empty, the status the last that exists, and {} never wins', () => {
    const out = foldToolCalls([
      call(0, 'a', { tool: { name: 'T', nameSource: 'acp-title' }, args: {}, status: null, toolKind: 'edit', phase: 'start' }),
      call(1, 'a', { tool: null, args: { p: 1 }, status: 'in_progress', toolKind: null, phase: 'progress' }),
      call(2, 'a', { tool: { name: 'Other', nameSource: 'acp-title' }, args: {}, status: null, toolKind: 'read', phase: 'progress' }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ order: 0, data: { tool: { name: 'T' }, args: { p: 1 }, status: 'in_progress', toolKind: 'edit', phase: 'start' } });
    expect((out[0] as ToolCallEvent).data.updates.map((u) => u.source.position)).toEqual([1, 2]);
  });

  it('[2.17] the first arguments stay when no later record has any', () => {
    const out = foldToolCalls([call(0, 'a', { args: null }), call(1, 'a', { args: {} })]);
    expect((out[0] as ToolCallEvent).data.args).toBeNull();
    const out2 = foldToolCalls([call(0, 'a', { args: { k: 1 } }), call(1, 'a', { args: null })]);
    expect((out2[0] as ToolCallEvent).data.args).toEqual({ k: 1 });
  });

  it('[2.17] a progress record with no start record hosts its group', () => {
    const out = foldToolCalls([call(0, 'a', { phase: 'progress', tool: null, args: { x: 1 } }), call(1, 'a', { phase: 'progress', args: { x: 2 } })]);
    expect(out).toHaveLength(1);
    expect((out[0] as ToolCallEvent).data).toMatchObject({ phase: 'progress', args: { x: 2 } });
  });

  it('[2.17] records with a null id, other ids and tool results are never folded, and orders become 0..n-1', () => {
    const input: Event[] = [call(0, null, {}), call(1, null, {}), call(2, 'a', {}), toolResultEv(3, { toolCallId: 'a' }, { source: { label: 'x', unit: 'stream-index', position: 3 } }), call(4, 'b', {}), call(5, 'a', {})];
    const out = foldToolCalls(input);
    expect(out.map((e) => [e.kind, e.order])).toEqual([['tool_call', 0], ['tool_call', 1], ['tool_call', 2], ['tool_result', 3], ['tool_call', 4]]);
    expect(input).toHaveLength(6);
    expect((input[2] as ToolCallEvent).data.updates).toEqual([]);
  });

  it('[2.17] nothing to fold gives the same Events', () => {
    const input = [call(0, 'a', {}), call(1, 'b', {})];
    expect(foldToolCalls(input)).toEqual(input);
  });

  it('[2.17] a request that gates a call gates the one Event', () => {
    const r = parseAcpStream(readText(join(fixtures, 'acp-approvals.jsonl')), 'a.jsonl');
    for (const e of r.events) if (e.kind === 'permission_request' && e.data.gatesOrder !== null) expect(r.events[e.data.gatesOrder]?.kind).toBe('tool_call');
    expect(validateEvents(r.events)).toEqual([]);
  });

  it('[2.17] the session reader folds two tool_call lines of one id, and keeps one-line calls as they are', () => {
    const line = (n: number, extra: Record<string, unknown>): string =>
      JSON.stringify({ id: `i${n}`, timestamp: `2026-01-01T00:00:0${n}.000Z`, payload: { type: 'tool_call', toolCallId: 'c1', toolName: 'fs_write', args: {}, ...extra } });
    const r = parseSessionJsonl([line(1, {}), line(2, { args: { path: 'a' } })].join('\n'), 's.jsonl');
    expect(calls(r.events)).toHaveLength(1);
    expect(calls(r.events)[0]!.data).toMatchObject({ args: { path: 'a' }, updates: [{ source: { unit: 'line', position: 2 } }] });
    const one = parseSessionJsonl(readText(join(fixtures, 'session-basic.jsonl')), 'b.jsonl');
    expect(calls(one.events).every((c) => c.data.updates.length === 0)).toBe(true);
  });
});

describe('one tool call, one Event: properties', () => {
  const check = (r: { events: readonly Event[]; rejected: readonly unknown[]; recordsRead: number }): boolean => {
    expect(validateEvents(r.events)).toEqual([]);
    const ids = calls(r.events).flatMap((c) => (c.data.toolCallId === null ? [] : [c.data.toolCallId]));
    expect(new Set(ids).size).toBe(ids.length);
    expect(r.events.map((e) => e.order)).toEqual(r.events.map((_, i) => i));
    expect(recordsAccounted(r)).toBe(r.recordsRead);
    for (const c of calls(r.events)) {
      const positions = [c.source.position, ...c.data.updates.map((u) => u.source.position)];
      expect(positions).toEqual([...positions].sort((a, b) => a - b));
    }
    return true;
  };

  it('P-20 [2.17, 2.18] ACP text: valid output, one Event for each id, every record counted once, orders 0..n-1', () => {
    fc.assert(fc.property(arbAcpText, (text) => check(parseAcpStream(text, 'g.jsonl'))));
  });

  it('P-20 [2.17, 2.18] session text: the same', () => {
    fc.assert(fc.property(arbSessionText, (text) => check(parseSessionJsonl(text, 'g.jsonl'))));
  });

  it('[2.17] folding is idempotent and reading twice gives the same Events; the reducer is unchanged by it', () => {
    fc.assert(
      fc.property(arbAcpText, (text) => {
        const a = parseAcpStream(text, 'g.jsonl');
        expect(foldToolCalls(a.events)).toEqual(a.events);
        expect(parseAcpStream(text, 'g.jsonl')).toEqual(a);
        if (a.events.length > 0) {
          const t = createTimeline(a.events);
          expect(reduceTimeline(t, { type: 'moveCursor', to: a.events.length })).toEqual(reduceTimeline(reduceTimeline(t, { type: 'moveCursor', to: 1 }), { type: 'moveCursor', to: a.events.length }));
        }
        return true;
      }),
    );
  });
});
