import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { App } from '../src/app/App';

// Vitest runs with the app directory as the working directory.
const here = (file: string): string => resolve(process.cwd(), file);
const text = (file: string): string => readFileSync(here(file), 'utf8');
const pkg = JSON.parse(text('package.json')) as {
  scripts: Record<string, string>;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
};

describe('scaffold', () => {
  it("[12.2] vite.config.ts sets base './'", () => {
    expect(text('vite.config.ts')).toMatch(/base:\s*'\.\/'/);
  });

  it('[12.3] package.json has test, build and e2e:smoke', () => {
    expect(Object.keys(pkg.scripts)).toEqual(expect.arrayContaining(['test', 'build', 'e2e:smoke']));
  });

  it('[12.6] dependencies are Core and Preact, and Playwright is a dev dependency', () => {
    expect(Object.keys(pkg.dependencies).sort()).toEqual(['@spectertrace/core', 'preact']);
    expect(pkg.dependencies).not.toHaveProperty('@playwright/test');
    expect(pkg.devDependencies).toHaveProperty('@playwright/test');
  });

  it('[12.3] the test script and the Vitest include do not match e2e/', () => {
    expect(pkg.scripts['test']).not.toMatch(/e2e|playwright/);
    const config = text('vitest.config.ts');
    expect(config).toMatch(/include:\s*\['test\/\*\*\/\*\.test\.\{ts,tsx\}'\]/);
    expect(config).not.toMatch(/e2e/);
  });

  it('[12.4] the page allows no connections and no remote sources', () => {
    const html = text('index.html');
    expect(html).toContain("connect-src 'none'");
    expect(html).toContain("script-src 'self'");
    expect(html).not.toMatch(/https?:\/\//);
  });

  it('mounts under jsdom', () => {
    render(<App />);
    expect(screen.getByRole('main', { name: 'Wards' })).toBeTruthy();
  });
});
