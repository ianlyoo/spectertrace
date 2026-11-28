import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decl, parseRules } from '../support/css-checks';

const css = readFileSync(resolve(process.cwd(), 'src/styles/app.css'), 'utf8');
const narrow = parseRules(css).filter((r) => r.context.some((c) => /^media\b.*max-width\s*:\s*719px/.test(c)));
const rule = (selector: string) => [...narrow].reverse().find((r) => r.selector.split(',').map((x) => x.trim()).includes(selector));

describe('narrow layout, below 720 px (design 5.1)', () => {
  it('[11.7] editors stack and the table rows become cards with the same chips', () => {
    expect(decl(rule('.region-editors .editors')?.body ?? '', 'grid-template-columns')).toMatch(/minmax\(0,\s*1fr\)/);
    expect(decl(rule('.results-table tr')?.body ?? '', 'display')).toBe('grid');
    expect(rule('.results-table tr')?.body).toMatch(/border:/);
    // the chips are not restyled for the card: no narrow rule touches .verdict or .chip
    expect(narrow.some((r) => /\.verdict|\.chip/.test(r.selector))).toBe(false);
    expect(decl(rule('.why-grid')?.body ?? '', 'grid-template-columns')).toMatch(/minmax\(0,\s*1fr\)/);
  });

  it('[11.7, 11.8] nothing is removed: no display:none and no visibility:hidden at the narrow breakpoint', () => {
    for (const r of narrow) expect(r.body, r.selector).not.toMatch(/display\s*:\s*none|visibility\s*:\s*hidden/);
  });

  it('[11.9] touch targets are at least 44 px', () => {
    expect(decl(rule('.target')?.body ?? '', 'min-height')).toBe('44px');
    expect(decl(rule('.target')?.body ?? '', 'min-width')).toBe('44px');
  });

  it('[11.7] the top bar wraps and the tabs take their own row; the purpose stays in the DOM', () => {
    expect(decl(rule('.topbar')?.body ?? '', 'flex-wrap')).toBe('wrap');
    expect(decl(rule('.tabs')?.body ?? '', 'flex')).toMatch(/100%/);
    expect(rule('.purpose')?.body).toMatch(/clip-path/);
  });

  it('[11.7] the file bar is two lines: the facts, then one row of actions, and the settings open under the bar', () => {
    expect(decl(rule('.file-bar-actions')?.body ?? '', 'flex')).toMatch(/100%/);
    expect(decl(rule('.file-bar-actions')?.body ?? '', 'flex-wrap')).toBe('nowrap');
    expect(decl(rule('.log-settings')?.body ?? '', 'position')).toBe('static');
  });

  it('[7.10] the strip is about 36 px and its label and note are visually hidden, not removed', () => {
    expect(decl(rule('.region-strip')?.body ?? '', 'min-height')).toBe('36px');
    expect(rule('.region-strip h2')?.body).toMatch(/clip-path/);
    expect(decl(rule('.strip-cell')?.body ?? '', 'height')).toBe('28px');
  });
});
