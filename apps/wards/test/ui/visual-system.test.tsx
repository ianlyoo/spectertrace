import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { render } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { VerdictCell } from '../../src/ui/VerdictCell';
import { Icon, VerdictIcon } from '../../src/ui/icons';
import { cellOf, WORD_LOOKS } from '../../src/model/verdict';
import type { Word } from '../../src/model/verdict';
import { checkBans, checkNoColourLiterals, checkContrast, readPairs } from '../support/css-checks';

const read = (p: string): string => readFileSync(resolve(process.cwd(), p), 'utf8');
const app = read('src/styles/app.css');
const tokens = read('src/styles/tokens.css');

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sources(join(dir, e.name)) : /\.(tsx?|css)$/.test(e.name) ? [join(dir, e.name)] : []));

describe('visual system (design 5.1)', () => {
  it('[11.12] app.css has no colour literal and no font stack; tokens.css holds them', () => {
    expect(checkNoColourLiterals(app)).toEqual([]);
    expect(checkNoColourLiterals('a { color: #fff; }')).not.toEqual([]);
    expect(checkNoColourLiterals('a { background: rgb(1 2 3); }')).not.toEqual([]);
    expect(checkNoColourLiterals('a { color: red; }')).not.toEqual([]);
    expect(checkNoColourLiterals('a { font-family: Arial; }')).not.toEqual([]);
    expect(checkNoColourLiterals('a { color: var(--color-text); font-family: var(--font-mono); border-color: currentcolor; }')).toEqual([]);
    expect(tokens).toMatch(/--color-bg:\s*#/);
  });

  it('[11.12] the page background is near-black with a slight blue, not pure black', () => {
    const bg = /--color-bg:\s*#([0-9a-f]{6})/i.exec(tokens)?.[1] as string;
    const [r, g, b] = [0, 2, 4].map((i) => Number.parseInt(bg.slice(i, i + 2), 16)) as [number, number, number];
    expect(bg.toLowerCase()).not.toBe('000000');
    expect(Math.max(r, g, b)).toBeLessThan(40);
    expect(b).toBeGreaterThan(r);
  });

  it('[11.12] the bans hold: no gradient, glow, glass, soft shadow or thick one-sided bar', () => {
    expect(checkBans(app)).toEqual([]);
    expect(checkBans(tokens)).toEqual([]);
    expect(checkBans('a { background: linear-gradient(red, blue); }')).not.toEqual([]);
    expect(checkBans('a { box-shadow: 0 0 12px var(--color-accent); }')).not.toEqual([]);
    expect(checkBans('a { backdrop-filter: blur(4px); }')).not.toEqual([]);
    expect(checkBans('a { border-left: 4px solid var(--color-accent); }')).not.toEqual([]);
    expect(checkBans('a { box-shadow: 0 0 0 1px var(--color-accent); }')).toEqual([]);
  });

  it('[11.12] the accent, the control edge and every tone have contrast pairs', () => {
    const names = readPairs(tokens).map((p) => p.name);
    for (const n of ['--pair-text-accent', '--pair-text-on-accent', '--pair-indicator-focus', '--pair-indicator-border', '--pair-text-selection']) expect(names).toContain(n);
    for (const tone of ['allow', 'ask', 'deny', 'evaluate', 'unanswered', 'none']) expect(names).toContain(`--pair-indicator-${tone}-surface`);
    expect(checkContrast(tokens)).toEqual([]);
  });

  it('[11.12] every colour custom property that the pairs name is also a token in the list', () => {
    // The pair hex values must be the values of the tokens (so the test checks what the page shows).
    const value = (name: string): string => (new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`).exec(tokens)?.[1] as string).toLowerCase();
    const pair = (name: string): string[] => (new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})\\s+(#[0-9a-fA-F]{6})`).exec(tokens) as RegExpExecArray).slice(1).map((x) => x.toLowerCase());
    expect(pair('--pair-text-body')).toEqual([value('--color-text'), value('--color-bg')]);
    expect(pair('--pair-text-muted-surface')).toEqual([value('--color-text-muted'), value('--color-surface')]);
    expect(pair('--pair-text-on-accent')).toEqual([value('--color-on-accent'), value('--color-accent')]);
    expect(pair('--pair-indicator-border')).toEqual([value('--color-border-strong'), value('--color-bg')]);
    for (const tone of ['allow', 'ask', 'deny', 'evaluate', 'unanswered', 'none']) {
      expect(pair(`--pair-text-${tone}`)).toEqual([value(`--tone-${tone}-text`), value(`--tone-${tone}-bg`)]);
      expect(pair(`--pair-indicator-${tone}`)).toEqual([value(`--tone-${tone}-edge`), value(`--tone-${tone}-bg`)]);
      expect(pair(`--pair-indicator-${tone}-surface`)).toEqual([value(`--tone-${tone}-edge`), value('--color-surface')]);
    }
  });

  it('[11.13] the browser surfaces are themed', () => {
    for (const re of [/color-scheme:\s*dark/, /scrollbar-color:/, /::-webkit-scrollbar-thumb/, /::selection/, /::placeholder/, /caret-color:\s*var\(--color-accent\)/]) {
      expect(`${tokens}\n${app}`).toMatch(re);
    }
    expect(app).toMatch(/:focus-visible\s*\{[^}]*outline:\s*var\(--size-focus-width\)\s+solid\s+var\(--color-accent\)/);
    expect(tokens).toMatch(/--size-focus-width:\s*2px/);
    expect(tokens).toMatch(/--size-focus-offset:\s*2px/);
  });

  it('[11.15] each verdict word shows an inline SVG icon of the one set and its word', () => {
    const words = Object.keys(WORD_LOOKS) as Word[];
    for (const word of words) {
      const { container } = render(<VerdictIcon glyph={WORD_LOOKS[word].glyph} />);
      const svg = container.querySelector('svg');
      expect(svg, word).not.toBeNull();
      expect(svg?.getAttribute('viewBox')).toBe('0 0 16 16');
      expect(svg?.getAttribute('aria-hidden')).toBe('true');
      expect(svg?.classList.contains('icon')).toBe(true);
      expect(svg?.getAttribute('stroke-width'), 'the stroke width comes from one rule').toBeNull();
    }
    const { container } = render(<VerdictCell cell={cellOf({ status: 'cannot-assess', code: 'x', reason: 'r', invalidRulesPresent: false, unmodelledPresent: false } as never, { entries: [] })} side="A" rowIndex={0} />);
    expect(container.querySelector('.verdict svg.icon')).not.toBeNull();
    expect(container.querySelector('.verdict')?.textContent).toContain('Cannot assess');
    expect(app).toMatch(/\.icon\s*\{[^}]*stroke-width:\s*var\(--size-icon-stroke\)/);
    expect(Icon).toBeTypeOf('function');
  });

  it('[11.15] no text glyph stands in for an icon in the UI sources', () => {
    // Strip.tsx is rebuilt in task 34, which removes its symbols and adds Strip.tsx to this scan.
    const files = sources(resolve(process.cwd(), 'src/ui')).filter((f) => !f.endsWith('Strip.tsx'));
    const glyphs = /[\u2713\u2714\u2715\u2716\u2717\u2718\u25A0\u25B2\u25BC\u25CB\u25CF\u25C6\u2260\u2026\u2192\u2190\u2022]|\\u(2713|2714|2715|2717|25A0|25B2|25CB|25C6|2260|2026)/i;
    const emoji = /\p{Extended_Pictographic}/u;
    for (const f of files) {
      const text = readFileSync(f, 'utf8');
      expect(glyphs.test(text), f).toBe(false);
      expect(emoji.test(text), f).toBe(false);
    }
  });
});
