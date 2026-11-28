import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { bundledSamples } from '../src/core';
import { buildLabelIndex, baseName, shortLabel, targetOf, toolWord, truncate } from '../src/session/labels';
import { arbHostile, arbSession, buildOk } from './support/generators';
import { readFixture } from './support/fixture';
import { ev, toolRef } from './support/event-samples';
import { selectView } from '../src/app/view';
import { loadedState } from './support/render';

const incident = () => {
  const s = bundledSamples.find((b) => b.id === 'incident-gitignore')!;
  return buildOk(s.text, s.fileLabel).session;
};
const labels = (session: ReturnType<typeof incident>) => session.events.map((e) => shortLabel(e, session.labels));

describe('short labels', () => {
  it('[10.11] the Incident reads "write .gitignore" and "read README.md", and each call is one Event with its name and arguments (replay-core 2.17)', () => {
    const s = incident();
    const l = labels(s);
    expect(l[10]).toBe('write .gitignore');
    expect(l[11]).toBe('write ok');
    expect(l[4]).toBe('read README.md');
    expect(l[8]).toBe('read .gitignore');
    expect(l[5]).toBe('read ok');
    expect(l[0]).toBe('turn 1');
    expect(l[15]).toBe('end');
    expect(l[1]).toBe('think');
    expect(l[2]).toBe('say');
  });

  it('[10.11] a permission request reads "asks: <tool word> <target>", an outcome reads its decision word', () => {
    const s = buildOk(readFixture('session-tour.jsonl'), 'session-tour.jsonl').session;
    const l = labels(s);
    expect(l[4]).toBe('asks: read notes.txt');
    expect(l[5]).toBe('accepted');
    expect(l[8]).toBe('asks: run npm run clean');
    expect(l[9]).toBe('asks: Which checks should run?');
    expect(l[10]).toBe('answered');
    expect(l[13]).toBe('future_record_type');
  });

  it('[10.11] a cancelled outcome says nobody answered, and a rejected one says rejected', () => {
    const idx = buildLabelIndex([]);
    expect(shortLabel(ev('permission_outcome', 1, { decision: 'cancelled' }), idx)).toBe('nobody answered');
    expect(shortLabel(ev('permission_outcome', 1, { decision: 'reject' }), idx)).toBe('rejected');
    expect(shortLabel(ev('permission_outcome', 1, { decision: 'unknown' }), idx)).toBe('unknown');
  });

  it('[10.11] a hook name is cut to 18 characters, and a missing name reads "hook"', () => {
    const idx = buildLabelIndex([]);
    expect(shortLabel(ev('hook_run', 1, { hookName: 'Example hook' }), idx)).toBe('Example hook');
    const long = shortLabel(ev('hook_run', 1, { hookName: 'a-very-long-hook-name-for-linting' }), idx);
    expect(Array.from(long).length).toBe(18);
    expect(long.endsWith('\u2026')).toBe(true);
    expect(shortLabel(ev('hook_run', 1, { hookName: null }), idx)).toBe('hook');
    // The part before the first colon names the topic.
    expect(shortLabel(ev('hook_run', 1, { hookName: 'New adapter: contract test, fixture, registration' }), idx)).toBe('New adapter');
    expect(shortLabel(ev('hook_run', 1, { hookName: ': leading colon' }), idx)).toBe(': leading colon');
  });

  it('[10.11] turn starts are numbered in order and ends are not', () => {
    const events = [
      ev('turn_boundary', 0, { boundary: 'turn_start' }),
      ev('turn_boundary', 1, { boundary: 'turn_end' }),
      ev('turn_boundary', 2, { boundary: 'turn_start' }),
      ev('turn_boundary', 3, { boundary: 'run_error' }),
    ];
    const idx = buildLabelIndex(events);
    expect(events.map((e) => shortLabel(e, idx))).toEqual(['turn 1', 'end', 'turn 2', 'run error']);
  });

  it('[10.11] a tool call with no tool and no target still has a label', () => {
    const idx = buildLabelIndex([]);
    expect(shortLabel(ev('tool_call', 1, { tool: null, args: null, toolCallId: null }), idx)).toBe('tool');
    expect(shortLabel(ev('permission_request', 1, { tool: null, question: null }), idx)).toBe('asks: permission');
    expect(shortLabel(ev('tool_result', 1, { success: null, tool: null }), idx)).toBe('tool result');
    expect(shortLabel(ev('tool_result', 1, { success: false }), idx)).toBe('read failed');
  });

  it('[10.11] Windows and POSIX separators both give the base name; a command is kept whole', () => {
    expect(baseName('/workspace/project/src/a.ts')).toBe('a.ts');
    expect(baseName('C:\\work\\project\\a.ts')).toBe('a.ts');
    expect(baseName('/workspace/project/')).toBe('project');
    expect(baseName('a.ts')).toBe('a.ts');
    expect(baseName('')).toBe('');
    const idx = buildLabelIndex([]);
    expect(shortLabel(ev('tool_call', 1, { args: { command: 'ls -la /tmp/x' }, tool: toolRef('execute_bash') }), idx)).toBe('run ls -la /tmp/x');
  });

  it('[10.11] targetOf prefers paths over commands and ignores non-strings and blanks', () => {
    expect(targetOf({ path: '/a/b.txt', command: 'ls' })).toEqual({ text: '/a/b.txt', isPath: true });
    expect(targetOf({ command: '  ls\n -la ' })).toEqual({ text: 'ls -la', isPath: false });
    expect(targetOf({ path: 5, file: '  ' })).toBeNull();
    expect(targetOf(null)).toBeNull();
  });

  it('[10.11] toolWord reads the ACP kind first, then the name, then the first word', () => {
    expect(toolWord('Replace in File', 'edit')).toBe('write');
    expect(toolWord('Read File')).toBe('read');
    expect(toolWord('execute_bash')).toBe('run');
    expect(toolWord('fs_write')).toBe('write');
    expect(toolWord('grep_search')).toBe('search');
    expect(toolWord('list_directory')).toBe('list');
    expect(toolWord('Compile_Thing')).toBe('compile');
    expect(toolWord(null)).toBe('tool');
    expect(toolWord('', null)).toBe('tool');
  });

  it('[10.11] truncate keeps short text and cuts long text to the limit with an ellipsis', () => {
    expect(truncate('abc', 3)).toBe('abc');
    expect(truncate('abcd', 3)).toBe('ab\u2026');
  });

  it('[10.11] the name from a tool call beats the name from a later result', () => {
    const events = [
      ev('tool_call', 0, { toolCallId: 'x', tool: toolRef('read_file'), args: { path: '/w/a.txt' } }),
      ev('tool_result', 1, { toolCallId: 'x', tool: toolRef('run_command'), args: null }),
    ];
    const idx = buildLabelIndex(events);
    expect(shortLabel(events[1]!, idx)).toBe('read ok');
  });

  it('P-24 [10.11] for generated sessions every label is non-empty, short, and the same on a second call', () => {
    fc.assert(
      fc.property(arbSession, ({ session }) => {
        for (const e of session.events) {
          const a = shortLabel(e, session.labels);
          expect(a.length).toBeGreaterThan(0);
          expect(Array.from(a).length).toBeLessThanOrEqual(48);
          expect(shortLabel(e, session.labels)).toBe(a);
        }
      }),
      { numRuns: 60 },
    );
  });

  it('P-24 [10.11] hostile tool names, targets and questions never throw and never give an empty label', () => {
    fc.assert(
      fc.property(arbHostile, arbHostile, arbHostile, fc.constantFrom('tool_call', 'tool_result', 'permission_request', 'hook_run', 'unrecognized'), (name, target, text, kind) => {
        const e = ev(kind, 3, {
          tool: { name, nameSource: 'ide-tool-name' },
          args: { path: target, command: target },
          question: text,
          hookName: text,
          recordType: text,
          trigger: { resource: target },
        });
        const idx = buildLabelIndex([e]);
        const label = shortLabel(e, idx);
        expect(label.length).toBeGreaterThan(0);
        expect(Array.from(label).length).toBeLessThanOrEqual(48);
      }),
      { numRuns: 100 },
    );
  });

  it('P-25 [10.11] baseName never contains a separator', () => {
    fc.assert(
      fc.property(fc.string({ unit: fc.constantFrom('a', 'b', '.', '/', '\\', ' ', 'x') }), (p) => {
        expect(baseName(p)).not.toMatch(/[\\/]/);
      }),
    );
  });

  it('[10.11] the view model gives each marker a short label, a tone, an icon, an actor icon and a rule flag', () => {
    const s = bundledSamples.find((b) => b.id === 'incident-gitignore')!;
    const view = selectView(loadedState(s.text, s.fileLabel));
    const markers = view.slots.filter((x) => x.type === 'marker') as Extract<(typeof view.slots)[number], { type: 'marker' }>[];
    expect(markers.length).toBe(15); // events 2 and 3 are one merged item
    const at = (order: number) => markers.find((m) => m.firstEvent === order)!;
    expect(at(10)).toMatchObject({ short: 'write .gitignore', tone: 'call', icon: 'tool-call', actorIcon: 'agent', rule: false });
    expect(at(5)).toMatchObject({ short: 'read ok', tone: 'result', icon: 'tool-result' });
    expect(at(0)).toMatchObject({ short: 'turn 1', rule: true });
    expect(at(1)).toMatchObject({ short: 'think', icon: 'thought' });
    // The accessible name is unchanged by the short label.
    expect(at(10)!.label).toMatch(/^Event 11 of 16, tool call by agent/);
  });
});
