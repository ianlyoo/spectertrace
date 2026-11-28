// Approval log and contextual hook runs (replay-core 13, 5.10; task 47): decider words, format names, hook label and fields.
import { cleanup } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { loadLog } from '../src/core';
import { FORMAT_NAME } from '../src/components/SessionSummary';
import { DECIDER_EXPLANATION, describeDecider } from '../src/session/deciders';
import { buildLabelIndex, shortLabel } from '../src/session/labels';
import { renderAt } from './support/render';

afterEach(cleanup);

const APPROVAL = [
  '{"type":"submitted","itemId":"R-1","at":"2026-01-01T09:00:00Z","requestedBy":"build-bot","action":"write","target":"/workspace/project/docs/a.md"}',
  '{"type":"review_requested","itemId":"R-1","at":"2026-01-01T09:00:05Z","reviewer":"reviewer-1"}',
  '{"type":"decided","itemId":"R-1","at":"2026-01-01T09:04:00Z","reviewer":"reviewer-1","decision":"no_answer"}',
  '',
].join('\n');

const HOOK =
  '{"id":"00000000-0000-4000-8000-000000000004","timestamp":"2026-01-01T10:00:02.101Z","payload":{"type":"ContextualHookInvoked","hookId":"/workspace/project/.kiro/hooks/example-hook.json#hook-0","operationId":"op-0001","name":"Example hook: contract test","hookActionType":"askAgent","status":"completed"}}\n';

const drawer = () => document.querySelector<HTMLElement>('.drawer')!;

describe('approval log', () => {
  it('[replay-core 13] has plain-words decider sentences and a format name', () => {
    expect(DECIDER_EXPLANATION['approval-no-answer']).toMatch(/nobody answered/);
    expect(DECIDER_EXPLANATION['approval-reviewer-recorded']).toMatch(/names the reviewer/);
    expect(describeDecider('unknown', 'approval-no-answer')).toMatch(/^unknown\. /);
    expect(FORMAT_NAME['approval-log']).toBe('Approval log');
  });

  it('[replay-core 13.3] loads as an approval log and the drawer explains the unanswered review', () => {
    const loaded = loadLog(APPROVAL, 'approvals.jsonl');
    expect(loaded.format).toBe('approval-log');
    const idx = loaded.events.findIndex((e) => e.kind === 'permission_outcome');
    renderAt(APPROVAL, 'approvals.jsonl', idx);
    expect(drawer().textContent).toContain(DECIDER_EXPLANATION['approval-no-answer']);
    expect(drawer().textContent).toContain('approvals.jsonl, line 3');
  });
});

describe('contextual hook run', () => {
  it('[10.11, 6.1] the chip label is the hook name up to its first colon (cut to 18 characters) and the drawer lists name, action type and status', () => {
    const events = loadLog(HOOK, 'hook.jsonl').events;
    const i = events.findIndex((e) => e.kind === 'hook_run');
    expect(i).toBeGreaterThanOrEqual(0);
    const label = shortLabel(events[i]!, buildLabelIndex(events));
    expect(Array.from(label).length).toBeLessThanOrEqual(18);
    expect(label).toBe('Example hook');
    renderAt(HOOK, 'hook.jsonl', i);
    const facts = drawer().querySelector('.facts')!.textContent!;
    expect(facts).toContain('Example hook: contract test');
    expect(facts).toContain('askAgent');
    expect(facts).toContain('completed');
  });
});
