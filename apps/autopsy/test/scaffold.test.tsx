import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import vitestConfig from '../vitest.config';
import { App } from '../src/app/App';

const read = (p: string): string => readFileSync(resolve(process.cwd(), p), 'utf8');
const pkg = JSON.parse(read('package.json')) as {
  scripts: Record<string, string>;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
};

describe('scaffold', () => {
  it('[12.2] vite.config.ts sets base to ./', () => {
    expect(read('vite.config.ts')).toMatch(/base:\s*(['"])\.\/\1/);
  });

  it('[12.2] vite.config.ts uses the Preact automatic JSX runtime', () => {
    const src = read('vite.config.ts');
    expect(src).toMatch(/runtime:\s*(['"])automatic\1/);
    expect(src).toMatch(/importSource:\s*(['"])preact\1/);
  });

  it('[12.3] package.json has test, build and e2e:smoke scripts', () => {
    for (const name of ['test', 'build', 'e2e:smoke']) {
      expect(typeof pkg.scripts[name]).toBe('string');
      expect(pkg.scripts[name]).not.toBe('');
    }
  });

  it('[12.8] dependencies are exactly @spectertrace/core and preact', () => {
    expect(Object.keys(pkg.dependencies).sort()).toEqual(['@spectertrace/core', 'preact']);
  });

  it('[12.8] @playwright/test is only in devDependencies', () => {
    expect(pkg.devDependencies).toHaveProperty('@playwright/test');
    expect(pkg.dependencies).not.toHaveProperty('@playwright/test');
  });

  it('[13.13] the test script does not run e2e/', () => {
    expect(pkg.scripts['test']).not.toMatch(/e2e/);
  });

  it('[13.13] Vitest include does not match e2e/', () => {
    const include = (vitestConfig as { test?: { include?: string[] } }).test?.include ?? [];
    expect(include.length).toBeGreaterThan(0);
    for (const pattern of include) {
      expect(pattern).not.toMatch(/e2e/);
      expect(pattern.startsWith('test/')).toBe(true);
    }
  });

  it('[13.1] <App/> mounts under jsdom with a main region', () => {
    const { container } = render(<App />);
    expect(container.querySelector('main')).not.toBeNull();
  });
});
