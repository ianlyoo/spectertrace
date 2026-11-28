import { describe, expect, it } from 'vitest';
import type { Event } from '../../src/core';
import { addedText, requestWords } from '../../src/model/words';
import { splitRequest } from '../../src/ui/ResultRow';

const call = (args: Record<string, unknown> | null): Event => ({ kind: 'tool_call', order: 0, data: { toolCallId: 'c', tool: null, args, phase: 'start', status: null, toolKind: null, updates: [] } }) as unknown as Event;

describe('[4.17] what a write adds', () => {
  it('shows the added text when the new text begins with the old', () => {
    expect(addedText(call({ oldStr: 'node_modules/', newStr: 'node_modules/\n/.kiro/' }))).toBe('/.kiro/');
    expect(addedText(call({ oldStr: '/.kiro/', newStr: '/.kiro/\n.cache/' }))).toBe('.cache/');
  });
  it('shows nothing otherwise, and cuts a long addition', () => {
    expect(addedText(call({ oldStr: 'a', newStr: 'b' }))).toBeNull();
    expect(addedText(call({ path: 'x' }))).toBeNull();
    expect(addedText(call(null))).toBeNull();
    expect(addedText(undefined)).toBeNull();
    expect(addedText(call({ oldStr: 'a', newStr: `a${'z'.repeat(80)}` }))).toBe(`${'z'.repeat(40)}…`);
  });
  it('is part of the words of a write, and splits off for display', () => {
    const row = { request: { capability: 'fs_write', path: '/w/.gitignore', command: null, workspaceRoot: null, origin: {} }, notComparableReason: null } as never;
    const words = requestWords(row, call({ oldStr: 'x', newStr: 'x\n/.kiro/' }));
    expect(words).toBe('write to /w/.gitignore (adds /.kiro/)');
    expect(splitRequest(words)).toEqual({ verb: 'write to ', rest: '/w/.gitignore', extra: ' (adds /.kiro/)' });
    expect(requestWords(row, call({}))).toBe('write to /w/.gitignore');
    expect(requestWords(row, call({ oldStr: 'x', newStr: 'x\nA small demo.' }))).toBe('write to /w/.gitignore (adds "A small demo.")');
  });
});
