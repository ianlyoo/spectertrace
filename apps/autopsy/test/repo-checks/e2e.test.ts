// Repo checks for the browser smoke test (task 21.1, 13.12, 13.13).
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import vitestConfig from '../../vitest.config';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p: string): string => readFileSync(join(APP, p), 'utf8');

/** Tracked paths under the given prefixes (relative to the app). */
export function trackedUnder(prefixes: string[], tracked: string[]): string[] {
  return tracked.filter((f) => prefixes.some((p) => f === p || f.startsWith(`${p}/`)));
}

describe('smoke test wiring', () => {
  it('[13.12] test-results and playwright-report are not tracked and are git-ignored', () => {
    const r = spawnSync('git', ['ls-files', '--', '.'], { cwd: APP, encoding: 'utf8' });
    expect(r.status).toBe(0);
    expect(trackedUnder(['test-results', 'playwright-report'], r.stdout.split('\n'))).toEqual([]);
    const ignore = read('.gitignore');
    expect(ignore).toMatch(/^test-results\/$/m);
    expect(ignore).toMatch(/^playwright-report\/$/m);
  });

  it('the checker finds a tracked screenshot', () => {
    expect(trackedUnder(['test-results'], ['src/a.ts', 'test-results/screens/a.png'])).toEqual(['test-results/screens/a.png']);
    expect(trackedUnder(['test-results'], ['test-results-not/a.png'])).toEqual([]);
  });

  it('[13.13] npm test never runs Playwright, and vitest never matches e2e/', () => {
    const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    expect(pkg.scripts.test).not.toMatch(/playwright/);
    expect(pkg.scripts['e2e:smoke']).toMatch(/playwright test/);
    const include = (vitestConfig as { test?: { include?: string[] } }).test?.include ?? [];
    expect(include.every((g) => g.startsWith('test/'))).toBe(true);
  });

  it('[12.2] the smoke server binds to 127.0.0.1 and serves only the sub-path', () => {
    const serve = read('e2e/serve.mjs');
    expect(serve).toContain("'127.0.0.1'");
    expect(serve).toContain('/spectertrace/autopsy/');
  });
});
