import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CORE = '@spectertrace/core';

const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
  devDependencies: Record<string, string>;
};
const DEV_DEPENDENCIES = Object.keys(pkg.devDependencies);

/** Specifiers of `import … from`, `export … from`, `import 'x'`, `import(` and `require(`. */
export function findImports(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
  const found: string[] = [];
  const patterns = [
    /\b(?:import|export)\s+(?:type\s+)?[^'"`;()]*?\bfrom\s*(['"])([^'"\n]+)\1/g,
    /\bimport\s*(['"])([^'"\n]+)\1/g,
    /\b(?:import|require)\s*\(\s*(['"])([^'"\n]+)\1\s*\)/g,
  ];
  for (const re of patterns) {
    for (const m of code.matchAll(re)) found.push(m[2]!);
  }
  return found;
}

/** Returns one message per violation. `file` is relative to `apps/autopsy`, with `/` separators. */
export function checkImports(file: string, specifiers: string[]): string[] {
  const problems: string[] = [];
  const inSrc = file.startsWith('src/');
  const inTest = file.startsWith('test/');
  const inE2e = file.startsWith('e2e/');
  for (const spec of specifiers) {
    const bad = (why: string) => problems.push(`${file}: "${spec}" ${why}`);
    if (spec.includes('wards')) bad('refers to wards');
    if (
      spec.startsWith(`${CORE}/`) ||
      spec.includes('packages/core') ||
      spec.includes('core/src') ||
      spec.includes('core/dist')
    ) {
      bad('uses a deep Core path');
      continue;
    }
    if (spec.startsWith('.')) {
      const resolved = posix.normalize(posix.join(posix.dirname(file), spec));
      if (resolved === '..' || resolved.startsWith('../')) bad('leaves apps/autopsy');
      if (inE2e) bad('is a relative import in e2e');
      continue;
    }
    if (spec.startsWith('node:')) {
      if (inSrc) bad('is a Node built-in in src');
      continue;
    }
    if (spec === CORE) {
      if (!(file === 'src/core.ts' || inTest)) bad('is allowed only in src/core.ts and tests');
      continue;
    }
    if (inE2e) {
      if (spec !== '@playwright/test') bad('is not allowed in e2e');
    } else if (inSrc) {
      if (spec !== 'preact' && spec !== 'preact/hooks') bad('is not an allowed bare specifier in src');
    } else if (inTest) {
      const pkgName = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]!;
      if (pkgName !== 'preact' && pkgName !== 'vitest' && !DEV_DEPENDENCIES.includes(pkgName)) {
        bad('is not an allowed bare specifier in tests');
      }
    }
  }
  return problems;
}

function walk(dir: string): string[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return [];
  }
  return entries.flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === 'node_modules' ? [] : walk(full);
    return /\.tsx?$/.test(name) ? [full] : [];
  });
}

// Snippets are built without literal import statements so this file's own scan stays clean.
const from = (spec: string) => ['import x from', JSON.stringify(spec), ';'].join(' ');

describe('findImports', () => {
  it('[12.5] finds static, re-export, side-effect, dynamic and require specifiers', () => {
    const src = [
      from('preact'),
      ['export { y } from', JSON.stringify('./y')].join(' '),
      ['import', JSON.stringify('./side')].join(' '),
      ['const z = await import(', JSON.stringify('preact/hooks'), ')'].join(''),
      ['const r = require(', JSON.stringify('node:fs'), ')'].join(''),
    ].join('\n');
    expect(findImports(src)).toEqual(['preact', './y', './side', 'preact/hooks', 'node:fs']);
  });

  it('[12.5] ignores specifiers inside comments', () => {
    expect(findImports(`// ${from('bad')}\n/* ${from('worse')} */\n${from('preact')}`)).toEqual(['preact']);
  });
});

describe('checkImports', () => {
  it('[12.5] fails a deep Core path', () => {
    expect(checkImports('src/core.ts', [`${CORE}/src/x`])).toHaveLength(1);
    expect(checkImports('test/a.test.ts', [`${CORE}/dist/index.js`])).toHaveLength(1);
  });

  it('[12.5] fails apps/wards and any path leaving apps/autopsy', () => {
    expect(checkImports('src/a.ts', ['../../wards/src/x'])).not.toHaveLength(0);
    expect(checkImports('test/a.test.ts', ['../../apps/wards/x'])).not.toHaveLength(0);
    expect(checkImports('src/a.ts', ['../../x'])).toHaveLength(1);
    expect(checkImports('src/a.ts', ['../../../packages/core/index'])).not.toHaveLength(0);
  });

  it('[12.5] fails core/src and packages/core paths', () => {
    expect(checkImports('src/a.ts', ['./core/src/x'])).toHaveLength(1);
    expect(checkImports('src/a.ts', ['packages/core'])).toHaveLength(1);
  });

  it('[12.5, 12.8] fails an extra bare package in src', () => {
    expect(checkImports('src/a.ts', ['lodash'])).toHaveLength(1);
    expect(checkImports('src/a.ts', ['preact/compat'])).toHaveLength(1);
    expect(checkImports('src/a.ts', ['node:fs'])).toHaveLength(1);
  });

  it('[12.4] allows Core only in src/core.ts and tests', () => {
    expect(checkImports('src/app/App.tsx', [CORE])).toHaveLength(1);
    expect(checkImports('e2e/smoke.spec.ts', [CORE])).toHaveLength(1);
    expect(checkImports('src/core.ts', [CORE])).toEqual([]);
    expect(checkImports('test/a.test.ts', [CORE])).toEqual([]);
  });

  it('[12.5] limits e2e to @playwright/test and node: modules', () => {
    expect(checkImports('e2e/smoke.spec.ts', ['@playwright/test', 'node:path'])).toEqual([]);
    expect(checkImports('e2e/smoke.spec.ts', ['preact'])).toHaveLength(1);
    expect(checkImports('e2e/smoke.spec.ts', ['../src/x'])).toHaveLength(1);
  });

  it('[12.5] passes valid snippets', () => {
    expect(checkImports('src/app/App.tsx', ['preact', 'preact/hooks', './util', '../core'])).toEqual([]);
    expect(checkImports('test/a.test.ts', ['vitest', 'fast-check', '../src/app/App', 'node:fs'])).toEqual([]);
  });
});

describe('real tree', () => {
  const files = ['src', 'test', 'e2e'].flatMap((d) => walk(join(ROOT, d)));

  it('[12.4, 12.5, 12.8] every file under src, test and e2e passes the import checker', () => {
    expect(files.length).toBeGreaterThan(0);
    const problems = files.flatMap((f) => {
      const rel = relative(ROOT, f).split(sep).join('/');
      // This file holds tokenizer fixtures as strings, which the regex tokenizer would misread.
      if (rel === 'test/repo-checks/imports.test.ts') return [];
      return checkImports(rel, findImports(readFileSync(f, 'utf8')));
    });
    expect(problems).toEqual([]);
  });
});
