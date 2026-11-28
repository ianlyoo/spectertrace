import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, render, screen, waitFor } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../../src/app/App';
import { bundledSamples } from '../../src/core';
import { installLayoutStubs } from '../support/guards';
import type { LayoutStubs } from '../support/guards';
import { accessibleName, loaded, tableRows, whyButtons } from '../support/dom';

let stubs: LayoutStubs;
beforeEach(() => {
  stubs = installLayoutStubs(1280);
});
afterEach(() => {
  cleanup();
  stubs.restore();
});

const incident = bundledSamples[0]!;
const CONTROLS = 'button, input, select, textarea, summary, a[href]';

async function openIncident(): Promise<void> {
  render(<App />);
  await userEvent.click(screen.getByRole('button', { name: 'Load the Incident' }));
  await loaded();
  await waitFor(() => expect(tableRows()[1]?.b).toBe('allow'));
}

const controls = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(CONTROLS)];
const nameOf = accessibleName;
const describeControls = (): string[] => controls().map((el) => `${el.tagName.toLowerCase()}:${el.getAttribute('role') ?? el.getAttribute('type') ?? ''}:${nameOf(el)}`);

describe('accessibility', () => {
  it('[11.9] every control, switch and disclosure has a non-empty accessible name', async () => {
    await openIncident();
    await userEvent.click(whyButtons()[0] as HTMLElement);
    const all = controls();
    expect(all.length).toBeGreaterThan(15);
    expect(all.filter((el) => nameOf(el) === '').map((el) => el.outerHTML.slice(0, 80))).toEqual([]);
    expect(screen.getByRole('switch', { name: /Headless/ })).toBeTruthy();
    expect(whyButtons().length).toBe(10);
    for (const why of whyButtons()) expect(why.getAttribute('aria-expanded')).not.toBeNull();
  });

  it('[11.9] Tab visits the loader, the editors, the toggle, the table controls and the strip, in that order', async () => {
    await openIncident();
    (document.activeElement as HTMLElement).blur();
    const order: string[] = [];
    for (let i = 0; i < 300; i += 1) {
      await userEvent.tab();
      const el = document.activeElement as HTMLElement;
      const where = el.closest('.skip-links, .load-area, #editors, #results, #strip');
      const label = where === null ? 'other' : where.id !== '' ? where.id : where.className.split(' ')[0]!;
      if (order[order.length - 1] !== label) order.push(label);
      if (el.closest('#strip') !== null && order[order.length - 1] === 'strip' && i > 10 && el.classList.contains('strip-cell')) break;
    }
    expect(order.filter((o) => o !== 'other')).toEqual(['skip-links', 'load-area', 'editors', 'results', 'strip']);
    // The mode switch is in the results header, after both text areas.
    const all = [...document.querySelectorAll<HTMLElement>('#editors textarea, #results input[role="switch"]')];
    expect(all.map((e) => e.tagName.toLowerCase() + (e.getAttribute('role') ?? ''))).toEqual(['textarea', 'textarea', 'inputswitch']);
  });

  it('[4.13, 11.7] the table exposes column headers, and rows and cells keep their roles for the card layout', async () => {
    await openIncident();
    const table = screen.getByRole('table');
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['#', 'Request', 'A', 'B', 'Recorded in the log']);
    const rows = screen.getAllByRole('row');
    expect(rows.length).toBeGreaterThanOrEqual(6);
    for (const row of table.querySelectorAll('tbody tr.result-row')) {
      expect(row.getAttribute('role')).toBe('row');
      expect(row.querySelector('th')?.getAttribute('role')).toBe('rowheader');
      for (const td of row.querySelectorAll('td')) expect(td.getAttribute('role')).toBe('cell');
    }
  });

  it('[11.10] the verdict, the difference, the point and the dimmed state are conveyed in text', async () => {
    await openIncident();
    for (const row of document.querySelectorAll<HTMLElement>('tr.result-row')) {
      for (const cell of row.querySelectorAll('[data-word]')) expect(cell.textContent?.trim().length).toBeGreaterThan(0);
    }
    const point = document.querySelector('tr.point-row') as HTMLElement;
    expect(point.textContent).toContain('differs');
    expect(point.textContent).toContain('A and B differ here');
    expect(document.querySelector('.band')?.textContent).toBe('Outcome unknown from here: the run would have changed');
    expect(document.querySelectorAll('tr.dimmed')).toHaveLength(3);
    // The strip names the point and the dimmed cells in text as well.
    expect(screen.getByRole('button', { name: /request 2.*differs/ })).toBeTruthy();
    expect(document.querySelector('.strip-note')?.textContent).toContain('Divergence point, request 2');
    expect(document.querySelectorAll('.strip-cell.is-dimmed').length).toBeGreaterThan(0);
    for (const cell of document.querySelectorAll('.strip-cell.is-dimmed')) expect(cell.getAttribute('aria-label')).toContain('outcome unknown from here');
  });

  it('[11.8] the same controls are rendered at 1280 px and at 390 px', async () => {
    await openIncident();
    const wide = describeControls();
    cleanup();
    stubs.width = 390;
    await openIncident();
    expect(describeControls()).toEqual(wide);
    const css = readFileSync(resolve(process.cwd(), 'src/styles/app.css'), 'utf8');
    const narrow = css.slice(css.indexOf('@media (max-width: 719px)'), css.indexOf('/* Text for assistive technology'));
    expect(narrow).not.toMatch(/display:\s*none|visibility:\s*hidden/);
  });

  it('[11.10] the load, the summary and the point are announced in live regions', async () => {
    await openIncident();
    expect(document.querySelector('.session-line .announce')?.getAttribute('role')).toBe('status');
    expect(document.querySelector('.session-line .announce')?.textContent).toBe(`Loaded ${incident.fileLabel}: 5 recorded requests`);
    const summary = document.querySelector('.summary') as HTMLElement;
    expect(summary.getAttribute('role')).toBe('status');
    expect(summary.getAttribute('aria-live')).toBe('polite');
    const mode = document.getElementById('mode-announcement') as HTMLElement;
    expect(mode.getAttribute('role')).toBe('status');
    expect(mode.textContent).toBe('Headless is off. The divergence point is request 2: A and B differ here.');
    await userEvent.click(screen.getByRole('switch', { name: /Headless/ }));
    await waitFor(() => expect(mode.textContent).toMatch(/^Headless is on\./));
  });

  it('[11.2, 13.4] there is no scrubber, cursor, drawer or event navigation', async () => {
    await openIncident();
    for (const role of ['slider', 'dialog', 'scrollbar', 'complementary'] as const) expect(screen.queryAllByRole(role).filter((el) => !el.classList.contains('incident-caption'))).toEqual([]);
    const pattern = /scrubber|cursor|drawer|timeline|next event|previous event|raw record|decision trail/i;
    for (const el of controls()) expect(`${nameOf(el)} ${el.id}`).not.toMatch(pattern);
    for (const h of screen.getAllByRole('heading')) expect(h.textContent).not.toMatch(pattern);
    expect(document.querySelector('[draggable="true"], [role="slider"], [aria-orientation]')).toBeNull();
  });
});
