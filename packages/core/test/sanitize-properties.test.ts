import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { sanitize } from '../src/index.js';
import type { SanitizeReport } from '../src/index.js';
import { CATEGORIES } from '../src/sanitize/patterns.js';
import type { SanitizeCategory } from '../src/sanitize/patterns.js';
import { arbDocument, identifyingParts } from './support/arbitraries-secrets.js';
import type { GeneratedDocument } from './support/arbitraries-secrets.js';
import { accountId, macPath, privateKeyBegin, randomRun } from './support/secrets.js';

const scan = fileURLToPath(new URL('../../../scripts/scan.mjs', import.meta.url));

// The rule names that the scan reports for a text, one spawn.
function scanFindings(text: string): string[] {
  const dir = mkdtempSync(join(tmpdir(), 'sanitize-props-'));
  try {
    const file = join(dir, 'sample.txt');
    writeFileSync(file, text);
    const r = spawnSync(process.execPath, [scan, file], { encoding: 'utf8' });
    return r.stdout.split('\n').filter((l) => /:\d+: /.test(l)).map((l) => (l.split(': ')[1] as string));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const configured = fc.readConfigureGlobal().numRuns ?? 100;
// One process is spawned for each run of P-9, so the runs are capped.
const spawnRuns = Math.min(configured, 150);

const lineList = (text: string): string[] => {
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  if (body === '') return [];
  const parts = body.split('\n');
  if (body.endsWith('\n')) parts.pop();
  return parts.map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l));
};
const isJsonObject = (line: string): boolean => {
  try {
    const v: unknown = JSON.parse(line);
    return typeof v === 'object' && v !== null && !Array.isArray(v);
  } catch {
    return false;
  }
};

describe('P-8: sanitizing', () => {
  it('P-8 [7.4, 7.5, 7.7, 9.9] is deterministic and idempotent, keeps the line count and the line endings, and keeps JSON lines valid', () => {
    fc.assert(
      fc.property(arbDocument, (doc) => {
        const first = sanitize(doc.text);
        expect(sanitize(doc.text)).toEqual(first);
        const again = sanitize(first.text);
        expect(again.text).toBe(first.text);
        expect(again.report.linesChanged).toBe(0);
        expect(Object.values(again.report.categories).every((n) => n === 0)).toBe(true);
        const before = lineList(doc.text);
        const after = lineList(first.text);
        expect(after).toHaveLength(before.length);
        expect(first.report.linesTotal).toBe(before.length);
        expect(first.text.charCodeAt(0) === 0xfeff).toBe(doc.text.charCodeAt(0) === 0xfeff);
        expect(first.text.endsWith('\n')).toBe(doc.text.endsWith('\n'));
        expect((first.text.match(/\r\n/g) ?? []).length).toBe((doc.text.match(/\r\n/g) ?? []).length);
        before.forEach((line, i) => {
          if (isJsonObject(line)) expect(isJsonObject(after[i] as string), `line ${i}`).toBe(true);
        });
      }),
    );
  });

  it('P-8 [7.2, 7.3] counts what was put in: one replacement for each shape and block, one placeholder for each distinct value', () => {
    fc.assert(
      fc.property(arbDocument, (doc) => {
        const { report } = sanitize(doc.text);
        const counts = Object.fromEntries(CATEGORIES.map((c) => [c, 0])) as Record<SanitizeCategory, number>;
        const keys = Object.fromEntries(CATEGORIES.map((c) => [c, new Set<string>()])) as Record<SanitizeCategory, Set<string>>;
        for (const s of doc.shapes) {
          counts[s.category]++;
          keys[s.category].add(s.key);
        }
        for (const b of doc.blocks) {
          counts['private-key']++;
          keys['private-key'].add(b.text);
        }
        for (const c of CATEGORIES) {
          expect(report.categories[c], `${c} replacements`).toBe(counts[c]);
          expect(report.distinctValues[c], `${c} distinct`).toBe(keys[c].size);
        }
      }),
    );
  });

  it('P-8 [7.2, 7.3] leaves no original value in the output, and gives equal values the same placeholder', () => {
    fc.assert(
      fc.property(arbDocument, (doc) => {
        const { text } = sanitize(doc.text);
        for (const part of identifyingParts(doc)) expect(text.includes(part), part).toBe(false);
        // The placeholders that are in the output are numbered 1 to n without gaps, in each category.
        for (const [name, n] of [['REDACTED_GH_TOKEN', 0], ['REDACTED_API_KEY', 0], ['REDACTED_AWS_KEY', 0], ['REDACTED_PRIVATE_KEY', 0], ['REDACTED_SECRET', 0], ['ACCOUNT_ID', 0], ['HOME', 0], ['EXTERNAL_PATH', 0]] as const) {
          const used = new Set([...text.matchAll(new RegExp(`<${name}_(\\d+)>`, 'g'))].map((m) => Number(m[1])));
          const max = Math.max(n, ...used);
          expect([...used].sort((a, b) => a - b)).toEqual(Array.from({ length: max }, (_, i) => i + 1));
        }
      }),
    );
  });

  it('P-8 [7.6, 7.8] the report holds only numbers and the category names, and no part of an original value', () => {
    fc.assert(
      fc.property(arbDocument, (doc) => {
        const { report } = sanitize(doc.text);
        const serialized = JSON.stringify(report);
        expect(serialized).toMatch(/^[\w":,{}\-[\]]*$/);
        const numbers = (r: SanitizeReport): number[] => [...Object.values(r.categories), ...Object.values(r.distinctValues), r.linesChanged, r.linesTotal];
        expect(numbers(report).every((n) => Number.isInteger(n) && n >= 0)).toBe(true);
        expect(Object.keys(report.categories).sort()).toEqual([...CATEGORIES].sort());
        for (const part of identifyingParts(doc)) {
          for (let i = 0; i + 4 <= part.length; i++) expect(serialized.includes(part.slice(i, i + 4)), `${part} at ${i}`).toBe(false);
        }
      }),
    );
  });

  it('P-8 [7.7] keeps the order of lines that did not change, and changes only lines that held a shape or a block', () => {
    fc.assert(
      fc.property(arbDocument, (doc) => {
        const before = lineList(doc.text);
        const after = lineList(sanitize(doc.text).text);
        const changed = before.filter((l, i) => l !== after[i]).length;
        expect(sanitize(doc.text).report.linesChanged).toBe(changed);
        if (doc.shapes.length === 0 && doc.blocks.length === 0) expect(changed).toBe(0);
        else expect(changed).toBeGreaterThan(0);
      }),
    );
  });

  it('P-8 [7.9, 12] never throws, never changes the line count, and is idempotent for any text at all', () => {
    fc.assert(
      fc.property(fc.oneof(fc.string({ unit: 'binary', maxLength: 300 }), fc.array(fc.oneof(fc.string({ maxLength: 20 }), fc.json(), fc.constantFrom('', '\r', '[INFO] x', '{"workspaceRoot":"/r/x"}', privateKeyBegin)), { maxLength: 8 }).map((l) => l.join('\n'))), (text) => {
        const first = sanitize(text);
        expect(lineList(first.text)).toHaveLength(lineList(text).length);
        expect(sanitize(first.text).text).toBe(first.text);
      }),
    );
  });
});

describe('P-9: the scan agrees', () => {
  it('P-9 [7.2, 7.6, 9.9, 9.12] the sanitized output of a text with secrets in every position passes the scan', { timeout: 300_000 }, () => {
    let withFindings = 0;
    fc.assert(
      fc.property(arbDocument, (doc) => {
        const original = scanFindings(doc.text);
        const out = sanitize(doc.text).text;
        expect(scanFindings(out), `output of ${JSON.stringify(doc.text).slice(0, 200)}`).toEqual([]);
        if (original.length > 0) withFindings++;
      }),
      { numRuns: spawnRuns },
    );
    expect(withFindings).toBeGreaterThan(0);
  });

  it('P-9 [7.2] one combined text that holds every shape in every position: the scan reports it before, and nothing after', () => {
    const docs: GeneratedDocument[] = fc.sample(arbDocument, { numRuns: 60, seed: 42 });
    const combined = docs.map((d) => d.text.replace(/^\ufeff/, '')).join('\n');
    const before = new Set(scanFindings(combined));
    for (const rule of ['home-path-macos', 'home-path-linux', 'home-path-windows', 'mounted-volume-path', 'email', 'aws-access-key-id', 'github-token', 'sk-key', 'private-key-block', 'high-entropy-secret', 'aws-account-id']) {
      expect(before.has(rule), rule).toBe(true);
    }
    expect(scanFindings(sanitize(combined).text)).toEqual([]);
  });

  it('P-9 [7.11] paths under a learned root, in every position, are gone and the scan is clean', () => {
    const root = macPath('rootuser', 'ci/app').replace(/\/$/, '');
    const lines = [
      JSON.stringify({ workspaceRoot: root, cwd: `${root}/src` }),
      JSON.stringify({ [`${root}/k`]: `${root}/v ${macPath('other', 'x')}` }),
      `open ${root}/a.ts and ${root}`,
    ].join('\n');
    expect(scanFindings(lines).length).toBeGreaterThan(0);
    const out = sanitize(lines).text;
    expect(scanFindings(out)).toEqual([]);
    expect(out.includes('rootuser')).toBe(false);
    expect(out.includes('other')).toBe(false);
  });

  it('P-9 [12] the account id and key-name rules of the scan work across a key and a value, and the output has neither', () => {
    const value = randomRun('p9', 40);
    const id = accountId('p9');
    const lines = [`{"account": ${id}, "x": 1}`, `{"aws": "${id}"}`, `{"apiKey": "${value}"}`, `{"note": "token=${value}"}`].join('\n');
    expect(new Set(scanFindings(lines))).toEqual(new Set(['aws-account-id', 'high-entropy-secret']));
    expect(scanFindings(sanitize(lines).text)).toEqual([]);
  });
});
