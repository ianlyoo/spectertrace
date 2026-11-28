import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { detectFormat, loadLog, parseSessionJsonl, validateEvents } from '../src/index.js';
import type { Event } from '../src/index.js';
import { readText } from './support/files.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const text = readText(join(root, 'fixtures/synthetic/session-hook.jsonl'));
const parsed = parseSessionJsonl(text, 'session-hook.jsonl');

const line = (payload: unknown): string => JSON.stringify({ id: 'x', timestamp: '2026-01-01T00:00:00.000Z', payload }) + '\n';
const hookOf = (payload: Record<string, unknown>): Event => {
  const r = parseSessionJsonl(line({ type: 'ContextualHookInvoked', ...payload }), 'f');
  expect(r.rejected).toEqual([]);
  expect(r.events).toHaveLength(1);
  return r.events[0] as Event;
};
const hookData = (e: Event): Record<string, unknown> => {
  if (e.kind !== 'hook_run') throw new Error(`not a hook_run: ${e.kind}`);
  return { ...e.data };
};

describe('[2.15] ContextualHookInvoked in the session adapter', () => {
  it('the fixture reads cleanly and the hook line follows the fs_write call', () => {
    expect(parsed.rejected).toEqual([]);
    expect(parsed.warnings).toEqual([]);
    expect(validateEvents(parsed.events)).toEqual([]);
    const call = parsed.events[2];
    expect(call).toMatchObject({ kind: 'tool_call', data: { tool: { name: 'fs_write' } } });
    expect(parsed.events[3]?.kind).toBe('hook_run');
    expect(parsed.events[3]?.source).toEqual({ label: 'session-hook.jsonl', unit: 'line', position: 4 });
    expect(parsed.events[3]?.origin).toBe('session-jsonl');
  });

  it('becomes a hook_run with actor hook and the five fields', () => {
    const e = parsed.events[3] as Event;
    expect(e.kind).toBe('hook_run');
    expect(e.actor).toBe('hook');
    expect(hookData(e)).toEqual({
      hookName: 'Example hook: contract test',
      status: 'completed',
      actionType: 'askAgent',
      hookId: 'example-hook.json#hook-0',
      operationId: 'op-0001',
    });
    expect(e.time).toEqual({ known: true, epochMs: Date.UTC(2026, 0, 1, 10, 0, 2, 101) });
  });

  it('the hook event keeps the record in raw and no field of it holds the absolute path', () => {
    const e = parsed.events[3] as Event;
    expect(JSON.stringify(hookData(e))).not.toContain('/workspace');
    expect(JSON.stringify(e.raw)).toContain('hookId');
  });

  it.each([
    ['/workspace/project/.kiro/hooks/a.json#hook-0', 'a.json#hook-0'],
    ['/workspace/project/.kiro/hooks/sub/b.json#hook-2', 'sub/b.json#hook-2'],
    ['/workspace/.kiro/hooks/x/.kiro/hooks/c.json#hook-1', 'c.json#hook-1'],
    ['.kiro/hooks/d.json', null],
    ['/workspace/project/hooks/e.json', null],
    ['C:\\workspace\\project\\.kiro\\hooks\\f.json#hook-0', null],
    ['/workspace/project/.kiro/hooks/', ''],
    ['', null],
  ])('hookId %j gives %j', (hookId, expected) => {
    expect(hookData(hookOf({ hookId })).hookId).toBe(expected);
  });

  it('a record with no fields gives a hook_run with five nulls', () => {
    expect(hookData(hookOf({}))).toEqual({ hookName: null, status: null, actionType: null, hookId: null, operationId: null });
  });

  it('wrong-typed fields give null, field by field', () => {
    const wrong = { name: 1, status: true, hookActionType: {}, hookId: ['/.kiro/hooks/a.json'], operationId: null };
    expect(hookData(hookOf(wrong))).toEqual({ hookName: null, status: null, actionType: null, hookId: null, operationId: null });
    expect(hookData(hookOf({ ...wrong, name: 'N' }))).toMatchObject({ hookName: 'N', status: null });
  });

  it('inherited names are not read', () => {
    const r = parseSessionJsonl('{"payload":{"type":"ContextualHookInvoked"},"timestamp":null}\n', 'f');
    expect(hookData(r.events[0] as Event)).toEqual({ hookName: null, status: null, actionType: null, hookId: null, operationId: null });
  });

  it('never throws and always gives one valid hook_run, for any field values', () => {
    const anything = fc.oneof(fc.string(), fc.integer(), fc.boolean(), fc.constant(null), fc.array(fc.string()), fc.dictionary(fc.string(), fc.string()));
    fc.assert(
      fc.property(fc.record({ name: anything, status: anything, hookActionType: anything, hookId: anything, operationId: anything }, { requiredKeys: [] }), (fields) => {
        const r = parseSessionJsonl(line({ type: 'ContextualHookInvoked', ...fields }), 'f');
        expect(r.events).toHaveLength(1);
        expect(r.events[0]?.kind).toBe('hook_run');
        expect(validateEvents(r.events)).toEqual([]);
        const id = hookData(r.events[0] as Event).hookId;
        expect(id === null || (typeof id === 'string' && !id.includes('/.kiro/hooks/'))).toBe(true);
      }),
    );
  });
});

describe('[2.16] a sub-execution file', () => {
  it('is detected by content as a session file and loadLog equals the adapter', () => {
    expect(detectFormat(text)).toBe('session-jsonl');
    const loaded = loadLog(text, 'session-hook.jsonl');
    expect(loaded.format).toBe('session-jsonl');
    expect(loaded.events).toEqual(parsed.events);
  });
});

describe('sub_agent_start and sub_agent_complete (design 5.3)', () => {
  it('stay unrecognized with their record type and raw record', () => {
    for (const type of ['sub_agent_start', 'sub_agent_complete']) {
      const r = parseSessionJsonl(line({ type, subSessionId: 'sub-0001' }), 'f');
      expect(r.events[0]).toMatchObject({ kind: 'unrecognized', actor: 'unknown', data: { recordType: type } });
      expect(r.events[0]?.raw).toMatchObject({ payload: { type, subSessionId: 'sub-0001' } });
    }
  });
});
