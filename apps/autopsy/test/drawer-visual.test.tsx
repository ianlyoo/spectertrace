import { cleanup } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { bundledSamples, lineAt, loadLog } from '../src/core';
import { readFixture } from './support/fixture';
import { renderAt } from './support/render';

afterEach(cleanup);
const SESSION = readFixture('session-tour.jsonl');
const ACP = readFixture('acp-tour.jsonl');
const incident = bundledSamples.find((b) => b.id === 'incident-gitignore')!;
const drawer = () => document.querySelector<HTMLElement>('.drawer')!;
const head = () => drawer().querySelector<HTMLElement>('.drawer-head')!;
const fields = () => {
  const out = new Map<string, string>();
  const dl = drawer().querySelector('dl.fields')!;
  const dts = Array.from(dl.children).filter((c) => c.tagName === 'DT');
  for (const dt of dts) out.set(dt.textContent!, (dt.nextElementSibling as HTMLElement).textContent!);
  return out;
};
const indexOf = (text: string, label: string, kind: string, nth = 0) =>
  loadLog(text, label).events.filter((e) => e.kind === kind)[nth]!.order;

describe('drawer header and fields', () => {
  it('[10.13] a tool call has an icon, its short label as heading, the actor as a word, and labelled values', () => {
    renderAt(SESSION, 's.jsonl', indexOf(SESSION, 's.jsonl', 'tool_call'));
    expect(head().classList.contains('tone-call')).toBe(true);
    expect(head().querySelector('[data-icon=tool-call]')).not.toBeNull();
    expect(head().querySelector('h2')!.textContent).toBe('#3 read notes.txt');
    expect(head().querySelector('.drawer-who')!.textContent).toContain('agent');
    const f = fields();
    expect(f.get('Tool')).toContain('read_file');
    expect(f.get('Target')).toBe('/workspace/project/notes.txt');
    expect(f.get('Time')).toBe('2026-02-01T09:00:04.000Z');
    expect(f.get('Source')).toBe('s.jsonl, line 4');
    expect(f.has('Decider')).toBe(false);
  });

  it('[10.13] the Incident write names its target and tool, and the source is a stream index', () => {
    renderAt(incident.text, incident.fileLabel, 10);
    expect(head().querySelector('h2')!.textContent).toBe('#10 write .gitignore');
    expect(fields().get('Target')).toBe('/workspace/project/.gitignore');
    expect(fields().get('Time')).toBe('time unknown');
    expect(fields().get('Source')).toContain('stream index 13 (0-based)');
  });

  it('[10.13] a permission request shows outcome and decider as words with an icon', () => {
    renderAt(SESSION, 's.jsonl', indexOf(SESSION, 's.jsonl', 'permission_request'));
    const f = fields();
    expect(f.get('Outcome')).toBe('accept');
    expect(f.get('Decider')).toBe('user');
    expect(drawer().querySelector('dl.fields dd.with-icon [data-icon=user]')).not.toBeNull();
    expect(head().querySelector('.drawer-who')!.textContent).toContain('decider: user');
  });

  it('[10.13] an unresolved request says nobody and no answer recorded', () => {
    renderAt(SESSION, 's.jsonl', indexOf(SESSION, 's.jsonl', 'permission_request', 1));
    expect(fields().get('Outcome')).toBe('no answer recorded');
    expect(fields().get('Decider')).toContain('nobody');
    expect(drawer().querySelector('dl.fields dd.with-icon [data-icon=nobody]')).not.toBeNull();
  });

  it('[6.6] an unknown decider reads unknown in the header, the fields and the block, never user or policy', () => {
    renderAt(ACP, 'a.jsonl', indexOf(ACP, 'a.jsonl', 'permission_outcome'));
    expect(fields().get('Decider')).toBe('unknown');
    expect(head().querySelector('.drawer-who')!.textContent).toContain('decider: unknown');
    expect(drawer().querySelector('.decider')!.textContent).not.toMatch(/\b(user|policy)\b/i);
  });

  it('[10.13] an unrecognized record shows its type and no actor', () => {
    renderAt(SESSION, 's.jsonl', indexOf(SESSION, 's.jsonl', 'unrecognized'));
    expect(head().classList.contains('tone-unrec')).toBe(true);
    expect(head().querySelector('.drawer-who')).toBeNull();
    expect(fields().get('Record type')).toBeTruthy();
  });
});

describe('source record block', () => {
  it('[6.3, 10.13] the block text equals the line, keys and values have classes, and a copy button is there', () => {
    const i = indexOf(SESSION, 's.jsonl', 'tool_call');
    const events = loadLog(SESSION, 's.jsonl').events;
    renderAt(SESSION, 's.jsonl', i);
    const block = drawer().querySelector<HTMLElement>('section.raw pre.source-block')!;
    expect(block.textContent).toBe(lineAt(SESSION, events[i]!.source));
    expect(block.querySelectorAll('.tok-key').length).toBeGreaterThan(0);
    expect(block.querySelectorAll('.tok-string, .tok-number').length).toBeGreaterThan(0);
    expect(drawer().querySelector('section.raw button.copy-button')!.getAttribute('aria-label')).toBe('Copy source record');
  });
});
