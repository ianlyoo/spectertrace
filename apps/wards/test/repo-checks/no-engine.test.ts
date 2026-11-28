import { describe, expect, it } from 'vitest';
import { CODE_EXTENSIONS, listFiles, readText, stripComments } from './tree';
import { findImports } from './imports';

const ENGINE_PACKAGES = /^(yaml|js-yaml|glob|minimatch|picomatch|micromatch)(\/|$)/;

export function findEngineImports(source: string): string[] {
  return findImports(source).filter((s) => ENGINE_PACKAGES.test(s));
}

// `new RegExp(` whose first argument does not start with a string literal.
export function findDynamicRegExp(source: string): number {
  return [...stripComments(source).matchAll(/new\s+RegExp\s*\(\s*([^'"\s])/g)].length;
}

// The words that belong to Core's evaluator, found in code and strings (not in comments).
export function findPrecedenceWords(source: string): string[] {
  const code = stripComments(source);
  return ['precedence', 'most restrictive'].filter((w) => code.toLowerCase().includes(w));
}

const srcFiles = (): string[] => listFiles('src', CODE_EXTENSIONS);

describe('[3.12] Wards holds no engine', () => {
  it('[3.12] package.json dependencies are exactly Core and Preact', () => {
    const pkg = JSON.parse(readText('package.json')) as { dependencies: Record<string, string> };
    expect(Object.keys(pkg.dependencies).sort()).toEqual(['@spectertrace/core', 'preact']);
  });

  it('[3.12] engine imports fail on a defective string and pass on the real src/', () => {
    expect(findEngineImports("import YAML from 'yaml';")).toEqual(['yaml']);
    expect(findEngineImports("import m from 'picomatch/lib';")).toEqual(['picomatch/lib']);
    expect(findEngineImports("import { minimatch } from 'minimatch'; const g = require('glob');").sort()).toEqual(['glob', 'minimatch']);
    expect(findEngineImports("import { h } from 'preact';")).toEqual([]);
    expect(srcFiles().flatMap((f) => findEngineImports(readText(f)).map((s) => `${f}: ${s}`))).toEqual([]);
  });

  it('[3.12] new RegExp on a non-literal fails in src/model and src/rules', () => {
    expect(findDynamicRegExp('new RegExp(pattern)')).toBe(1);
    expect(findDynamicRegExp('new RegExp(`a${b}`)')).toBe(1);
    expect(findDynamicRegExp("new RegExp('^a$')")).toBe(0);
    const files = srcFiles().filter((f) => f.startsWith('src/model/') || f.startsWith('src/rules/'));
    expect(files.flatMap((f) => (findDynamicRegExp(readText(f)) > 0 ? [f] : []))).toEqual([]);
  });

  it('[3.12] the words precedence and most restrictive appear only in comments', () => {
    expect(findPrecedenceWords('const a = "Precedence";')).toEqual(['precedence']);
    expect(findPrecedenceWords('const the_most_restrictive = 1; const s = "most restrictive wins";')).toEqual(['most restrictive']);
    expect(findPrecedenceWords('// precedence is Core\'s\n/* most restrictive */ const a = 1;')).toEqual([]);
    expect(srcFiles().flatMap((f) => findPrecedenceWords(readText(f)).map((w) => `${f}: ${w}`))).toEqual([]);
  });
});
