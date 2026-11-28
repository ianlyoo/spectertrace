// Task 22.1: the synthetic file generator writes files that load through Core and pass the repository scan.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLog } from '@spectertrace/core';
import { afterAll, describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs tool without types
import { generate } from '../tools/perf/make-synthetic.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'autopsy-perf-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('synthetic file generator', () => {
  const results = generate(dir, 1000) as { path: string; bytes: number; records: number }[];

  it('[13.9] the generated output passes node scripts/scan.mjs', () => {
    const r = spawnSync(process.execPath, [join(REPO, 'scripts', 'scan.mjs'), dir], { cwd: REPO, encoding: 'utf8' });
    expect(r.status, r.stdout + r.stderr).toBe(0);
  });

  it('writes every variant and each one loads through Core with events', () => {
    expect(readdirSync(dir).sort()).toEqual(
      [...[1, 5, 10, 25, 50, 100].flatMap((mb) => [`session-${mb}mb.jsonl`, `acp-${mb}mb.jsonl`]), 'session-200k-lines.jsonl', 'session-5000-events.jsonl', 'single-line-20mb.jsonl'].sort(),
    );
    for (const r of results.filter((x) => !x.path.includes('single-line'))) {
      const loaded = loadLog(readFileSync(r.path, 'utf8'), 'g.jsonl');
      expect(loaded.events.length, r.path).toBeGreaterThan(0);
    }
    expect(statSync(join(dir, 'session-100mb.jsonl')).size).toBeGreaterThan(statSync(join(dir, 'session-1mb.jsonl')).size);
  });

  it('the 5,000-event file has 5,000 records and about 20% permission interactions', () => {
    const loaded = loadLog(readFileSync(join(dir, 'session-5000-events.jsonl'), 'utf8'), 'e.jsonl');
    expect(loaded.rejected.length).toBe(0);
    expect(loaded.events.length).toBe(5000);
    const perm = loaded.events.filter((e) => e.kind === 'permission_request' || e.kind === 'permission_outcome').length;
    expect(perm / loaded.events.length).toBeGreaterThan(0.1);
    expect(perm / loaded.events.length).toBeLessThan(0.3);
  });
});
