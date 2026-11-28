// Task 37: plain words (6.19).
import { cleanup } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { loadLog } from '../src/core';
import type { Event } from '../src/core';
import { explainEvent } from '../src/session/describe';
import { readFixture } from './support/fixture';
import { renderAt } from './support/render';

afterEach(cleanup);
const hook = (hookName: string | null): Event =>
  ({ order: 0, time: { known: false }, source: { label: 'x', unit: 'line', position: 1 }, origin: 'session-jsonl', raw: {}, kind: 'hook_run', actor: 'hook', data: { hookName, status: null, actionType: null, hookId: null, operationId: null } }) as Event;

describe('words', () => {
  it('[6.19] a hook run reads "Hook fired: <name>", with the colon of the name kept, and a missing name is said', () => {
    expect(explainEvent(hook('New adapter: contract test, fixture, registration'))).toBe('Hook fired: New adapter: contract test, fixture, registration.');
    expect(explainEvent(hook(null))).toBe('Hook fired: no recorded name.');
    for (const e of [hook('a'), hook(null)]) expect(explainEvent(e)).not.toMatch(/ran the hook/);
  });

  it('[6.19] the Drawer sentence for the hook run of the ACP tour is "Hook fired: ..."', () => {
    const text = readFixture('acp-tour.jsonl');
    const at = loadLog(text, 'acp-tour.jsonl').events.findIndex((e) => e.kind === 'hook_run');
    expect(at).toBeGreaterThanOrEqual(0);
    renderAt(text, 'acp-tour.jsonl', at);
    expect(document.querySelector('.explain')!.textContent).toMatch(/^Hook fired: /);
  });

  it('[6.19] no "name source:" text sits beside a tool name, and the details hold the source for three kinds of name', () => {
    const cases: [string, string, Event['kind'], string][] = [
      ['session-tour.jsonl', 'session-tour.jsonl', 'tool_call', 'ide-tool-name'],
      ['acp-tour.jsonl', 'acp-tour.jsonl', 'permission_request', 'ide-tool-id'],
      ['acp-tour.jsonl', 'acp-tour.jsonl', 'tool_call', 'acp-title'],
    ];
    for (const [file, label, kind, source] of cases) {
      const text = readFixture(file);
      const at = loadLog(text, label).events.findIndex((e) => e.kind === kind && (e.kind !== 'permission_request' || e.data.tool !== null));
      expect(at, `${file} ${kind}`).toBeGreaterThanOrEqual(0);
      renderAt(text, label, at);
      expect(document.querySelector('.drawer')!.textContent).not.toContain('name source:');
      expect(document.querySelector('details.event-details')!.textContent).toContain(source);
      cleanup();
    }
  });
});
