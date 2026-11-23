import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { manifestProblems } from './support/fixtureManifest.js';
import { listFiles, readText, rel } from './support/files.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const fixtures = join(root, 'fixtures');

interface Manifest {
  files: { path: string; kind: string; description: string }[];
}

const manifest = JSON.parse(readText(join(fixtures, 'manifest.json'))) as Manifest;

// Files in fixtures/ that are not fixtures themselves.
const NOT_FIXTURES = new Set(['manifest.json', 'README.md']);

describe('fixtures manifest', () => {
  it('[9.12] lists every fixture file, and only files that exist', () => {
    const onDisk = listFiles(fixtures, '')
      .map((p) => rel(fixtures, p))
      .filter((p) => !NOT_FIXTURES.has(p))
      .sort();
    const listed = manifest.files.map((f) => f.path).sort();
    expect(listed).toEqual(onDisk);
    for (const f of manifest.files) expect(existsSync(join(fixtures, f.path)), f.path).toBe(true);
  });

  it('[9.12] every entry says whether it is synthetic or sanitized, and describes the file', () => {
    for (const f of manifest.files) {
      expect(['synthetic', 'sanitized'], f.path).toContain(f.kind);
      expect(f.description.length, f.path).toBeGreaterThan(10);
    }
    expect(new Set(manifest.files.map((f) => f.path)).size).toBe(manifest.files.length);
  });

  it('[7.10] the manifest passes the manifest check: synthetic entries have no sanitizer fields, sanitized ones have the report and a reviewer note', () => {
    expect(manifestProblems(manifest)).toEqual([]);
  });

  it('[9.12] fixture paths stay inside the fixtures folder and are in sorted order', () => {
    for (const f of manifest.files) expect(f.path.startsWith('/') || f.path.includes('..'), f.path).toBe(false);
    const paths = manifest.files.map((f) => f.path);
    expect(paths).toEqual([...paths].sort());
  });
});
