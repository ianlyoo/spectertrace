import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { conformanceInfo, createTimeline, detectFormat, diverge, lineAt, loadLog, parseApprovalLog, parsePermissions, validateEvents } from '../src/index.js';
import type { Event, PermissionOutcomeEvent, PermissionRequestEvent, ToolCallEvent } from '../src/index.js';
import { jsonEqual } from './support/jsonEqual.js';
import { arbApprovalLogText } from './support/arbitraries-text.js';
import { listFiles, readText } from './support/files.js';
import { recordsAccounted } from './support/accounted.js';
const synthetic = join(fileURLToPath(new URL('..', import.meta.url)), 'fixtures', 'synthetic');
const text = readText(join(synthetic, 'approval-log.jsonl'));
const parse = (t: string) => parseApprovalLog(t, 'a.jsonl');
const rec = (o: Record<string, unknown>): string => JSON.stringify({ itemId: 'R-1', at: '2026-01-01T09:00:00Z', ...o });
const submitted = (o: Record<string, unknown> = {}): string => rec({ type: 'submitted', requestedBy: 'bot', action: 'write', target: '/workspace/project/a.md', ...o });
const requested = (o: Record<string, unknown> = {}): string => rec({ type: 'review_requested', reviewer: 'rev-1', ...o });
const decided = (o: Record<string, unknown> = {}): string => rec({ type: 'decided', reviewer: 'rev-1', decision: 'approve', ...o });
const lines = (...l: string[]): string => l.join('\n') + '\n';
const outcomes = (t: string): PermissionOutcomeEvent[] => parse(t).events.filter((e): e is PermissionOutcomeEvent => e.kind === 'permission_outcome');
describe('approval log: record types', () => {
  it('[13.2] submitted is a tool_call by the agent, with the action as its tool and the target as its path', () => {
    const [e] = parse(lines(submitted())).events as [ToolCallEvent];
    expect(e.kind).toBe('tool_call');
    expect(e.actor).toBe('agent');
    expect(e.origin).toBe('approval-log');
    expect(e.source).toEqual({ label: 'a.jsonl', unit: 'line', position: 1 });
    expect(e.time).toEqual({ known: true, epochMs: Date.UTC(2026, 0, 1, 9) });
    expect(e.data).toEqual({ toolCallId: 'R-1', tool: { name: 'write', nameSource: 'approval-action' }, args: { path: '/workspace/project/a.md' }, phase: 'start', status: null, toolKind: null, updates: [] });
  });
  it('[13.7] read has a path too; any other action keeps the target under `target`', () => {
    const [r] = parse(lines(submitted({ action: 'read' }))).events as [ToolCallEvent];
    expect(r.data.args).toEqual({ path: '/workspace/project/a.md' });
    const [o] = parse(lines(submitted({ action: 'deploy', target: 'staging' }))).events as [ToolCallEvent];
    expect(o.data.args).toEqual({ target: 'staging' });
  });
  it('[13.2] review_requested is a tool_approval request, linked to the tool call of its item', () => {
    const r = parse(lines(submitted(), requested())).events[1] as PermissionRequestEvent;
    expect(r.kind).toBe('permission_request');
    expect(r.data).toMatchObject({ interaction: 'tool_approval', askId: 'R-1', toolCallId: 'R-1', gatesOrder: 0, resolved: false, trigger: null, options: [] });
  });
  it('[13.3] approve and reject give accept and reject, decider user, basis approval-reviewer-recorded', () => {
    for (const [decision, expected] of [['approve', 'accept'], ['reject', 'reject']] as const) {
      const [o] = outcomes(lines(submitted(), requested(), decided({ decision })));
      expect(o?.actor).toBe('user');
      expect(o?.data).toMatchObject({ decision: expected, decider: 'user', deciderBasis: 'approval-reviewer-recorded', selectedOption: null, optionKind: null, appliesTo: null, requestOrder: 1, gatesOrder: 0 });
    }
  });
  it('[13.3] no_answer gives decision unknown, decider unknown, basis approval-no-answer', () => {
    const [o] = outcomes(lines(submitted(), requested(), decided({ decision: 'no_answer' })));
    expect(o?.data).toMatchObject({ decision: 'unknown', decider: 'unknown', deciderBasis: 'approval-no-answer', requestOrder: 1 });
  });
  it('[13.3] a request with no decision stays unresolved, with no warning', () => {
    const r = parse(lines(submitted(), requested()));
    expect((r.events[1] as PermissionRequestEvent).data.resolved).toBe(false);
    expect(r.warnings).toEqual([]);
  });
  it('[13.1] interleaved items link by itemId', () => {
    const r = parse(lines(submitted({ itemId: 'A' }), submitted({ itemId: 'B' }), requested({ itemId: 'B' }), requested({ itemId: 'A' }), decided({ itemId: 'A' }), decided({ itemId: 'B', decision: 'reject' })));
    expect(r.warnings).toEqual([]);
    const o = r.events.filter((e): e is PermissionOutcomeEvent => e.kind === 'permission_outcome');
    expect(o.map((e) => [e.data.requestOrder, e.data.gatesOrder, e.data.decision])).toEqual([[3, 0, 'accept'], [2, 1, 'reject']]);
  });
  it('[13.4] the time comes from `at`; a bad one gives no time and a warning', () => {
    const r = parse(lines(submitted({ at: 'yesterday' })));
    expect(r.events[0]?.time).toEqual({ known: false });
    expect(r.warnings.map((w) => w.code)).toEqual(['bad-timestamp']);
  });
  it('[13.5] a decided record with no request is kept, unlinked, with a warning', () => {
    const r = parse(lines(decided()));
    expect(r.events).toHaveLength(1);
    expect(r.events[0]?.kind === 'permission_outcome' && r.events[0].data.requestOrder).toBeNull();
    expect(r.warnings.map((w) => w.code)).toEqual(['outcome-without-request']);
  });
  it('[13.5] a review_requested record with no submitted record before it is kept, gates nothing, with a warning', () => {
    for (const t of [lines(requested()), lines(requested(), submitted())]) {
      const r = parse(t);
      const request = r.events[0] as PermissionRequestEvent;
      expect([request.data.gatesOrder, request.data.toolCallId]).toEqual([null, null]);
      expect(r.warnings.map((w) => w.code)).toEqual(['request-without-tool-call']);
    }
  });
});
describe('approval log: rejected lines', () => {
  const reasons = (t: string) => parse(t).rejected.map((r) => [r.source.position, r.reason, r.class]);
  it('[13.5] not JSON, not an object, and a cut last line use the shared classes', () => {
    expect(reasons('nope\n[]\n')).toEqual([[1, 'invalid-json', 'malformed'], [2, 'not-object', 'malformed']]);
    expect(reasons(submitted() + '\n{"type":"deci')).toEqual([[2, 'truncated-final-line', 'malformed']]);
    expect(reasons('\n')).toEqual([[1, 'blank-line', 'blank']]);
  });
  it('[13.5] an unknown type or a field of the wrong type is rejected as a bad envelope, with a 200-character excerpt', () => {
    const bad = [
      JSON.stringify({ type: 'other', itemId: 'R-1', at: 'x' }),
      JSON.stringify({ itemId: 'R-1', at: 'x' }),
      submitted({ itemId: 5 }),
      submitted({ at: 5 }),
      submitted({ target: null }),
      submitted({ summary: 1 }),
      submitted({ requestedBy: undefined }),
      requested({ reviewer: 7 }),
      decided({ decision: 'maybe' }),
      decided({ decision: 'toString' }),
      decided({ note: 3 }),
      decided({ reviewer: undefined }),
      submitted({ summary: 'x'.repeat(400), action: 3 }),
    ];
    const r = parse(lines(...bad));
    expect(r.events).toEqual([]);
    expect(r.rejected.map((x) => [x.reason, x.class])).toEqual(bad.map(() => ['bad-envelope', 'malformed']));
    expect(r.rejected[12]?.excerpt).toHaveLength(200);
    expect(r.recordsRead).toBe(bad.length);
  });
  it('[13.5] a record of another format and an inherited name are not read as approval records', () => {
    expect(parse(lines(JSON.stringify({ id: 'x', payload: { type: 'user' } }))).events).toEqual([]);
    expect(parse(lines(JSON.stringify({ type: 'constructor', itemId: 'a', at: 'b' }))).events).toEqual([]);
  });
});
describe('approval log: the fixture', () => {
  const result = parse(text);
  it('[13.8] reads without rejects, with every Event valid and on its own source line', () => {
    expect(result.rejected).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.events).toHaveLength(17);
    expect(validateEvents(result.events)).toEqual([]);
    for (const e of result.events) expect(jsonEqual(JSON.parse(lineAt(text, e.source) as string), e.raw)).toBe(true);
  });
  it('[13.3] the trail pairs each request with its outcome and decider; the undecided one stays pending', () => {
    const trail = createTimeline(result.events).trailAll;
    const rows = trail.map((t) => [t.request?.data.askId, t.outcome?.order ?? null, t.gates?.data.toolCallId, t.decision, t.decider]);
    expect(rows).toEqual([
      ['R-1', 2, 'R-1', 'accept', 'user'],
      ['R-2', 5, 'R-2', 'reject', 'user'],
      ['R-3', 8, 'R-3', 'unknown', 'unknown'],
      ['R-4', null, 'R-4', 'pending', null],
      ['R-5', 16, 'R-5', 'reject', 'user'],
      ['R-6', 15, 'R-6', 'accept', 'user'],
    ]);
  });
});
describe('approval log: detection and loading', () => {
  it('[13.6] detectFormat gives approval-log for the fixture and for a text cut after one record', () => {
    expect(detectFormat(text)).toBe('approval-log');
    expect(detectFormat(submitted())).toBe('approval-log');
  });
  it('[12.6] a text that mixes approval, ACP or session records is unknown, and a record with a payload is not approval-shaped', () => {
    const acp = JSON.stringify({ type: 'runStarted', data: {} });
    const session = JSON.stringify({ id: 'x', payload: { type: 'user' } });
    expect(detectFormat(lines(submitted(), acp))).toBe('unknown');
    expect(detectFormat(lines(session, submitted()))).toBe('unknown');
    expect(detectFormat(lines(JSON.stringify({ type: 'submitted', itemId: 'a', payload: { type: 'user' } })))).toBe('session-jsonl');
    expect(detectFormat(lines(JSON.stringify({ type: 'submitted' })))).toBe('unknown');
    expect(detectFormat(lines(JSON.stringify({ type: 'submitted', itemId: 5 })))).toBe('unknown');
  });
  it('[12.6] every other fixture keeps its format', () => {
    for (const file of listFiles(synthetic, '.jsonl')) {
      const name = file.split('/').pop() as string;
      if (name.startsWith('approval-')) continue;
      expect(detectFormat(readText(file)), name).toBe(name.startsWith('acp-') ? 'acp-stream' : 'session-jsonl');
    }
  });
  it('[10.11] loadLog detects the format and equals the adapter, with null run fields; a choice is not a fallback', () => {
    const loaded = loadLog(text, 'a.jsonl');
    const direct = parse(text);
    expect([loaded.format, loaded.fellBack, loaded.runStatus, loaded.unsupportedSchema]).toEqual(['approval-log', false, null, null]);
    expect(jsonEqual({ ...loaded, format: null, fellBack: null, runStatus: null, unsupportedSchema: null }, { ...direct, format: null, fellBack: null, runStatus: null, unsupportedSchema: null })).toBe(true);
    const chosen = loadLog(submitted(), 'a.jsonl', 'approval-log');
    expect([chosen.format, chosen.fellBack]).toEqual(['approval-log', false]);
    const forced = loadLog(text, 'a.jsonl', 'session-jsonl');
    expect([forced.format, forced.fellBack, forced.events.length]).toEqual(['session-jsonl', false, 0]);
  });
});
describe('approval log: Wards', () => {
  const events = parse(text).events;
  const rules = (name: string) => parsePermissions(readText(join(synthetic, name)), 'workspace').ruleSet;
  const a = rules('rules-a.yaml');
  const b = rules('rules-b.yaml');
  const DECLARED = 'The tool mapping for this request is declared by the adapter';
  for (const mode of ['interactive', 'headless'] as const) {
    it(`[13.7] ${mode}: read and write items get a Verdict that says the mapping is declared; another action is unknown-tool`, () => {
      const result = diverge({ a, b, events, mode, workspaceRoot: '/workspace/project' });
      expect(result.rows.map((r) => r.declaredRow)).toEqual(['APPROVAL-2', 'APPROVAL-1', 'APPROVAL-2', 'APPROVAL-1', 'APPROVAL-2', null]);
      for (const r of result.rows.slice(0, 5)) {
        expect(r.a.status, `row ${r.index}`).toBe('effect');
        expect(r.b.status).toBe('effect');
        for (const v of [r.a, r.b]) expect(v.reason).toContain(`${DECLARED} (${r.declaredRow})`);
      }
      const other = result.rows[5];
      expect(other?.request).toBeNull();
      expect(other?.a).toMatchObject({ status: 'cannot-assess', code: 'unknown-tool' });
      expect(other?.comparable).toBe(false);
    });
  }
  it('[13.7] the write to .gitignore is where the two rule sets first differ', () => {
    const result = diverge({ a, b, events, mode: 'interactive', workspaceRoot: '/workspace/project' });
    const effect = (v: { status: string; effect?: string }) => (v.status === 'effect' ? v.effect : null);
    expect(result.rows.map((r) => [effect(r.a), effect(r.b)])).toEqual([['ask', 'allow'], ['allow', 'allow'], ['ask', 'allow'], ['allow', 'allow'], ['ask', 'ask'], [null, null]]);
    expect(result.firstDifference).toBe(0);
  });
  it('[13.7] without a workspace root a Verdict is no-workspace-root', () => {
    const result = diverge({ a, b, events, mode: 'interactive' });
    expect(result.rows[0]?.a).toMatchObject({ status: 'cannot-assess', code: 'no-workspace-root' });
  });
  it('[5.21, 13.7] ConformanceInfo lists the two declared rows apart from the observed ones', () => {
    const info = conformanceInfo();
    expect(info.declaredTools).toEqual([
      { id: 'APPROVAL-1', nameSource: 'approval-action', toolName: 'read', capability: 'fs_read' },
      { id: 'APPROVAL-2', nameSource: 'approval-action', toolName: 'write', capability: 'fs_write' },
    ]);
    expect(info.versions.join(' ')).not.toContain('APPROVAL');
  });
});
describe('approval log: properties', () => {
  it('[13.5] for any text the adapter does not throw, its Events pass the validator, and events plus rejects equal the lines read', () => {
    fc.assert(
      fc.property(arbApprovalLogText, (t) => {
        const r = parse(t);
        expect(validateEvents(r.events)).toEqual([]);
        expect(recordsAccounted(r)).toBe(r.recordsRead);
      }),
    );
  });
  it('[13.5] for any text, an Event of any kind sits on its own line (no two Events share a source)', () => {
    fc.assert(
      fc.property(arbApprovalLogText, (t) => {
        const positions = parse(t).events.map((e: Event) => e.source.position);
        expect(new Set(positions).size).toBe(positions.length);
      }),
    );
  });
});
