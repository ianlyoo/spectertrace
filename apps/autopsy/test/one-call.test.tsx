// Task 34: a tool call that kiro-cli filled in with later records is one Marker, shows the final arguments, and lists every record.
import { cleanup, screen, waitFor, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { bundledSamples, lineAt, loadLog } from '../src/core';
import type { ToolCallEvent } from '../src/core';
import { describeSource } from '../src/session/describe';
import { argumentsRecord } from '../src/session/links';
import fc from 'fast-check';
import { selectView } from '../src/app/view';
import { loadedState, renderAt, renderApp } from './support/render';

afterEach(cleanup);
const incident = bundledSamples.find((b) => b.id === 'incident-gitignore')!;
const drawer = () => document.querySelector<HTMLElement>('.drawer')!;
const momentIndex = () => loadLog(incident.text, incident.fileLabel).events.findIndex((e) => e.kind === 'tool_call' && e.data.toolCallId === incident.moment.toolCallId);

describe('one call in the Drawer', () => {
  it('[6.16] the Incident moment shows /.kiro/ in its own Arguments', () => {
    renderAt(incident.text, incident.fileLabel, momentIndex());
    const args = within(drawer()).getByText('Arguments').nextElementSibling as HTMLElement;
    expect(args.textContent).toContain('/.kiro/');
    expect(args.textContent).toContain('.gitignore');
    expect(drawer().textContent).not.toContain('a tool with no recorded name');
  });

  it('[6.16, 4.1] every call of the Incident is one Marker, so no call is followed by an unnamed call', () => {
    const view = selectView(loadedState(incident.text, incident.fileLabel));
    const calls = view.slots.filter((s) => s.type === 'marker' && s.tone === 'call');
    expect(calls).toHaveLength(5);
    const events = loadLog(incident.text, incident.fileLabel).events;
    expect(events.filter((e) => e.kind === 'tool_call' && e.data.tool === null)).toEqual([]);
  });

  it('[6.16] the call lists its two records with their stream indexes and statuses, and the one with the arguments is shown', () => {
    const events = loadLog(incident.text, incident.fileLabel).events;
    const call = events[momentIndex()] as ToolCallEvent;
    renderAt(incident.text, incident.fileLabel, momentIndex());
    const section = drawer().querySelector<HTMLElement>('section.records')!;
    const rows = [...section.querySelectorAll('li')];
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain(describeSource(call.source));
    expect(rows[1]!.textContent).toContain(describeSource(call.data.updates[0]!.source));
    expect(rows[1]!.textContent).toContain('in_progress');
    expect(rows[0]!.querySelector('pre')).toBeNull();
    expect(rows[1]!.querySelector('pre')!.textContent).toBe(lineAt(incident.text, call.data.updates[0]!.source));
  });

  it('[6.20] on the Incident moment the line shown by default is the one with /.kiro/, not the empty first record', () => {
    renderAt(incident.text, incident.fileLabel, momentIndex());
    const shown = [...drawer().querySelectorAll<HTMLElement>('section.records pre')];
    expect(shown).toHaveLength(1);
    expect(shown[0]!.textContent).toContain('/.kiro/');
    expect(shown[0]!.textContent).not.toContain('"rawInput":{}');
  });

  it('[6.20] for every folded call of every sample, the shown record is the last with non-empty input (else the first)', () => {
    for (const b of bundledSamples) {
      const text = b.text;
      if (text === '') continue;
      loadLog(text, b.fileLabel).events.forEach((e, i) => {
        if (e.kind !== 'tool_call' || e.data.updates.length === 0) return;
        renderAt(text, b.fileLabel, i);
        const parts = [e.source, ...e.data.updates.map((u) => u.source)];
        const want = argumentsRecord(e);
        const pres = [...drawer().querySelectorAll<HTMLElement>('section.records pre')];
        expect(pres.map((p) => p.textContent), `${b.id} #${i}`).toEqual([lineAt(text, parts[want]!)]);
        cleanup();
      });
    }
  });

  it('[6.16] each control shows and hides that record\'s source line, equal to lineAt', async () => {
    const call = loadLog(incident.text, incident.fileLabel).events[momentIndex()] as ToolCallEvent;
    renderAt(incident.text, incident.fileLabel, momentIndex());
    const show = screen.getByRole('button', { name: 'Show line of the call' });
    expect(show.getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(show);
    const section = drawer().querySelector<HTMLElement>('section.records')!;
    expect([...section.querySelectorAll('pre')].map((p) => p.textContent)).toContain(lineAt(incident.text, call.source));
    await userEvent.click(screen.getByRole('button', { name: 'Hide line of the call' }));
    expect(section.querySelectorAll('pre')).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Hide line of update 1' }));
    expect(section.querySelectorAll('pre')).toHaveLength(0);
  });

  it('[6.16] a call with no folded records shows the Source record block as before', () => {
    const text = `${JSON.stringify({ id: 'a', timestamp: '2026-01-01T00:00:00.000Z', payload: { type: 'tool_call', toolCallId: 'c1', toolName: 'fs_read', args: { path: 'a.txt' } } })}\n`;
    renderAt(text, 's.jsonl', 0);
    expect(drawer().querySelector('section.records')).toBeNull();
    expect(drawer().querySelector('section.raw')).not.toBeNull();
  });

  it('[10.12] "Go to it" still lands on the call, and the Marker carries the moment tag', async () => {
    renderApp();
    await userEvent.selectOptions(screen.getByLabelText('Sample'), incident.id);
    await waitFor(() => expect(document.getElementById('summary-heading')!.textContent).toBe(incident.fileLabel));
    await userEvent.click(screen.getByRole('button', { name: 'Go to it' }));
    expect(document.getElementById('drawer-heading')!.getAttribute('data-event-order')).toBe(String(momentIndex()));
    expect(drawer().querySelector('section.records')).not.toBeNull();
  });

  it('[6.14] hostile text in a later record stays text', () => {
    const line = (n: number, extra: Record<string, unknown>) =>
      JSON.stringify({ id: `i${n}`, timestamp: `2026-01-01T00:00:0${n}.000Z`, payload: { type: 'tool_call', toolCallId: 'c1', toolName: 'fs_write', args: {}, ...extra } });
    const hostile = '<img src=x onerror=alert(1)>';
    renderAt([line(1, {}), line(2, { args: { path: hostile } })].join('\n'), 's.jsonl', 0);
    expect(drawer().querySelector('img')).toBeNull();
    expect(drawer().textContent).toContain(hostile);
  });
});

describe('[6.20] argumentsRecord', () => {
  const rec = (input: unknown) => ({ type: 'sessionUpdate', data: { update: { rawInput: input } } });
  const call = (inputs: unknown[]) => ({ raw: rec(inputs[0]), data: { updates: inputs.slice(1).map((i) => ({ raw: rec(i) })) } });
  it('picks the last non-empty input, else the first record', () => {
    expect(argumentsRecord(call([{}, { a: 1 }]))).toBe(1);
    expect(argumentsRecord(call([{ a: 1 }, { b: 2 }, {}]))).toBe(1);
    expect(argumentsRecord(call([{}, {}, {}]))).toBe(0);
    expect(argumentsRecord(call([{ a: 1 }]))).toBe(0);
    expect(argumentsRecord({ raw: 5, data: { updates: [{ raw: null }, { raw: { data: 3 } }, { raw: rec('x') }, { raw: rec([1]) }] } })).toBe(0);
  });
  it('always returns an index into the records', () => {
    fc.assert(
      fc.property(fc.array(fc.oneof(fc.constant({}), fc.constant(null), fc.constant('s'), fc.record({ k: fc.integer() })), { minLength: 1, maxLength: 8 }), (inputs) => {
        const c = call(inputs);
        const i = argumentsRecord(c);
        expect(i).toBeGreaterThanOrEqual(0);
        expect(i).toBeLessThan(inputs.length);
      }),
    );
  });
});
