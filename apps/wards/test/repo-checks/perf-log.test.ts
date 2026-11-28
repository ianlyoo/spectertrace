import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { loadLog } from '../../src/core';
import { generate, logOfCalls } from '../../tools/perf/make-log.mjs';
import { APP_ROOT } from './tree';

const base = join(APP_ROOT, 'perf-out');
mkdirSync(base, { recursive: true });
const dir = mkdtempSync(join(base, 'test-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('[13.9] the synthetic log generator', () => {
  it('[1.11, 13.9] its output loads as an ACP stream with one row per call, and passes the repository scan', () => {
    const [made] = generate({ out: dir, calls: 120, sizes: false });
    expect(made?.bytes).toBeGreaterThan(10_000);
    const log = loadLog(logOfCalls(120), 'perf.jsonl');
    expect(log.format).toBe('acp-stream');
    expect(log.rejected).toEqual([]);
    expect(new Set(log.events.flatMap((e) => (e.kind === 'tool_call' ? [e.data.toolCallId] : []))).size).toBe(120);
    // The scan exits 1 on a finding and prints no matched value.
    execFileSync('node', [resolve(APP_ROOT, '../../scripts/scan.mjs'), dir], { stdio: 'pipe' });
  });
});
