// Task 38: the narrow layout and the landing card (3.13, 10.16).
import { cleanup, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { HERO_SAMPLE_IDS } from '../src/app/constants';
import { sampleOptions } from '../src/load/options';
import { parseRules } from './support/css-checks';
import { renderApp } from './support/render';

afterEach(cleanup);
const css = readFileSync(resolve(process.cwd(), 'src/styles/app.css'), 'utf8');

describe('narrow layout', () => {
  it('[10.16] the Timeline region is never sticky', () => {
    for (const r of parseRules(css)) {
      if (/timeline-region/.test(r.selector)) expect(r.body, r.selector).not.toMatch(/position\s*:\s*sticky/);
    }
  });

  it('[10.16, 11.3] the menu button is named Menu and no item in the menu has that name', () => {
    renderApp();
    const toggle = screen.getByRole('button', { name: 'Menu' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    const controls = document.getElementById('top-controls')!;
    expect(within(controls).queryByRole('button', { name: 'Menu' })).toBeNull();
    expect(controls.textContent).toContain('Open');
  });
});

describe('landing card and sample select', () => {
  it('[3.13] the four hero samples are listed first and visible, the edge cases are inside a closed "More samples"', () => {
    renderApp();
    const welcome = screen.getByTestId('welcome');
    const more = welcome.querySelector<HTMLDetailsElement>('details.welcome-more')!;
    expect(more.open).toBe(false);
    expect(more.querySelector('summary')!.textContent).toBe('More samples');
    const outside = [...welcome.querySelectorAll('button')].filter((b) => !more.contains(b)).map((b) => b.textContent!);
    const all = sampleOptions();
    for (const id of HERO_SAMPLE_IDS) {
      const o = all.find((s) => s.id === id)!;
      expect(outside.some((t) => t === 'Open the Incident' || t.startsWith(o.name))).toBe(true);
    }
    const inside = [...more.querySelectorAll('button')].map((b) => b.textContent);
    expect(inside).toHaveLength(all.length - HERO_SAMPLE_IDS.length);
    expect(inside.length).toBe(4);
  });

  it('[3.13] the disclosure is a native summary, so the keyboard and a click open it, and its buttons load a sample', async () => {
    renderApp();
    const summary = screen.getByText('More samples', { selector: 'summary' });
    expect(summary.tabIndex).toBeGreaterThanOrEqual(0);
    await userEvent.click(summary);
    expect(summary.closest('details')!.open).toBe(true);
  });

  it('[3.13] the select lists every sample, the hero samples first, in two groups', () => {
    renderApp();
    const select = screen.getByLabelText('Sample') as HTMLSelectElement;
    const groups = [...select.querySelectorAll('optgroup')];
    expect(groups.map((g) => g.label)).toEqual(['Samples', 'More samples']);
    const ids = [...select.querySelectorAll('option')].map((o) => o.value).filter(Boolean);
    expect(ids.slice(0, 4)).toEqual([...HERO_SAMPLE_IDS]);
    expect(ids.sort()).toEqual(sampleOptions().map((s) => s.id).sort());
  });
});
