import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createTimeline } from '../../src/core';
import type { DivergenceResult, DivergenceRow, Event, Mode, Verdict } from '../../src/core';
import { buildView } from '../../src/model/view';
import type { View } from '../../src/model/view';
import { parseCandidate } from '../../src/rules/candidate';
import { HEADLESS_CAPTION, ResultsTable } from '../../src/ui/ResultsTable';
import { whyButtons } from '../support/dom';
import { INVALID_PRESENT_TEXT } from '../../src/ui/VerdictCell';
import { arbDivergenceRow, arbEventsFor, resultOf } from '../support/arb';
import type { RowSpec } from '../support/arb';

const candA = parseCandidate('A', 'rules:\n  - capability: fs_write\n    effect: ask\n', null);
const candB = parseCandidate('B', '', null);

const effect = (e: 'allow' | 'ask' | 'deny' | 'evaluate' | 'unanswered', extra: Partial<Extract<Verdict, { status: 'effect' }>> = {}): Verdict => ({
  status: 'effect',
  effect: e,
  mode: e === 'unanswered' ? 'headless' : 'interactive',
  ruleEffect: e === 'unanswered' ? 'ask' : e,
  decidedBy: null,
  alsoMatched: [],
  reason: `reason for ${e}`,
  invalidRulesPresent: false,
  unmodelledPresent: false,
  ...extra,
});
const cannot: Verdict = { status: 'cannot-assess', code: 'shell-deferred', reason: 'shell is deferred', invalidRulesPresent: false, unmodelledPresent: false };

const base = fc.sample(arbDivergenceRow(0), 1)[0] as DivergenceRow;
const request = { capability: 'fs_write', path: 'docs/a.md', command: null, workspaceRoot: null, origin: { toolName: 'Replace in File', toolCallId: 'tool-1', eventOrder: null } };
const row = (i: number, a: Verdict, b: Verdict, over: Partial<DivergenceRow> = {}): DivergenceRow => ({
  ...base,
  index: i,
  eventOrder: i,
  source: { label: 'run.jsonl', unit: 'stream-index', position: i + 3 },
  request,
  a,
  b,
  comparable: a.status === 'effect' && b.status === 'effect',
  differs: a.status === 'effect' && b.status === 'effect' && a.effect !== b.effect,
  notComparableReason: null,
  ...over,
});

const spec = (n: number): RowSpec[] => Array.from({ length: n }, (_, i) => ({ toolCallId: `tool-${i}`, toolName: 'Replace in File', path: `f${i}.md` }));
const sessionOf = (events: Event[]) => ({ events, decisions: createTimeline(events).trailAll });
const viewOf = (rows: DivergenceRow[], mode: Mode = 'interactive', events: Event[] = []): View => buildView({ session: sessionOf(events), a: candA, b: candB, result: resultOf(rows), mode });

const THREE = [row(0, effect('allow'), effect('allow')), row(1, effect('ask'), effect('allow')), row(2, effect('deny'), effect('ask'))];

describe('ResultsTable', () => {
  it('[4.2] three columns without recorded data, four with it', () => {
    const { container, rerender } = render(<ResultsTable view={viewOf(THREE)} headless={false} />);
    expect([...container.querySelectorAll('thead th')].map((h) => h.textContent)).toEqual(['#', 'Request', 'A', 'B']);
    const events = fc.sample(arbEventsFor(spec(3)).filter((e) => e.some((x) => x.kind === 'tool_result')), 1)[0] as Event[];
    const orders = events.filter((e) => e.kind === 'tool_call').map((e) => e.order);
    const withEvents = viewOf(THREE.map((r, i) => ({ ...r, eventOrder: orders[i] as number })), 'interactive', events);
    expect(withEvents.hasRecorded).toBe(true);
    rerender(<ResultsTable view={withEvents} headless={false} />);
    expect([...container.querySelectorAll('thead th')].map((h) => h.textContent)).toEqual(['#', 'Request', 'A', 'B', 'Recorded in the log']);
    expect(container.querySelectorAll('tbody tr[data-row-index]')).toHaveLength(3);
  });

  it('[4.6] every verdict word is told apart by its text', () => {
    const rows = [row(0, effect('allow'), effect('ask')), row(1, effect('deny'), effect('evaluate')), row(2, effect('unanswered'), cannot)];
    const { container } = render(<ResultsTable view={viewOf(rows)} headless={true} />);
    const labels = [...container.querySelectorAll('.verdict-label')].map((e) => e.textContent);
    expect(labels).toEqual(['allow', 'ask', 'deny', 'Kiro decides at run time', 'unanswered', 'Cannot assess']);
    const classes = [...container.querySelectorAll('.verdict')].map((e) => e.className);
    expect(new Set(classes).size).toBe(classes.length);
  });

  it('[4.7] the disclosure reaches the deciding rule and reason by keyboard', async () => {
    const entry = candA.entries[0]!;
    const { ruleKey } = await import('../../src/core');
    const v = effect('ask', { decidedBy: { scope: 'A', key: ruleKey(entry.rule), position: 2 }, reason: 'the rule on line 2 matched' });
    render(<ResultsTable view={viewOf([row(0, v, effect('allow'))])} headless={false} />);
    const user = userEvent.setup();
    const buttons = whyButtons();
    expect(buttons[0]?.getAttribute('aria-expanded')).toBe('false');
    buttons[0]?.focus();
    await user.keyboard('{Enter}');
    expect(buttons[0]?.getAttribute('aria-expanded')).toBe('true');
    const body = document.getElementById(buttons[0]?.getAttribute('aria-controls') ?? '') as HTMLElement;
    expect(body.hidden).toBe(false);
    expect(body.textContent).toContain('Decided by: A line 2');
    expect(body.textContent).toContain('capability: fs_write');
    expect(body.textContent).toContain('the rule on line 2 matched');
    await user.keyboard(' ');
    expect(body.hidden).toBe(true);
  });

  it('[4.11] a differing row has the "differs" badge, a same row does not, and the point carries its own marker instead', () => {
    const { container } = render(<ResultsTable view={viewOf(THREE)} headless={false} />);
    const rows = [...container.querySelectorAll('tbody tr[data-row-index]')];
    expect(rows.map((r) => r.querySelector('.badge')?.textContent ?? null)).toEqual([null, null, 'differs']);
    expect(rows[1]?.textContent).toContain('A and B differ here');
  });

  it('[4.12] the source pointer is text, and no raw record is shown', () => {
    const rows = [row(0, effect('allow'), effect('allow'), { request: { ...request, path: '<img src=x onerror=alert(1)>' } })];
    const { container } = render(<ResultsTable view={viewOf(rows)} headless={false} />);
    expect(container.querySelector('.source-pointer')?.textContent).toBe('stream index 3 of run.jsonl');
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('.request-words')?.textContent).toBe('write to <img src=x onerror=alert(1)>');
    expect(container.querySelector('pre')).toBeNull();
  });

  it('[5.1, 5.3, 5.4, 7.6] the summary sentences, over the counted rows', () => {
    const { container, rerender } = render(<ResultsTable view={viewOf(THREE)} headless={false} />);
    expect(container.querySelector('.headline')?.textContent).toBe('A vs B over the first 2 of 3 recorded requests; later rows are not counted. They differ at request 2.');
    expect(container.querySelector('.counts')?.textContent).toBe('compared 2, differing 1, not comparable 0');
    expect(container.querySelector('.no-point')).toBeNull();
    const same = [row(0, effect('allow'), effect('allow')), row(1, cannot, effect('allow'), { request: null, notComparableReason: 'shell-deferred: shell is deferred' })];
    rerender(<ResultsTable view={viewOf(same)} headless={false} />);
    expect(container.querySelector('.headline')?.textContent).toBe('A vs B over 2 recorded requests: no difference. 1 not comparable.');
    expect(container.querySelector('.no-point')?.textContent).toBe('no point where A and B differ');
    expect(container.querySelector('.reasons')?.textContent).toContain('shell-deferred 1');
    expect(container.querySelector('.not-comparable')?.textContent).toContain('shell-deferred: shell is deferred');
  });

  it('[6.5] the recorded cell style differs from every verdict class', () => {
    const events = fc.sample(arbEventsFor(spec(3)).filter((e) => e.some((x) => x.kind === 'tool_result')), 1)[0] as Event[];
    const orders = events.filter((e) => e.kind === 'tool_call').map((e) => e.order);
    const view = viewOf(THREE.map((r, i) => ({ ...r, eventOrder: orders[i] as number })), 'interactive', events);
    const { container } = render(<ResultsTable view={view} headless={false} />);
    const recorded = [...container.querySelectorAll('.recorded')].map((e) => e.className);
    const verdict = new Set([...container.querySelectorAll('.verdict')].flatMap((e) => [...e.classList]));
    expect(recorded.length).toBeGreaterThan(0);
    for (const c of recorded) for (const name of c.split(' ')) expect(verdict.has(name), name).toBe(false);
    const css = readFileSync(resolve(process.cwd(), 'src/styles/app.css'), 'utf8');
    // The recorded cell is told apart from a verdict by its class names and its plain italic muted style, with no fill or edge.
    expect(css).toMatch(/\.recorded\s*\{[^}]*font-style:\s*italic/);
  });

  it('[6.9, 6.10] with Headless on there is no ask word, unanswered shows its plain reason, and the caption has the wording', () => {
    const rows = [row(0, effect('unanswered'), effect('allow')), row(1, effect('unanswered'), effect('unanswered'))];
    const { container } = render(<ResultsTable view={viewOf(rows, 'headless')} headless={true} />);
    expect(screen.getByText(HEADLESS_CAPTION)).toBeTruthy();
    expect(HEADLESS_CAPTION).toContain('does not run');
    expect(HEADLESS_CAPTION).toContain("neither a rule's deny nor a person's rejection");
    const labels = [...container.querySelectorAll('.verdict-label')].map((e) => e.textContent);
    expect(labels).not.toContain('ask');
    expect(container.textContent).toContain('The call does not run because nobody could answer the prompt.');
    expect(container.querySelector('.verdict-cell')?.textContent).not.toMatch(/denied|blocked|rejected/);
  });

  it('[6.12] with Headless off there is no caption', () => {
    render(<ResultsTable view={viewOf(THREE)} headless={false} />);
    expect(screen.queryByText(HEADLESS_CAPTION)).toBeNull();
  });

  it('[7.4, 7.5] the dimmed rows are readable, there is one "outcome unknown from here" band, and the summary counts nothing of them', () => {
    const { container } = render(<ResultsTable view={viewOf(THREE.concat([row(3, effect('deny'), effect('allow'))]))} headless={false} />);
    expect(container.querySelectorAll('.band')).toHaveLength(1);
    expect(container.querySelector('.band')?.textContent).toBe('Outcome unknown from here: the run would have changed');
    const dimmed = [...container.querySelectorAll('tr.dimmed')];
    expect(dimmed).toHaveLength(2);
    for (const r of dimmed) {
      expect(r.querySelectorAll('.verdict-label')).toHaveLength(2);
      expect(r.textContent).toMatch(/allow|ask|deny/);
    }
    const summary = container.querySelector('.summary')?.textContent ?? '';
    expect(summary).toContain('first 2 of 4');
    expect(summary).not.toContain('differing 2');
    expect(container.querySelector('.point-row .point-text')?.textContent).toBe('A and B differ here');
    // the band comes right after the point row, before the first dimmed row
    const order = [...container.querySelectorAll('tbody tr:not(.why-row)')].map((r) => (r.classList.contains('band-row') ? 'band' : r.classList.contains('point-row') ? 'point' : r.classList.contains('dimmed') ? 'dimmed' : 'row'));
    expect(order).toEqual(['row', 'point', 'band', 'dimmed', 'dimmed']);
  });

  it('[7.4] no band when the point is the last row', () => {
    const { container } = render(<ResultsTable view={viewOf([row(0, effect('allow'), effect('allow')), row(1, effect('ask'), effect('allow'))])} headless={false} />);
    expect(container.querySelector('.band')).toBeNull();
  });

  it('[4.15] zero rows: the message once (the summary), a table with no rows and no point', () => {
    const { container } = render(<ResultsTable view={viewOf([])} headless={false} />);
    expect(container.querySelector('.no-requests')).toBeNull();
    expect(container.textContent?.split('No recorded requests in this session.').length).toBe(2);
    expect(container.querySelectorAll('tbody tr')).toHaveLength(0);
    expect(container.querySelector('.point-text, .band')).toBeNull();
  });

  it('[3.5, 3.7] a cell made with an invalid rule present says so', () => {
    const flagged = effect('allow', { invalidRulesPresent: true });
    const { container } = render(<ResultsTable view={viewOf([row(0, flagged, effect('allow'))])} headless={false} />);
    expect(container.querySelector('.verdict-cell .flag')?.textContent).toContain(INVALID_PRESENT_TEXT);
  });

  it('[11.7] the card markup carries the same cells, the same point text and the same dimming, with explicit roles', () => {
    const { container } = render(<ResultsTable view={viewOf(THREE)} headless={false} />);
    expect(container.querySelector('table')?.getAttribute('role')).toBe('table');
    expect(container.querySelectorAll('thead th[role="columnheader"]')).toHaveLength(4);
    const rows = [...container.querySelectorAll('tbody tr[data-row-index]')];
    for (const r of rows) {
      expect(r.getAttribute('role')).toBe('row');
      expect(r.querySelector('th[role="rowheader"]')).not.toBeNull();
      expect(r.querySelectorAll('td[role="cell"]')).toHaveLength(3);
      // each cell names its column in text, which the narrow layout shows
      expect([...r.querySelectorAll('.cell-label')].map((l) => l.textContent)).toEqual([`Request ${Number((r as HTMLElement).dataset['rowIndex']) + 1}`, 'A', 'B']);
    }
    expect(rows[2]?.getAttribute('data-dimmed')).toBe('true');
    expect(rows[1]?.getAttribute('data-point')).toBe('true');
  });

  it('[11.9] rows are focusable by script and not in the tab order; the controls are reachable by Tab', async () => {
    const { container } = render(<ResultsTable view={viewOf(THREE)} headless={false} />);
    for (const r of container.querySelectorAll('tbody tr[data-row-index]')) expect((r as HTMLElement).tabIndex).toBe(-1);
    const user = userEvent.setup();
    for (let i = 0; i < 6; i += 1) {
      await user.tab();
      expect((document.activeElement as HTMLElement).getAttribute('aria-controls')).toMatch(/^why-/);
    }
    (container.querySelector('#row-1') as HTMLElement).focus();
    expect(document.activeElement?.id).toBe('row-1');
  });

  it('[11.10] the summary is a polite live region that is replaced by the new sentence', () => {
    const { container, rerender } = render(<ResultsTable view={viewOf(THREE)} headless={false} />);
    const live = container.querySelector('[role="status"]') as HTMLElement;
    expect(live.getAttribute('aria-live')).toBe('polite');
    const before = live.textContent;
    rerender(<ResultsTable view={viewOf([])} headless={false} />);
    expect(container.querySelector('[role="status"]')).toBe(live);
    expect(live.textContent).not.toBe(before);
  });

  it('[5.7] the dimmed part contributes no count to the page text', () => {
    const rows: DivergenceRow[] = [row(0, effect('ask'), effect('allow')), ...Array.from({ length: 5 }, (_, i) => row(i + 1, effect('deny'), effect('allow')))];
    const { container } = render(<ResultsTable view={viewOf(rows)} headless={false} />);
    expect(container.querySelector('.counts')?.textContent).toBe('compared 1, differing 1, not comparable 0');
    expect(within(container.querySelector('.summary') as HTMLElement).queryByText(/differing 6/)).toBeNull();
  });
});

describe('chips and the explanation row (design 5.1)', () => {
  it('[4.7, 11.15] a verdict cell is one chip with an icon and a word, and the chip is the disclosure button', async () => {
    const { container } = render(<ResultsTable view={viewOf(THREE)} headless={false} />);
    const chips = whyButtons();
    expect(chips).toHaveLength(6);
    for (const chip of chips) {
      expect(chip.tagName).toBe('BUTTON');
      expect(chip.querySelector('svg.icon')).not.toBeNull();
      expect(chip.querySelector('.verdict-label')?.textContent?.length).toBeGreaterThan(0);
      expect(chip.getAttribute('aria-expanded')).toBe('false');
    }
    // one chip for each cell: no separate "why" button
    expect([...container.querySelectorAll('button')].some((b) => b.textContent === 'why')).toBe(false);
    await userEvent.click(chips[2] as HTMLElement);
    expect(chips[2]?.getAttribute('aria-expanded')).toBe('true');
    expect(chips[3]?.getAttribute('aria-expanded')).toBe('false');
  });

  it('[4.7] the explanation opens as a full-width row under the request, and closing it hides the row', async () => {
    const { container } = render(<ResultsTable view={viewOf(THREE)} headless={false} />);
    const first = container.querySelector('#row-0') as HTMLElement;
    const why = first.nextElementSibling as HTMLElement;
    expect(why.classList.contains('why-row')).toBe(true);
    expect(why.hidden).toBe(true);
    expect(why.querySelector('td')?.getAttribute('colspan')).toBe('4');
    const chip = first.querySelector('button.verdict') as HTMLElement;
    await userEvent.click(chip);
    expect(why.hidden).toBe(false);
    expect(why.querySelector(`#${chip.getAttribute('aria-controls')}`)?.hasAttribute('hidden')).toBe(false);
    await userEvent.click(chip);
    expect(why.hidden).toBe(true);
  });

  it('[7.2] exactly one row has the point tag, and it is the point row', () => {
    const { container } = render(<ResultsTable view={viewOf(THREE)} headless={false} />);
    const tags = container.querySelectorAll('.point-text');
    expect(tags).toHaveLength(1);
    expect(tags[0]?.closest('tr')?.getAttribute('data-point')).toBe('true');
    expect(tags[0]?.textContent).toBe('A and B differ here');
  });

  it('[4.3] the request cell splits the verb from the path and keeps the words whole', () => {
    const { container } = render(<ResultsTable view={viewOf(THREE)} headless={false} />);
    const words = container.querySelector('.request-words') as HTMLElement;
    expect(words.querySelector('.request-verb')?.textContent).toBe('write to ');
    expect(words.querySelector('.request-path')?.textContent).toMatch(/\.md$/);
    expect(words.textContent).toBe(`${words.querySelector('.request-verb')?.textContent}${words.querySelector('.request-path')?.textContent}`);
  });
});

describe('ResultRow memoisation', () => {
  it('[3.2] an unchanged row view is not rendered again', () => {
    const first = viewOf(THREE);
    const { container, rerender } = render(<ResultsTable view={first} headless={false} />);
    const before = container.querySelector('#row-0');
    const again = buildView({ session: sessionOf([]), a: candA, b: candB, result: resultOf(THREE), mode: 'interactive', previous: first });
    rerender(<ResultsTable view={again} headless={false} />);
    expect(container.querySelector('#row-0')).toBe(before);
    expect(again.rows[0]).toBe(first.rows[0]);
  });
});
