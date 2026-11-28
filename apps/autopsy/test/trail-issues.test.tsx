// Tests for the decision trail and the issues list (task 16.2).
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import { lineAt, loadLog } from '../src/core';
import { readFixture } from './support/fixture';
import { arbSession, buildOk } from './support/generators';
import { renderAt, renderLoaded } from './support/render';

afterEach(cleanup);

const SESSION = readFixture('session-tour.jsonl');
const events = loadLog(SESSION, 's.jsonl').events;
const trailPanel = () => document.querySelector<HTMLElement>('section[aria-labelledby="trail-heading"]')!;
const issuesPanel = () => document.querySelector<HTMLElement>('section[aria-labelledby="issues-heading"]')!;
const drawer = () => document.querySelector<HTMLElement>('.drawer')!;
const trailRows = () => Array.from(trailPanel().querySelectorAll<HTMLElement>('.roving-row'));
const issueRows = () => Array.from(issuesPanel().querySelectorAll<HTMLElement>('.roving-row'));
const cursorOrder = () => document.querySelector('.marker.is-cursor')!.getAttribute('data-event-order');
const bad = (n: number) => Array.from({ length: n }, (_, i) => `not json ${i}`).join('\n') + '\n';

describe('decision trail', () => {
  const answered = events.findIndex((e) => e.kind === 'permission_outcome' && e.data.requestOrder === 4);
  it('[7.2, 7.7] pending at the request, answered once the cursor reaches the outcome', () => {
    renderAt(SESSION, 's.jsonl', 4);
    expect(trailRows().length).toBe(1);
    expect(trailRows()[0]!.textContent).toContain('pending');
    expect(trailPanel().textContent).toContain('unresolved 1');
    cleanup();
    renderAt(SESSION, 's.jsonl', answered);
    expect(trailRows()[0]!.textContent).toContain('accepted');
    expect(trailRows()[0]!.textContent).toContain('decider: user');
    expect(trailPanel().textContent).toContain('user 1, policy 0, unknown 0, unresolved 0');
  });

  it('[7.3] a row shows the request, the answer, the gated tool and the decider as text', () => {
    renderAt(SESSION, 's.jsonl', answered);
    const t = trailRows()[0]!.textContent!;
    expect(t).toMatch(/^#4 /);
    expect(t).toContain('gates ');
    expect(t).toContain('decider: user');
  });

  it('[7.4] activating an entry moves the cursor to its request and selects it', async () => {
    renderAt(SESSION, 's.jsonl', 10);
    expect(trailRows().length).toBeGreaterThan(1);
    await userEvent.click(trailRows()[1]!);
    expect(cursorOrder()).toBe(String(trailRows().length > 0 ? 8 : 0));
    expect(document.querySelector('.marker.is-cursor')!.classList.contains('is-selected')).toBe(true);
    expect(document.getElementById('drawer-heading')!.getAttribute('data-event-order')).toBe('8');
  });

  it('[7.5] with no request at or before the cursor the trail says so', () => {
    renderAt(SESSION, 's.jsonl', 0);
    expect(trailPanel().textContent).toContain('No permission request at or before the cursor.');
  });

  it('a cancelled entry reads as cancelled with nobody to answer, not as rejected or policy', () => {
    const acp = readFixture('acp-tour.jsonl').replace('"outcome":"selected","selectedOption":"accept"', '"outcome":"cancelled"');
    const evs = loadLog(acp, 'c.jsonl').events;
    renderAt(acp, 'c.jsonl', evs.length - 1);
    const t = trailRows()[0]!.textContent!;
    expect(t).toContain('cancelled, nobody could answer');
    expect(t).toContain('decider: unknown');
    expect(t).not.toMatch(/polic|reject/i);
  });

  it('P-16 [7.3, 13.7] each rendered trail row shows the decider of its outcome, and none while pending', () => {
    fc.assert(
      fc.property(arbSession, ({ session, timeline, text, label, choice }) => {
        if (session.events.length === 0) return;
        renderAt(text, label, session.events.length - 1, choice);
        const entries = timeline.trailAll.slice(0, 8);
        const rows = trailRows();
        entries.forEach((e, i) => {
          const row = rows[i];
          if (!row) return;
          const want = e.outcome === null ? 'decider: none yet' : `decider: ${e.outcome.data.decider}`;
          expect(row.textContent).toContain(want);
          if (e.outcome?.data.decider === 'unknown') expect(row.textContent).not.toMatch(/decider: (user|policy)/);
        });
        cleanup();
      }),
      { numRuns: 30 },
    );
  });

  it('[4.10] 1,200 trail entries mount only a window of rows and stay keyboard operable', async () => {
    const line = lineAt(SESSION, events[8]!.source)!;
    const text = Array.from({ length: 1200 }, () => line).join('\n') + '\n';
    const { session } = buildOk(text, 'many.jsonl');
    expect(session.events.filter((e) => e.kind === 'permission_request').length).toBe(1200);
    renderAt(text, 'many.jsonl', 1199);
    await waitFor(() => expect(trailRows().length).toBeGreaterThan(3));
    expect(trailRows().length).toBeLessThanOrEqual(Math.ceil(600 / 64) + 2 * 5 + 1);
    trailRows()[0]!.focus();
    await userEvent.keyboard('{End}');
    await waitFor(() => expect(document.activeElement!.id).toBe('trail-1199'));
  });
});

describe('issues list', () => {
  it('[8.5] activating a rejected entry shows its raw text exactly and an unrecognized entry moves the cursor', async () => {
    renderLoaded(SESSION, 's.jsonl');
    const rejected = issueRows().find((r) => r.textContent!.startsWith('Rejected record'))!;
    await userEvent.click(rejected);
    const { session } = buildOk(SESSION, 's.jsonl');
    const issue = session.issues.find((i) => i.type === 'rejected')!;
    expect(document.getElementById('drawer-heading')!.textContent).toBe('Rejected record');
    expect(drawer().querySelector('.issue-view pre')!.textContent).toBe(lineAt(SESSION, issue.source));
    expect(rejected.getAttribute('aria-current')).toBe('true');
    const unrec = issueRows().find((r) => r.textContent!.startsWith('Unrecognized event'))!;
    await userEvent.click(unrec);
    const ev = events.find((e) => e.kind === 'unrecognized')!;
    expect(cursorOrder()).toBe(String(ev.order));
    expect(document.getElementById('drawer-heading')!.getAttribute('data-event-order')).toBe(String(ev.order));
  });

  it('[8.14, 9.2] three blank lines and a single blank line are one entry each, and a blank line shows every line of its range', async () => {
    const one = SESSION.split('\n')[0]!;
    const text = `${one}\n\n\n\n${one}\n\n${one}\n`;
    renderLoaded(text, 'b.jsonl');
    const rows = issueRows().map((r) => r.textContent!);
    expect(rows.filter((r) => r.includes('Lines 2 to 4 (3 blank lines)')).length).toBe(1);
    expect(rows.filter((r) => r.includes('Line 6 (1 blank line)')).length).toBe(1);
    await userEvent.click(issueRows().find((r) => r.textContent!.includes('Lines 2 to 4'))!);
    expect(drawer().querySelectorAll('.issue-view section.raw').length).toBe(3);
    expect(document.getElementById('drawer-heading')!.textContent).toBe('Lines 2 to 4 (3 blank lines)');
  });

  it('[9.2] a whitespace-only file lists its blank entries', () => {
    renderLoaded('\n\n   \n\n', 'w.jsonl');
    expect(issueRows().length).toBeGreaterThan(0);
  });

  it('[8.12] 500 entries are windowed and keyboard traversable', async () => {
    renderLoaded(bad(500), 'many.jsonl');
    await waitFor(() => expect(issueRows().length).toBeGreaterThan(3));
    expect(issueRows().length).toBeLessThanOrEqual(Math.ceil(600 / 64) + 2 * 5 + 1);
    issueRows()[0]!.focus();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    await waitFor(() => expect(document.activeElement!.id).toBe('issues-2'));
    await userEvent.keyboard('{End}');
    await waitFor(() => expect(document.activeElement!.id).toBe('issues-499'));
    await userEvent.keyboard('{Enter}');
    expect(drawer().querySelector('.issue-view pre')!.textContent).toBe('not json 499');
  });

  it('[5.6] Next issue on the toolbar shows the issue view', async () => {
    renderLoaded(bad(3), 'x.jsonl');
    await userEvent.click(screen.getByRole('button', { name: /Next issue/ }));
    expect(document.getElementById('drawer-heading')!.textContent).toBe('Rejected record');
    expect(drawer().querySelector('.issue-view pre')!.textContent).toBe('not json 0');
    await userEvent.keyboard('i');
    expect(drawer().querySelector('.issue-view pre')!.textContent).toBe('not json 1');
    fireEvent.click(within(issuesPanel()).getAllByRole('option')[2]!);
    expect(drawer().querySelector('.issue-view pre')!.textContent).toBe('not json 2');
  });
});
