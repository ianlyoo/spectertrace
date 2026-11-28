// Dist scan (task 19.2, design layer 4). Runs against `dist/` after `npm run build`; skips with a message when it is missing.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

import { REPO_URL } from '../../src/app/constants';
const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist');

/** Namespace strings that Preact writes into its bundle. They are identifiers, not requests. */
export const ALLOWED_URLS = ['http://www.w3.org/1999/xhtml', 'http://www.w3.org/2000/svg', 'http://www.w3.org/1998/Math/MathML'];

/** The one outbound link: the "Source" anchor in the top bar. A link the user follows, never a request the app makes. */
export const LINK_URLS = [REPO_URL];

const j = (...p: string[]) => p.join('');
const CDN = /(?:\bcdn\.|unpkg\.com|jsdelivr|cdnjs|googleapis\.com|gstatic\.com)/i;

/** Findings for one built file. `kind` says which file type, so html rules apply only to html. */
export function scanDistText(name: string, text: string, kind: 'html' | 'js' | 'css'): string[] {
  const found: string[] = [];
  for (const m of text.matchAll(/https?:\/\/[^\s"'`)\\<>]+/gi)) {
    if (!ALLOWED_URLS.includes(m[0]) && !LINK_URLS.includes(m[0])) found.push(`${name}: absolute URL`);
  }
  if (CDN.test(text)) found.push(`${name}: CDN reference`);
  if (/["'`]node:[a-z_/]+["'`]/.test(text)) found.push(`${name}: node: specifier`);
  if (/\brequire\s*\(/.test(text)) found.push(`${name}: require(`);
  if (kind === 'html' || kind === 'css') {
    for (const m of text.matchAll(/\b(?:src|href)\s*=\s*["'](\/[^"']*)["']/g)) found.push(`${name}: root-relative ${m[0].slice(0, 20)}`);
    if (kind === 'css') for (const m of text.matchAll(/url\(\s*["']?\/(?!\/)/g)) found.push(`${name}: root-relative url() ${m[0]}`);
  }
  if (kind === 'html' && !/http-equiv=["']Content-Security-Policy["']/i.test(text)) found.push(`${name}: no Content-Security-Policy meta tag`);
  return found;
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

describe('dist scan checker (teeth)', () => {
  it('flags absolute URLs, CDN hosts, node: specifiers, require, root-relative references and a missing CSP', () => {
    expect(scanDistText('a.js', 'fetch("https://example.org/x")', 'js').length).toBeGreaterThan(0);
    expect(scanDistText('a.js', 'x="http://www.w3.org/2000/svg"', 'js')).toEqual([]);
    expect(scanDistText('a.js', j('import "node', ':fs"'), 'js').length).toBeGreaterThan(0);
    expect(scanDistText('a.js', j('req', 'uire("x")'), 'js').length).toBeGreaterThan(0);
    expect(scanDistText('a.js', j('"//cdn', '.example/x.js"'), 'js').length).toBeGreaterThan(0);
    expect(scanDistText('index.html', '<script src="/assets/a.js"></script>', 'html').length).toBeGreaterThan(1);
    expect(scanDistText('a.css', 'a{background:url(/img.png)}', 'css').length).toBeGreaterThan(0);
    const ok = '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'"><script src="./assets/a.js"></script>';
    expect(scanDistText('index.html', ok, 'html')).toEqual([]);
  });
});

describe.skipIf(!existsSync(DIST))('built site', () => {
  const files = existsSync(DIST) ? walk(DIST) : [];
  it('[2.2, 2.4, 12.2, 12.6] no absolute URL, CDN, root-relative reference, node: specifier or require, and a CSP meta tag is present', () => {
    expect(files.length).toBeGreaterThan(0);
    const findings = files.flatMap((f) => {
      const kind = f.endsWith('.html') ? 'html' : f.endsWith('.css') ? 'css' : 'js';
      return scanDistText(f.slice(DIST.length + 1), readFileSync(f, 'utf8'), kind);
    });
    expect(findings).toEqual([]);
  });

  it('[12.2] the page references its assets relatively', () => {
    const html = readFileSync(join(DIST, 'index.html'), 'utf8');
    expect(html).toMatch(/src="\.\/assets\//);
  });

  it('records the built size: the app bundle stays under 60 KB gzipped', () => {
    const main = files.filter((f) => /\/assets\/index-[^/]*\.js$/.test(f));
    expect(main.length).toBe(1);
    const gz = gzipSync(readFileSync(main[0]!)).length;
    expect(gz).toBeLessThan(60_000);
  });
});
