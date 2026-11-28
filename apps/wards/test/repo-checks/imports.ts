// Import scanning for the repository checks (design 9).
import { posix } from 'node:path';

const FROM = /\b(?:import|export)\s[^'"`;]*?\bfrom\s*(['"])([^'"\n]+)\1/g;
const SIDE_EFFECT = /(?:^|[\n;])\s*import\s*(['"])([^'"\n]+)\1/g;
const CALL = /\b(?:import|require)\s*\(\s*(['"`])([^'"`\n]+)\1/g;

// Every module specifier that `source` imports, statically or dynamically.
export function findImports(source: string): string[] {
  const found: string[] = [];
  for (const re of [FROM, SIDE_EFFECT, CALL]) {
    for (const m of source.matchAll(re)) found.push(m[2] as string);
  }
  return found;
}

const CORE = '@spectertrace/core';

// The rules a file's imports must follow. `file` is relative to apps/wards, with forward slashes.
export function checkImports(file: string, specifiers: readonly string[]): string[] {
  const problems: string[] = [];
  const inSrc = file.startsWith('src/');
  const inE2e = file.startsWith('e2e/');
  for (const spec of specifiers) {
    const bad = (why: string): void => void problems.push(`${file}: ${spec}: ${why}`);
    if (spec.includes('packages/core/src') || /(^|\/)core\/src(\/|$)/.test(spec)) bad('deep import of Core');
    if (/autopsy/i.test(spec)) bad('imports Autopsy');
    if (spec === CORE || spec.startsWith(`${CORE}/`)) {
      if (spec !== CORE) bad('only the public entry of Core');
      else if (file !== 'src/core.ts' && inSrc) bad('Core is imported in src/core.ts only');
      else if (inE2e) bad('e2e imports no Core');
      continue;
    }
    if (spec.startsWith('.')) {
      const target = posix.normalize(posix.join(posix.dirname(file), spec));
      if (target === '..' || target.startsWith('../')) bad('leaves apps/wards');
      continue;
    }
    if (spec.startsWith('/')) {
      bad('absolute path');
      continue;
    }
    if (inSrc && !['preact', 'preact/hooks'].includes(spec)) bad('src/ may import only preact, preact/hooks and Core');
    if (inE2e && spec !== '@playwright/test' && !spec.startsWith('node:')) bad('e2e may import only @playwright/test and node: modules');
  }
  return problems;
}

