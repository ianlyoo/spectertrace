import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALLOWED_URLS, SAMPLE_CHUNK, checkDist, checkText } from '../../tools/check-dist.mjs';
import { APP_ROOT } from './tree';

const CSP = `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; connect-src 'none'">`;
const page = (body: string): string => `<!doctype html><html><head>${CSP}${body}</head><body></body></html>`;

describe('[2.2, 2.4, 12.1, 12.2, 12.5] the dist scan', () => {
  it('a clean page, script and stylesheet pass, and the namespace strings are allowed', () => {
    expect(checkText('index.html', page('<script type="module" src="./assets/a.js"></script><link rel="stylesheet" href="./assets/a.css">'))).toEqual([]);
    expect(checkText('assets/a.js', `const ns = "${ALLOWED_URLS[2]}";`)).toEqual([]);
    expect(checkText('assets/a.css', 'a { background: url(data:image/png;base64,AAAA); }')).toEqual([]);
  });

  it('each defect is reported', () => {
    expect(checkText('assets/a.js', 'fetch("https://example.test/x")')).toEqual([expect.stringContaining('absolute URL')]);
    expect(checkText('index.html', page('<script src="/assets/a.js"></script>'))).toEqual([expect.stringContaining('not relative')]);
    expect(checkText('index.html', page('<link href="https://example.test/a.css">')).length).toBeGreaterThan(0);
    expect(checkText('assets/a.js', 'import fs from "node:fs"')).toEqual([expect.stringContaining('node:')]);
    expect(checkText('assets/a.js', 'const m = require("x")')).toEqual([expect.stringContaining('require(')]);
    expect(checkText('assets/a.js', 'load("//cdn.example/a.js")')).toEqual([expect.stringContaining('CDN')]);
    expect(checkText('index.html', '<!doctype html><html><head></head></html>')).toEqual([expect.stringContaining('Content-Security-Policy')]);
    expect(checkText('index.html', `<meta http-equiv="Content-Security-Policy" content="default-src *">`)).toEqual([expect.stringContaining('lacks')]);
    expect(checkText('assets/a.css', '@font-face { src: url(/fonts/a.woff2); }')).toEqual([expect.stringContaining('not relative')]);
  });

  it('the lazy sample chunk is exempt from the node: and require( rules only', () => {
    const code = 'x="import fs from \'node:fs\'; require(y)"';
    expect(checkText('assets/real-t45-approval-log-CqyK_ODR.js', code)).toEqual([]);
    expect(checkText('assets/index-CqyK_ODR.js', code).length).toBe(2);
    expect(checkText('assets/real-t45-approval-log-CqyK_ODR.js', 'x="https://example.test/"')).toEqual([expect.stringContaining('absolute URL')]);
    expect(SAMPLE_CHUNK.test('assets/real-t45-approval-log-CqyK_ODR.js')).toBe(true);
  });

  const dist = join(APP_ROOT, 'dist');
  const built = existsSync(join(dist, 'index.html'));
  if (!built) it.skip('the built site passes (skipped: dist/ is missing; run "npm run build -w apps/wards" first)', () => undefined);
  else {
    it('the built site passes', () => {
      const { problems, files } = checkDist(dist);
      expect(problems).toEqual([]);
      expect(files).toBeGreaterThanOrEqual(3);
    });
  }
});
