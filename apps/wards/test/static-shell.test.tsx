import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, within } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { App, STATEMENT } from '../src/app/App';
import { checkContrast, checkFocus, checkMotion, checkNarrow, checkNoRemote, checkRowContainment, checkSticky, contrast, readPairs } from './support/css-checks';

const read = (p: string): string => readFileSync(resolve(process.cwd(), p), 'utf8');
const app = read('src/styles/app.css');
const tokens = read('src/styles/tokens.css');

describe('static CSS', () => {
  it('[11.9] there is a :focus-visible rule, and no outline is removed without a replacement', () => {
    expect(checkFocus(app)).toEqual([]);
    expect(checkFocus('a { outline: none; } :focus-visible { outline: 2px solid red; }')).not.toEqual([]);
    expect(checkFocus('a { color: red; }')).not.toEqual([]);
    expect(checkFocus(':focus-visible { outline: none; }')).not.toEqual([]);
  });

  it('[11.8] motion appears only inside the reduced-motion block', () => {
    expect(checkMotion(app)).toEqual([]);
    expect(checkMotion('a { transition: color 1s; }')).not.toEqual([]);
    expect(checkMotion('@media (min-width: 900px) { a { animation: x 1s; } }')).not.toEqual([]);
    expect(checkMotion('@media (prefers-reduced-motion: no-preference) { a { transition: color 1s; } }')).toEqual([]);
  });

  it('[11.7, 11.8] the stylesheet has the narrow rules, the sticky strip and row containment', () => {
    expect(checkNarrow(app)).toEqual([]);
    expect(checkNarrow('.editors { display: grid; }')).toHaveLength(3);
    expect(checkSticky(app)).toEqual([]);
    expect(checkSticky('.strip { position: static; }')).not.toEqual([]);
    expect(checkRowContainment(app)).toEqual([]);
    expect(checkRowContainment('tr { color: red; }')).not.toEqual([]);
  });

  it('[2.4] no URL of another origin and no @import', () => {
    expect(checkNoRemote(app)).toEqual([]);
    expect(checkNoRemote(tokens)).toEqual([]);
    expect(checkNoRemote("@import url('x.css'); a { background: url(https://example.test/a.png); }")).toHaveLength(2);
    expect(checkNoRemote('a { background: url(//example.test/a.png); }')).not.toEqual([]);
  });

  it('[11.10] every pair in the token list meets WCAG 2.2 AA contrast', () => {
    expect(readPairs(tokens).length).toBeGreaterThan(20);
    expect(checkContrast(tokens)).toEqual([]);
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(checkContrast(':root { --pair-text-x: #777777 #888888; }')).not.toEqual([]);
    expect(checkContrast(':root { --pair-indicator-x: #999999 #ffffff; }')).not.toEqual([]);
    expect(checkContrast(':root { --pair-text-x: #767676 #ffffff; }')).toEqual([]);
  });

  it('[11.10] every tone colour that app.css uses has a pair', () => {
    for (const tone of ['allow', 'ask', 'deny', 'evaluate', 'unanswered', 'none']) {
      const names = readPairs(tokens).map((p) => p.name);
      expect(names).toContain(`--pair-text-${tone}`);
      expect(names).toContain(`--pair-indicator-${tone}`);
    }
  });
});

describe('static shell', () => {
  it('[11.1] the three regions are in the order editors, results, strip', () => {
    const { container } = render(<App />);
    const ids = [...container.querySelectorAll('main > section')].map((s) => s.id);
    expect(ids).toEqual(['editors', 'results', 'strip']);
    for (const id of ids) expect(container.querySelector(`#${id}[aria-labelledby]`)).not.toBeNull();
  });

  it('[11.2] no landmark or heading is named scrubber, cursor or drawer', () => {
    render(<App />);
    expect(screen.queryByRole('region', { name: /scrubber|cursor|drawer|timeline/i })).toBeNull();
    for (const h of screen.getAllByRole('heading')) expect(h.textContent).not.toMatch(/scrubber|cursor|drawer|timeline/i);
  });

  it('[8.1, 8.3] the footer holds the fixed statement and the profile line in one place; skip links reach each region', () => {
    const { container } = render(<App />);
    const footer = within(container.querySelector('footer') as HTMLElement);
    expect(footer.getByText(STATEMENT)).toBeTruthy();
    expect(screen.getAllByText(STATEMENT)).toHaveLength(1);
    expect(container.querySelector('header')?.textContent).not.toContain('does not predict');
    expect(container.querySelector('#profile-line')?.textContent).toMatch(/No Kiro behaviour is recorded|Verdicts follow behaviour recorded/);
    const links = [...container.querySelectorAll<HTMLAnchorElement>('.skip-links a')].map((a) => a.getAttribute('href'));
    expect(links).toEqual(['#editors', '#results', '#strip']);
    expect(container.querySelectorAll('h1')).toHaveLength(1);
  });

  it('[1.13] the empty state names the three ways to load and shows no table or strip', () => {
    const { container } = render(<App />);
    const text = container.querySelector('.empty-state')?.textContent ?? '';
    expect(text).toMatch(/Pick a file/);
    expect(text).toMatch(/drop a file/);
    expect(text).toMatch(/bundled sample/);
    expect(container.querySelector('table')).toBeNull();
    expect((container.querySelector('#strip') as HTMLElement).hidden).toBe(true);
  });
});
