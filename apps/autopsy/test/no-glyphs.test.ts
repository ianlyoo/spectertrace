import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : /\.(tsx?|css|html)$/.test(n) ? [p] : [];
  });
// Arrows, control pictures, geometric shapes, dingbats and emoji. Icons are SVG; text glyphs are banned.
const PICTOGRAPH = /[\u2190-\u21FF\u2400-\u243F\u25A0-\u25FF\u2600-\u27BF\u{1F000}-\u{1FAFF}]|\p{Extended_Pictographic}/u;

describe('source characters', () => {
  it('[10.9] no emoji, arrow or shape glyph appears in src/', () => {
    const bad: string[] = [];
    for (const f of walk(join(process.cwd(), 'src'))) {
      if (PICTOGRAPH.test(readFileSync(f, 'utf8'))) bad.push(f.slice(process.cwd().length));
    }
    expect(bad).toEqual([]);
  });
  it('[10.9] the check finds a glyph and ignores plain punctuation', () => {
    for (const g of ['\u25B2', '\u25CF', '\u2715', '\u2423', '\u{1F383}']) expect(PICTOGRAPH.test(`x${g}y`)).toBe(true);
    expect(PICTOGRAPH.test('plain text, a dash - and an ellipsis \u2026 and a times sign \u00d7')).toBe(false);
  });
});
