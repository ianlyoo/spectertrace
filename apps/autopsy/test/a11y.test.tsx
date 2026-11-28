// Accessibility and layout tests (task 18.1).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, screen, waitFor } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { readFixture } from './support/fixture';
import { fileOf, renderApp, renderAt, renderLoaded } from './support/render';

afterEach(cleanup);

const SESSION = readFixture('session-tour.jsonl');
const ACP = readFixture('acp-tour.jsonl');

function nameOf(el: Element): string {
  const aria = el.getAttribute('aria-label');
  if (aria && aria.trim()) return aria.trim();
  const by = el.getAttribute('aria-labelledby');
  if (by) {
    const t = by.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ').trim();
    if (t) return t;
  }
  const id = el.getAttribute('id');
  const label = (id ? document.querySelector(`label[for="${id}"]`) : null) ?? el.closest('label');
  if (label && label.textContent!.trim()) return label.textContent!.trim();
  const text = el.textContent?.trim();
  if (text) return text;
  return (el.getAttribute('title') ?? '').trim();
}

const CONTROLS = 'button, a[href], input, select, textarea, [role=option], [role=listbox]';
const names = () => Array.from(document.querySelectorAll(CONTROLS)).map((el) => `${el.tagName.toLowerCase()}:${nameOf(el)}`);

describe('names and order', () => {
  it('[11.3] every button, link, input, select, listbox and option has a non-empty accessible name in several states', async () => {
    renderLoaded(SESSION, 's.jsonl');
    await userEvent.keyboard('p');
    for (const el of document.querySelectorAll(CONTROLS)) expect(nameOf(el), el.outerHTML.slice(0, 80)).not.toBe('');
    cleanup();
    renderAt(ACP, 'a.jsonl', 6);
    for (const el of document.querySelectorAll(CONTROLS)) expect(nameOf(el), el.outerHTML.slice(0, 80)).not.toBe('');
    cleanup();
    renderApp();
    for (const el of document.querySelectorAll(CONTROLS)) expect(nameOf(el), el.outerHTML.slice(0, 80)).not.toBe('');
  });

  it('[11.1] no positive tabindex, and Tab visits the controls in DOM order', async () => {
    renderLoaded(SESSION, 's.jsonl');
    for (const el of document.querySelectorAll('[tabindex]')) expect(Number(el.getAttribute('tabindex'))).toBeLessThanOrEqual(0);
    const all = Array.from(document.querySelectorAll('*'));
    const seen: number[] = [];
    for (let i = 0; i < 40; i++) {
      await userEvent.tab();
      const active = document.activeElement!;
      if (active === document.body) break;
      seen.push(all.indexOf(active));
    }
    expect(seen.length).toBeGreaterThan(8);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
  });

  it('[10.2] there is no rule editor, results table or divergence strip', () => {
    renderLoaded(SESSION, 's.jsonl');
    expect(document.querySelector('textarea, table, [role=table], [role=grid]')).toBeNull();
    expect(document.body.textContent!.toLowerCase()).not.toMatch(/divergence|rule editor|results table/);
  });
});

describe('keyboard operation and announcements', () => {
  it('[13.11] jump controls and drawer links work from the keyboard', async () => {
    renderLoaded(SESSION, 's.jsonl');
    const next = screen.getByRole('button', { name: /Next permission request/ });
    next.focus();
    await userEvent.keyboard('{Enter}');
    expect(document.querySelector('.marker.is-cursor')!.getAttribute('data-event-order')).toBe('4');
    const link = Array.from(document.querySelectorAll<HTMLElement>('.drawer .linked button'))[0]!;
    link.focus();
    await userEvent.keyboard(' ');
    await waitFor(() => expect(document.getElementById('drawer-heading')!.getAttribute('data-event-order')).not.toBe('4'));
    expect(document.activeElement).toBe(document.getElementById('drawer-heading'));
  });

  it('[11.5] the live region announces a load and then a cursor move', async () => {
    renderApp();
    await userEvent.upload(document.querySelector('input[type=file]') as HTMLInputElement, fileOf('s.jsonl', SESSION));
    const live = screen.getByTestId('live-region');
    await waitFor(() => expect(live.textContent).toMatch(/^Loaded s\.jsonl: \d+ events, \d+ rejected, \d+ unrecognized, \d+ warnings, \d+ blank lines$/));
    (screen.getByRole('listbox', { name: 'Timeline' }) as HTMLElement).focus();
    await userEvent.keyboard('{ArrowRight}');
    await waitFor(() => expect(live.textContent).toMatch(/^Event 2 of \d+, /));
    expect(live.getAttribute('role')).toBe('status');
  });

  it('[11.7] kind, actor and unresolved state are text on every marker, not colour', () => {
    renderLoaded(SESSION, 's.jsonl');
    for (const m of document.querySelectorAll('.marker')) {
      expect(m.getAttribute('aria-label')).toMatch(/by (user|agent|hook|policy|unknown|nobody)/);
      expect(m.querySelector('.marker-kind')!.textContent).not.toBe('');
    }
    const open = document.querySelector('.marker.is-open')!;
    expect(open.textContent).toContain('open');
    expect(open.getAttribute('aria-label')).toContain('no answer recorded');
  });
});

describe('same controls at every width', () => {
  it('[10.4, 13.11] two renders expose identical controls, and src never reads a viewport width', () => {
    renderLoaded(SESSION, 's.jsonl');
    const first = names();
    cleanup();
    renderLoaded(SESSION, 's.jsonl');
    expect(names()).toEqual(first);
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)]));
    for (const file of walk(join(process.cwd(), 'src')).filter((f) => /\.(ts|tsx)$/.test(f))) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/matchMedia|innerWidth|innerHeight/);
    }
  });
});
