import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { App } from '../src/app/App';
import {
  checkContrast,
  checkFocus,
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
