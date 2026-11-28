import { cleanup, within } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { readFixture } from './support/fixture';
import { renderAt } from './support/render';

afterEach(cleanup);
const SESSION = readFixture('session-tour.jsonl');
const ACP = readFixture('acp-tour.jsonl');
const trail = () => document.querySelector<HTMLElement>('[aria-label="Decision trail"]')!;
const rows = () => Array.from(trail().querySelectorAll<HTMLElement>('.trail-row'));

describe('decision trail rows', () => {
  it('[7.3, 11.7] a row has an answer icon and word, the gated tool and the decider as words', () => {
    renderAt(SESSION, 's.jsonl', 5);
    const r = rows()[0]!;
    expect(r.classList.contains('tone-accept')).toBe(true);
    expect(r.querySelector('[data-icon=outcome-accept]')).not.toBeNull();
    expect(r.textContent).toContain('accepted');
    expect(r.textContent).toContain('gates read_file');
    expect(r.textContent).toContain('decider: user');
    expect(r.querySelector('[data-icon=user]')).not.toBeNull();
  });

  it('[11.7] an unresolved request is the violet tone, says unresolved in words and shows the nobody icon', () => {
    renderAt(SESSION, 's.jsonl', 8);
    const unresolved = rows().find((r) => r.textContent!.includes('unresolved, no answer recorded'))!;
    expect(unresolved.classList.contains('tone-nobody')).toBe(true);
    expect(unresolved.querySelector('[data-icon=outcome-nobody]')).not.toBeNull();
    expect(unresolved.querySelector('[data-icon=nobody]')).not.toBeNull();
  });

  it('[11.7] a request whose answer comes later in the log is amber and says pending', () => {
    renderAt(SESSION, 's.jsonl', 4);
    const r = rows()[0]!;
    expect(r.classList.contains('tone-ask')).toBe(true);
    expect(r.textContent).toContain('pending, answered later in the log');
  });

  it('[6.6] an outcome with decider unknown never shows the user or policy icon', () => {
    renderAt(ACP, 'a.jsonl', 7);
    const r = rows()[0]!;
    expect(r.textContent).toContain('decider: unknown');
    expect(r.querySelector('[data-icon=user], [data-icon=policy]')).toBeNull();
    expect(r.querySelector('[data-icon=unknown]')).not.toBeNull();
  });

  it('[8.9] issue rows carry a warning icon and the type as words', () => {
    renderAt(SESSION, 's.jsonl', 0);
    const issues = document.querySelector<HTMLElement>('[aria-label="Issues"]')!;
    const rowsOf = Array.from(issues.querySelectorAll<HTMLElement>('.issue-row'));
    expect(rowsOf.length).toBeGreaterThan(0);
    for (const r of rowsOf) expect(r.querySelector('[data-icon=unrecognized]')).not.toBeNull();
    expect(within(issues).getAllByText('Rejected record').length).toBeGreaterThan(0);
  });
});

describe('layout markup', () => {
  it('[10.4, 13.11] the same regions and controls exist whatever the width: the markup holds both the menu and the controls', () => {
    renderAt(SESSION, 's.jsonl', 0);
    for (const sel of ['.topbar', '.menu-toggle', '.controls', '.timeline-region', '.drawer', 'aside.side', '.segmented']) {
      expect(document.querySelector(sel), sel).not.toBeNull();
    }
  });
});
