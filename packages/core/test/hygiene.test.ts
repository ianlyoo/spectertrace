import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { listFiles, readText, rel } from './support/files.js';

// Traceability and test hygiene (task 31). The checks work on text, so each one is tested on samples that break it.
const root = fileURLToPath(new URL('..', import.meta.url));
const testDir = join(root, 'test');
const repoRoot = join(root, '../..');

// A property test is a test whose title starts with `P-`. Its title must cite a requirement id in square brackets, such as [5.9].
const TITLE = /\b(?:it|test)(?:\.\w+)?\(\s*(['"`])(P-[A-Za-z0-9]+)\b(.*?)\1/g;
export interface PropertyTitle {
  readonly id: string;
  readonly title: string;
  readonly cites: boolean;
}
export function propertyTitles(text: string): PropertyTitle[] {
  return [...text.matchAll(TITLE)].map((m) => {
    const rest = m[3] ?? '';
    return { id: m[2] as string, title: `${m[2]}${rest}`, cites: /\[\s*\d+(?:\.\d+)?(?:\s*(?:,|to)\s*\d+(?:\.\d+)?)*\s*\]/.test(rest) || /\[\d+\]/.test(rest) };
  });
}

// A regression file names the property it guards and the seed of the original failure.
export function regressionHeaderProblems(text: string): string[] {
  const head = text.split('\n').slice(0, 12).join('\n');
  const problems: string[] = [];
  if (!/^\/\/\s*Property:\s*P-[A-Za-z0-9]+/m.test(head)) problems.push('no "// Property: P-…" line in the header');
  if (!/^\/\/\s*Seed:\s*-?\d+/m.test(head)) problems.push('no "// Seed: <number>" line in the header');
  return problems;
}

// The strings that no test may use to reach the home folder, the user's Kiro folder or the network. They are written in
// parts so that this file does not match its own search.
const FORBIDDEN_IN_TESTS: readonly { rule: string; re: RegExp }[] = [
  { rule: 'homedir', re: new RegExp('home' + 'dir') },
  { rule: 'the Kiro sessions folder', re: new RegExp('\\.kiro/' + 'sessions') },
  { rule: 'a network call', re: new RegExp('\\bfetch' + '\\(') },
  { rule: 'an http URL', re: new RegExp('http' + '://') },
  { rule: 'an https URL', re: new RegExp('https' + '://') },
];
export function forbiddenInTest(text: string): string[] {
  const found: string[] = [];
  text.split('\n').forEach((line, i) => {
    for (const { rule, re } of FORBIDDEN_IN_TESTS) if (re.test(line)) found.push(`${i + 1}: ${rule}`);
  });
  return found;
}

// Files that talk about these strings on purpose: a guard that is tested on a sample that breaks it.
const ALLOWED: ReadonlyMap<string, string> = new Map([
  ['test/package.test.ts', 'the purity guard is tested on a sample that calls the network'],
  ['test/sanitize-cli.test.ts', 'checks that the CLI source does not read the home folder'],
]);

const files = (): string[] => listFiles(testDir, '.ts');

describe('traceability', () => {
  it('[9.1] every test whose title starts with P- cites a requirement id in square brackets', () => {
    const problems: string[] = [];
    let count = 0;
    // This file holds samples of bad titles, so it is not read.
    for (const file of files().filter((f) => !f.endsWith('hygiene.test.ts'))) {
      for (const t of propertyTitles(readText(file))) {
        count++;
        if (!t.cites) problems.push(`${rel(root, file)}: ${t.title.slice(0, 60)}`);
      }
    }
    expect(count).toBeGreaterThan(50);
    expect(problems).toEqual([]);
  });

  it('[9.1] the properties P-1 to P-12 all exist', () => {
    const ids = new Set(files().flatMap((f) => propertyTitles(readText(f)).map((t) => t.id)));
    for (let n = 1; n <= 12; n++) expect(ids.has(`P-${n}`), `P-${n}`).toBe(true);
  });

  it('[9.1] the title check reads a title, finds a missing citation, and ignores a test that is not a property', () => {
    const text = [
      "it('P-3 [1.4, 1.7] cited', () => {});",
      "it('P-4 not cited', () => {});",
      'it(`P-5 [9] cited in a template`, () => {});',
      "it('P-6 [5.7 to 5.9] a range', () => {});",
      "it('a plain test', () => {});",
    ].join('\n');
    expect(propertyTitles(text).map((t) => [t.id, t.cites])).toEqual([['P-3', true], ['P-4', false], ['P-5', true], ['P-6', true]]);
  });
});

describe('regressions', () => {
  it('[9.11] every file in test/regressions has a header that names the property and the original seed', () => {
    const dir = join(testDir, 'regressions');
    const problems: string[] = [];
    if (existsSync(dir)) {
      for (const file of listFiles(dir, '.ts')) {
        for (const p of regressionHeaderProblems(readText(file))) problems.push(`${rel(root, file)}: ${p}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('[9.11] the header check accepts a complete header and names what is missing', () => {
    expect(regressionHeaderProblems('// Property: P-5\n// Seed: 1234567 (path 3)\nimport x;')).toEqual([]);
    expect(regressionHeaderProblems('// Property: P-5\nimport x;')).toEqual(['no "// Seed: <number>" line in the header']);
    expect(regressionHeaderProblems('// Seed: 9\n')).toEqual(['no "// Property: P-…" line in the header']);
    expect(regressionHeaderProblems('import x;\n')).toHaveLength(2);
  });
});

describe('hygiene', () => {
  it('[9.12] no test reads the home folder, the Kiro sessions folder or the network', () => {
    const problems: string[] = [];
    for (const file of files()) {
      const name = rel(root, file);
      if (name === 'test/hygiene.test.ts' || ALLOWED.has(name)) continue;
      for (const p of forbiddenInTest(readText(file))) problems.push(`${name}:${p}`);
    }
    expect(problems).toEqual([]);
  });

  it('[9.12] the allowed files exist and each one still has a reason to be allowed', () => {
    for (const name of ALLOWED.keys()) {
      expect(existsSync(join(root, name)), name).toBe(true);
      expect(forbiddenInTest(readText(join(root, name))).length, name).toBeGreaterThan(0);
    }
  });

  it('[9.12] the search finds each forbidden string and nothing else', () => {
    const sample = ['const a = os.' + 'homedir();', "read('~/.kiro/" + "sessions/x')", 'await fe' + "tch('x')", 'go("ht' + 'tp://x")', 'go("ht' + 'tps://x")', 'const fine = 1;'].join('\n');
    expect(forbiddenInTest(sample).map((s) => s.split(': ')[1])).toEqual(['homedir', 'the Kiro sessions folder', 'a network call', 'an http URL', 'an https URL']);
  });

  it('[9.12] npm run scan -- --all exits 0 (no path, email, key or account id in the repository)', () => {
    const run = spawnSync(process.execPath, [join(repoRoot, 'scripts/scan.mjs'), '--all'], { cwd: repoRoot, encoding: 'utf8' });
    expect(run.status, run.stdout + run.stderr).toBe(0);
  });
});
