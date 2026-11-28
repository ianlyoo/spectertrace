import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import * as core from '../src/index.js';
import { ISOLATED_FOLDERS, findCrossFolderImports, findForbidden } from './support/purity.js';
import { listFiles, readText, rel } from './support/files.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const srcDir = join(root, 'src');
const DATA_FOLDER = 'src/samples/real/';

describe('scaffold', () => {
  it('[10.1] the public entry exports only what the finished tasks add', () => {
    expect(Object.keys(core).sort()).toEqual(['MAX_PERMISSIONS_TEXT', 'bundledSamples', 'coalesceChunks', 'compareRun', 'conformanceInfo', 'createTimeline', 'detectFormat', 'diverge', 'evaluate', 'formatRules', 'lineAt', 'loadLog', 'loadSampleText', 'lookupCheckedShape', 'parseAcpStream', 'parseApprovalLog', 'parsePermissions', 'parseSessionJsonl', 'reduceTimeline', 'refusalReason', 'requestWords', 'ruleKey', 'sameRuleSet', 'sanitize', 'validateEvents', 'verdictWords']);
  });

  it('[9.2] fast-check runs a trivial property with the configured run count', () => {
    let calls = 0;
    fc.assert(
      fc.property(fc.integer(), fc.integer(), (a, b) => {
        calls++;
        return a + b === b + a;
      }),
    );
    const configured = Number.parseInt(process.env['FC_RUNS'] ?? '', 10);
    expect(calls).toBe(Number.isFinite(configured) && configured > 0 ? configured : 100);
  });
});

describe('purity guard (design 11.4)', () => {
  it('[10.4] src/ has no clock, randomness, I/O, locale or Node-only code', () => {
    const problems: string[] = [];
    for (const file of listFiles(srcDir, '.ts')) {
      // Recorded text, not code: src/samples/real/ is checked by its own test (real-sample.test.ts, 10.17).
      if (rel(root, file).startsWith(DATA_FOLDER)) continue;
      for (const f of findForbidden(readText(file))) {
        problems.push(`${rel(root, file)}:${f.line}: ${f.rule}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('[5.16] permissions/ and reducer/ import only from their own folder and contract/', () => {
    const problems: string[] = [];
    for (const folder of ISOLATED_FOLDERS) {
      let files: string[] = [];
      try {
        files = listFiles(join(srcDir, folder), '.ts');
      } catch {
        continue; // folder does not exist yet
      }
      for (const file of files) {
        for (const f of findCrossFolderImports(folder, readText(file))) {
          problems.push(`${rel(root, file)}:${f.line}: ${f.rule}`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it('[10.4] the guard flags each forbidden construct in a string (and only those)', () => {
    const bad: Record<string, string> = {
      'Date.now': 'const t = Date.now();',
      'new Date() without arguments': 'const d = new Date();',
      'Math.random': 'const r = Math.random();',
      performance: 'const p = performance.now();',
      fetch: "await fetch('x');",
      XMLHttpRequest: 'new XMLHttpRequest();',
      localStorage: 'localStorage.getItem("a");',
      'node: import': "import { x } from 'node:fs';",
      localeCompare: 'a.localeCompare(b);',
      toLocale: 'd.toLocaleString();',
      Intl: 'new Intl.DateTimeFormat();',
      process: 'process.exit(1);',
    };
    for (const [rule, code] of Object.entries(bad)) {
      expect(findForbidden(code).map((f) => f.rule), rule).toContain(rule);
    }
    const ok = ['const d = new Date(0);', 'const d = new Date(epochMs);', 'const x = a < b ? -1 : 1;'];
    for (const code of ok) expect(findForbidden(code), code).toEqual([]);
  });

  it('[5.16] the cross-folder guard flags a bad import and allows contract/', () => {
    expect(findCrossFolderImports('reducer', "import { a } from '../adapters/x.js';")).toHaveLength(1);
    expect(findCrossFolderImports('reducer', "import { a } from '../contract/event.js';")).toEqual([]);
    expect(findCrossFolderImports('reducer', "import { a } from './trail.js';")).toEqual([]);
    expect(findCrossFolderImports('reducer', "import { a } from 'yaml';")).toEqual([]);
  });
});

describe('package boundary', () => {
  it('[10.2] nothing in packages/core imports from apps/', () => {
    const problems: string[] = [];
    const files = [...listFiles(srcDir, '.ts'), ...listFiles(join(root, 'test'), '.ts')];
    for (const file of files) {
      readText(file)
        .split('\n')
        .forEach((line, i) => {
          if (/\b(?:from|import)\s*\(?\s*['"][^'"]*\bapps\//.test(line)) {
            problems.push(`${rel(root, file)}:${i + 1}`);
          }
          if (/\b(?:from|import)\s*\(?\s*['"]@spectertrace\/(?!core\b)/.test(line)) {
            problems.push(`${rel(root, file)}:${i + 1}`);
          }
        });
    }
    expect(problems).toEqual([]);
  });

  it('[10.3] package.json defines build and test scripts and the one pinned runtime dependency', () => {
    const pkg = JSON.parse(readText(join(root, 'package.json'))) as {
      scripts: Record<string, string>;
      dependencies?: Record<string, string>;
      type: string;
    };
    expect(pkg.scripts['build']).toBeTruthy();
    expect(pkg.scripts['test']).toBeTruthy();
    expect(pkg.type).toBe('module');
    // The one accepted exception (tech.md): yaml, pinned to an exact version.
    expect(pkg.dependencies ?? {}).toEqual({ yaml: '2.9.1' });
  });
});
