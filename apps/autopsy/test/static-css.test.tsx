import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { App } from '../src/app/App';
import {
  checkBans,
  checkContrast,
  checkFocus,
  checkFocusRing,
  checkIndependence,
  checkSurfaces,
  checkTokenUse,
  checkMotion,
  checkRawWrap,
  checkTarget,
  contrast,
  readPairs,
} from './support/css-checks';

const read = (p: string): string => readFileSync(resolve(process.cwd(), p), 'utf8');
const app = read('src/styles/app.css');
const tokens = read('src/styles/tokens.css');

describe('static CSS', () => {
  it('[11.2] app.css has a :focus-visible rule and no unreplaced outline removal', () => {
    expect(checkFocus(app)).toEqual([]);
  });
  it('[11.2] check fails on defective CSS', () => {
    expect(checkFocus('a { outline: none; } :focus-visible { outline: 2px solid red; }')).not.toEqual([]);
    expect(checkFocus('a { color: red; }')).not.toEqual([]);
    expect(checkFocus(':focus-visible { outline: none; }')).not.toEqual([]);
    expect(checkFocus('a { outline: none; box-shadow: 0 0 0 2px red; } :focus-visible { outline: 2px solid red; }')).toEqual([]);
  });

  it('[11.8] transition and animation appear only in the reduced-motion block', () => {
    expect(checkMotion(app)).toEqual([]);
  });
  it('[11.8] check fails on motion outside the block and passes inside it', () => {
    expect(checkMotion('a { transition: color 1s; }')).not.toEqual([]);
    expect(checkMotion('@media (min-width: 900px) { a { animation: x 1s; } }')).not.toEqual([]);
    expect(checkMotion('@keyframes x { from { opacity: 0; } }')).not.toEqual([]);
    expect(checkMotion('@media (prefers-reduced-motion: no-preference) { a { transition: color 1s; } }')).toEqual([]);
  });

  it('[10.5] the .target rule has 44 px sizes', () => {
    expect(checkTarget(app, tokens)).toEqual([]);
  });
  it('[10.5] check fails on small or missing target sizes', () => {
    expect(checkTarget('.target { min-width: 40px; min-height: 44px; }')).not.toEqual([]);
    expect(checkTarget('.button { min-width: 44px; min-height: 44px; }')).not.toEqual([]);
    expect(checkTarget('.target { min-width: 44px; min-height: 44px; }')).toEqual([]);
  });

  it('[10.8] the raw view rule wraps', () => {
    expect(checkRawWrap(app)).toEqual([]);
  });
  it('[10.8] check fails when the raw view does not wrap', () => {
    expect(checkRawWrap('.raw-view { white-space: pre; overflow-wrap: anywhere; }')).not.toEqual([]);
    expect(checkRawWrap('.raw-view { white-space: pre-wrap; }')).not.toEqual([]);
  });

  it('[11.6] every token pair reaches its contrast ratio', () => {
    expect(readPairs(tokens).length).toBeGreaterThan(0);
    expect(checkContrast(tokens)).toEqual([]);
  });
  it('[11.6] contrast maths and check fail on weak pairs', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(checkContrast(':root { --pair-text-x: #777777 #888888; }')).not.toEqual([]);
    expect(checkContrast(':root { --pair-indicator-x: #999999 #ffffff; }')).not.toEqual([]);
    expect(checkContrast(':root { --pair-text-x: #767676 #ffffff; }')).toEqual([]);
  });
});

describe('visual system', () => {
  it('[10.9] app.css has no gradient, glow, filter, one-sided bar, colour literal or stray font', () => {
    expect(checkBans(app)).toEqual([]);
  });
  it('[10.9] checkBans fails on each banned pattern', () => {
    expect(checkBans('a { background: linear-gradient(red, blue); }')).not.toEqual([]);
    expect(checkBans('a { background: repeating-linear-gradient(red, blue); }')).not.toEqual([]);
    expect(checkBans('a { box-shadow: 0 0 8px var(--x); }')).not.toEqual([]);
    expect(checkBans('a { box-shadow: inset 0 -4px 0 var(--x), 0 0 6px var(--y); }')).not.toEqual([]);
    expect(checkBans('a { backdrop-filter: blur(2px); }')).not.toEqual([]);
    expect(checkBans('a { filter: blur(2px); }')).not.toEqual([]);
    expect(checkBans('a { border-left: 4px solid var(--x); }')).not.toEqual([]);
    expect(checkBans('a { border-bottom-width: 3px; }')).not.toEqual([]);
    expect(checkBans('a { color: #123456; }')).not.toEqual([]);
    expect(checkBans('a { color: rgb(1, 2, 3); }')).not.toEqual([]);
    expect(checkBans('a { font-family: Georgia; }')).not.toEqual([]);
  });
  it('[10.9] checkBans passes a crisp shadow, a 1px side border, tokens and the font tokens', () => {
    expect(checkBans('a { box-shadow: inset 0 -4px 0 var(--x); border-left: 1px dashed var(--y); font-family: var(--font-mono); color: var(--c); }')).toEqual([]);
  });
  it('[10.9] every var() in app.css is a token that tokens.css defines', () => {
    expect(checkTokenUse(app, tokens)).toEqual([]);
    expect(checkTokenUse('a { color: var(--missing); }', tokens)).toEqual(['unknown token --missing']);
  });
  it('[10.9] no style file mentions wards, and the check fails when one does', () => {
    expect(checkIndependence(app)).toEqual([]);
    expect(checkIndependence(tokens)).toEqual([]);
    expect(checkIndependence('/* copied from apps/wards */')).not.toEqual([]);
  });
  it('[11.2] the focus ring is a 2px accent outline with a 2px offset', () => {
    expect(checkFocusRing(app)).toEqual([]);
    expect(checkFocusRing(':focus-visible { outline: 3px solid var(--color-accent); outline-offset: 2px; }')).not.toEqual([]);
    expect(checkFocusRing(':focus-visible { outline: 2px solid var(--color-text); outline-offset: 2px; }')).not.toEqual([]);
    expect(checkFocusRing(':focus-visible { outline: 2px solid var(--color-accent); outline-offset: 0; }')).not.toEqual([]);
  });
  it('[10.10] selection, caret, scrollbar, placeholder and controls are themed', () => {
    expect(checkSurfaces(app)).toEqual([]);
    expect(checkSurfaces('a { color: red; }').length).toBeGreaterThanOrEqual(5);
  });
  it('[10.9] tokens.css defines one accent and a tone with fill, line and ink for each kind of Marker', () => {
    const names = ['call', 'result', 'ask', 'accept', 'reject', 'nobody', 'hook', 'say', 'unrec'];
    for (const n of names) for (const part of ['fill', 'line', 'ink']) expect(tokens).toContain(`--tone-${n}-${part}:`);
    expect(tokens.match(/--color-accent:/g)?.length).toBe(1);
    expect(tokens).toContain('color-scheme: light');
  });
  it('[10.9] every tone has a text pair and an indicator pair in the contrast list', () => {
    const names = readPairs(tokens).map((p) => p.name);
    for (const n of ['call', 'result', 'ask', 'accept', 'reject', 'nobody', 'hook', 'say', 'unrec']) {
      expect(names).toContain(`--pair-text-tone-${n}`);
      expect(names).toContain(`--pair-indicator-tone-${n}`);
    }
    expect(names).toContain('--pair-indicator-accent');
    expect(names).toContain('--pair-text-on-accent');
  });
  it('[10.9] the root type size scales with the browser setting', () => {
    expect(app).toMatch(/html\s*\{[^}]*font-size:\s*93\.75%/);
  });
});

describe('static shell', () => {
  it('[10.2] [11.1] renders landmarks, one h1 and skip links', () => {
    const { container } = render(<App />);
    expect(container.querySelectorAll('header').length).toBe(1);
    expect(container.querySelectorAll('main').length).toBe(1);
    expect(container.querySelectorAll('nav[aria-label]').length).toBeGreaterThanOrEqual(1);
    expect(container.querySelectorAll('aside[aria-label]').length).toBe(1);
    expect(container.querySelectorAll('h1').length).toBe(1);
    const links = [...container.querySelectorAll<HTMLAnchorElement>('.skip-links a')];
    expect(links.length).toBeGreaterThanOrEqual(4);
    for (const a of links) {
      const id = a.getAttribute('href')!.slice(1);
      expect(container.querySelector(`#${id}`)).not.toBeNull();
    }
  });
  it('[10.2] has no rule editor, results table or divergence strip', () => {
    const { container } = render(<App />);
    expect(container.querySelector('table')).toBeNull();
    expect(container.querySelector('textarea')).toBeNull();
    const text = (container.textContent ?? '').toLowerCase();
    expect(text).not.toMatch(/rule editor|results table|divergence/);
    expect(container.innerHTML.toLowerCase()).not.toMatch(/rule-editor|results-table|divergence/);
  });
});
