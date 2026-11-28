// Approval log (replay-core 13, 5.10): decider words, format names, hook label and fields.
import { cleanup } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { loadLog } from '../src/core';
import { FORMAT_NAME } from '../src/components/SessionSummary';
import { DECIDER_EXPLANATION, describeDecider } from '../src/session/deciders';
import { renderAt } from './support/render';

afterEach(cleanup);

const APPROVAL = [
  '{"type":"submitted","itemId":"R-1","at":"2026-01-01T09:00:00Z","requestedBy":"build-bot","action":"write","target":"/workspace/project/docs/a.md"}',
  '{"type":"review_requested","itemId":"R-1","at":"2026-01-01T09:00:05Z","reviewer":"reviewer-1"}',
  '{"type":"decided","itemId":"R-1","at":"2026-01-01T09:04:00Z","reviewer":"reviewer-1","decision":"no_answer"}',
  '',
].join('\n');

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
