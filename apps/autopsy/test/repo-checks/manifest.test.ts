import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
// Core-free: no import of the Core package here.
import type { SampleEntry } from '../../src/load/samples';
import { PROVENANCES, SAMPLES } from '../../src/load/samples';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const FIXTURES = join(APP, 'fixtures');
const REPO = join(APP, '..', '..');
const REQUIRED_TAGS = [
  'user-answered-request',
  'unresolved-request',
  'decider-unknown',
  'rejected-record',
  'unrecognized-event',
  'hook-run',
];

function readManifest(dir: string): SampleEntry[] {
  return JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as SampleEntry[];
}

/** Every fixture file has exactly one entry and every entry's file exists (3.7, 3.8). */
export function checkFilesAndEntries(dir: string): string[] {
  const entries = readManifest(dir);
  const out: string[] = [];
  const files = readdirSync(dir).filter((f) => f !== 'manifest.json' && f.endsWith('.jsonl'));
  for (const f of files) {
    const n = entries.filter((e) => e.file === f).length;
    if (n === 0) out.push(`${f}: no manifest entry`);
    if (n > 1) out.push(`${f}: ${n} manifest entries`);
  }
  for (const e of entries) {
    if (!existsSync(join(dir, e.file))) out.push(`${e.id}: file ${e.file} does not exist`);
  }
  return out;
}

/** Every provenance is one of the two allowed strings (3.8). */
export function checkProvenance(dir: string): string[] {
  return readManifest(dir)
    .filter((e) => !(PROVENANCES as readonly string[]).includes(e.provenance))
    .map((e) => `${e.id}: provenance not allowed`);
}

/** A sanitized entry has a `sanitize` block, and only a sanitized entry does. */
export function checkSanitizeBlocks(dir: string): string[] {
  const out: string[] = [];
  for (const e of readManifest(dir)) {
    const sanitized = e.provenance === 'sanitized from a real Kiro session';
    if (sanitized && !e.sanitize) out.push(`${e.id}: sanitized entry has no sanitize block`);
    if (!sanitized && e.sanitize) out.push(`${e.id}: sanitize block on a non-sanitized entry`);
  }
  return out;
}

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
function tempFixtures(entries: unknown[], files: Record<string, string>): string {
  const d = mkdtempSync(join(tmpdir(), 'autopsy-manifest-'));
  dirs.push(d);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, 'manifest.json'), JSON.stringify(entries));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(d, name), text);
  return d;
}
const entry = (over: Record<string, unknown> = {}) => ({
  id: 'a',
  name: 'A',
  file: 'a.jsonl',
  format: 'session-jsonl',
  provenance: 'synthetic',
  description: 'd',
  covers: [],
  ...over,
});

describe('bundled sample manifest', () => {
  it('has one entry per fixture file and every entry file exists (3.7, 3.8)', () => {
    expect(checkFilesAndEntries(FIXTURES)).toEqual([]);
  });

  it('uses only the two allowed provenance strings (3.8)', () => {
    expect(checkProvenance(FIXTURES)).toEqual([]);
    expect(SAMPLES.length).toBeGreaterThan(0);
  });

  it('gives every sanitized entry a sanitize block (3.10)', () => {
    expect(checkSanitizeBlocks(FIXTURES)).toEqual([]);
  });

  it('offers both formats (3.1)', () => {
    const formats = new Set(SAMPLES.map((s) => s.format));
    expect(formats.has('session-jsonl')).toBe(true);
    expect(formats.has('acp-stream')).toBe(true);
  });

  it('covers the requirement 3.2 list across the samples', () => {
    const tags = new Set(SAMPLES.flatMap((s) => s.covers));
    for (const t of REQUIRED_TAGS) expect(tags.has(t as never), t).toBe(true);
  });

  it('matches the manifest file read from disk', () => {
    expect(SAMPLES).toEqual(readManifest(FIXTURES));
  });
});

describe('manifest checkers fail on defective directories', () => {
  it('reports a fixture file without an entry', () => {
    const d = tempFixtures([entry()], { 'a.jsonl': '', 'extra.jsonl': '' });
    expect(checkFilesAndEntries(d)).toEqual(['extra.jsonl: no manifest entry']);
  });

  it('reports an entry whose file is missing', () => {
    const d = tempFixtures([entry()], {});
    expect(checkFilesAndEntries(d)).toHaveLength(1);
  });

  it('reports a file with two entries', () => {
    const d = tempFixtures([entry(), entry({ id: 'b' })], { 'a.jsonl': '' });
    expect(checkFilesAndEntries(d)).toEqual(['a.jsonl: 2 manifest entries']);
  });

  it('reports a provenance outside the allowed two', () => {
    const d = tempFixtures([entry({ provenance: 'real' })], { 'a.jsonl': '' });
    expect(checkProvenance(d)).toEqual(['a: provenance not allowed']);
  });

  it('reports a sanitized entry without a sanitize block', () => {
    const d = tempFixtures([entry({ provenance: 'sanitized from a real Kiro session' })], { 'a.jsonl': '' });
    expect(checkSanitizeBlocks(d)).toHaveLength(1);
  });

  it('accepts a sanitized entry with a sanitize block', () => {
    const d = tempFixtures(
      [
        entry({
          provenance: 'sanitized from a real Kiro session',
          sanitize: { toolVersion: '1', reportCounts: {}, reviewNote: 'ok' },
        }),
      ],
      { 'a.jsonl': '' },
    );
    expect(checkSanitizeBlocks(d)).toEqual([]);
  });
});

describe('scan (3.9)', () => {
  it('node scripts/scan.mjs fixtures exits 0 for the bundled samples', () => {
    const r = spawnSync(process.execPath, [join(REPO, 'scripts', 'scan.mjs'), FIXTURES], {
      cwd: REPO,
      encoding: 'utf8',
    });
    expect(r.stdout + r.stderr).not.toMatch(/\S+:\d+/);
    expect(r.status).toBe(0);
  });
});
