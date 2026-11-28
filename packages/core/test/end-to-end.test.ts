import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { createTimeline, diverge, loadLog, parsePermissions, reduceTimeline, validateEvents } from '../src/index.js';
import type { Event, Mode } from '../src/index.js';
import { readText } from './support/files.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = join(root, '..', '..');
const fixtures = join(root, 'fixtures');

interface Manifest {
  files: { path: string; kind: string }[];
}
const manifest = JSON.parse(readText(join(fixtures, 'manifest.json'))) as Manifest;
const logs = manifest.files.filter((f) => f.path.endsWith('.jsonl'));
const sessionLogs = logs.filter((f) => f.path.startsWith('synthetic/session-') || f.path.startsWith('synthetic/acp-'));

const ruleSet = (name: string) => parsePermissions(readText(join(fixtures, 'synthetic', name)), name).ruleSet;
const rulesA = ruleSet('rules-a.yaml');
const rulesB = ruleSet('rules-b.yaml');

// The whole chain on one text: adapter, validator, timeline, every cursor. Returns the events.
function chain(text: string, label: string): Event[] {
  const loaded = loadLog(text, label);
  expect(validateEvents(loaded.events), label).toEqual([]);
  let state = createTimeline(loaded.events);
  for (let i = 0; i < loaded.events.length; i++) {
    state = reduceTimeline(state, { type: 'moveCursor', to: i });
    expect(state.cursor, `${label} cursor ${i}`).toBe(i);
  }
  return loaded.events;
}

describe('end to end over the fixture manifest', () => {
  it('[1.9, 2.1, 3.1, 4.5] every log fixture parses, validates and scrubs through every cursor', () => {
    expect(logs.length).toBeGreaterThan(0);
    for (const f of logs) {
      const text = readText(join(fixtures, f.path));
      chain(text, f.path);
    }
  });

  it('[8.1] diverge runs on every session fixture with two rule sets, in both modes, and every row is a verdict or a named reason', () => {
    const KNOWN = new Set(['unsupported-capability', 'shell-deferred', 'no-path', 'bad-path', 'bad-request', 'no-workspace-root', 'glob-budget', 'unknown-tool', 'missing-argument']);
    let rows = 0;
    const codes = new Set<string>();
    for (const f of sessionLogs) {
      const events = loadLog(readText(join(fixtures, f.path)), f.path).events;
      for (const mode of ['interactive', 'headless'] as Mode[]) {
        const r = diverge({ a: rulesA, b: rulesB, events, mode });
        rows += r.rows.length;
        for (const row of r.rows) {
          for (const v of [row.a, row.b]) {
            if (v.status === 'cannot-assess') {
              codes.add(v.code);
              expect(v.reason.length, `${f.path} row ${row.index}`).toBeGreaterThan(0);
            }
          }
          expect(row.differs && !row.comparable, `${f.path} row ${row.index}`).toBe(false);
        }
      }
    }
    expect(rows).toBeGreaterThan(0);
    // The recorded profile is complete (task 40), so no row is left `conformance-pending`.
    expect(codes.has('conformance-pending')).toBe(false);
    expect([...codes].filter((c) => !KNOWN.has(c))).toEqual([]);
  });

  it('[8.1] diverge is the same when run twice', () => {
    const events = loadLog(readText(join(fixtures, 'synthetic/session-approvals.jsonl')), 'x').events;
    const input = { a: rulesA, b: rulesB, events, mode: 'interactive' as Mode };
    expect(diverge(input)).toEqual(diverge(input));
  });

  it('[1.9, 2.1, 3.1] property: for any fixture and any prefix of its lines, the chain does not throw', () => {
    const texts = logs.map((f) => ({ label: f.path, lines: readText(join(fixtures, f.path)).split('\n') }));
    fc.assert(
      fc.property(fc.nat(texts.length - 1), fc.nat(), fc.boolean(), (i, n, cut) => {
        const t = texts[i];
        if (t === undefined) return;
        const k = n % (t.lines.length + 1);
        let text = t.lines.slice(0, k).join('\n');
        if (cut) text = text.slice(0, Math.max(0, text.length - 7));
        const events = chain(text, t.label);
        diverge({ a: rulesA, b: rulesB, events, mode: 'headless' });
      }),
      { numRuns: 200 },
    );
  });
});

describe('fixture hygiene', () => {
  it('[9.12] the scan finds nothing in fixtures/ and conformance/', () => {
    const run = spawnSync(process.execPath, [join(repoRoot, 'scripts/scan.mjs'), fixtures, join(root, 'conformance')], { cwd: repoRoot, encoding: 'utf8' });
    expect(run.status, run.stdout).toBe(0);
  });
});
