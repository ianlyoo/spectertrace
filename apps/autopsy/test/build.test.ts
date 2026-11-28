// Tests for session building (task 9.3). Properties P-1 to P-5 and P-23 over generated text.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { lineAt, loadLog, validateEvents } from '../src/core';
import type { LoadFormat, SourcePointer } from '../src/core';
import { buildSession } from '../src/session/build';
import { arbAcpText, arbBlankOnlyText, arbLabel, arbSessionText } from './support/generators';

const arbText = fc.oneof(arbSessionText, arbAcpText, arbBlankOnlyText, fc.string({ maxLength: 60 }));
const arbChoice = fc.constantFrom<'auto' | LoadFormat>('auto', 'auto', 'session-jsonl', 'acp-stream');
const NUM_RUNS = { numRuns: 150 };

function build(text: string, label = 'f.jsonl', choice: 'auto' | LoadFormat = 'auto') {
  const r = buildSession({ text, label, choice, sample: null });
  if (!r.ok) throw new Error(`build failed: ${JSON.stringify(r.failure)}`);
  return r.session;
}

// Physical lines by the replay-core rule: BOM removed, split at \n, no empty segment after a final newline.
function physicalLineCount(text: string): number {
  const t = text.startsWith('\uFEFF') ? text.slice(1) : text;
  if (t === '') return 0;
  const parts = t.split('\n');
  return t.endsWith('\n') ? parts.length - 1 : parts.length;
}
const physical = (p: SourcePointer): number => (p.unit === 'line' ? p.position - 1 : p.position);

describe('build: source lookup', () => {
  it('[6.3, 8.5] P-1 lineAt returns the record line of every Event and starts with every rejected excerpt', () => {
    fc.assert(
      fc.property(arbText, arbChoice, (text, choice) => {
        const s = build(text, 'f.jsonl', choice);
        for (const e of s.events) {
          const line = lineAt(text, e.source);
          expect(line).not.toBeNull();
          expect(JSON.parse(line as string)).toEqual(e.raw);
        }
        for (const r of s.rejected) {
          const line = lineAt(text, r.source);
          expect(line).not.toBeNull();
          expect((line as string).startsWith(r.excerpt)).toBe(true);
        }
      }),
      NUM_RUNS,
    );
  });
});

describe('build: labels', () => {
  it('[1.4] P-2 the label reaches every Event, rejected, warning and blank-run pointer', () => {
    fc.assert(
      fc.property(arbText, arbLabel, arbChoice, (text, label, choice) => {
        const s = build(text, label, choice);
        const pointers: SourcePointer[] = [
          ...s.events.map((e) => e.source),
          ...s.rejected.map((r) => r.source),
          ...s.warnings.map((w) => w.source),
          ...s.issues.map((i) => i.source),
        ];
        for (const p of pointers) expect(p.label).toBe(label);
        expect(s.label).toBe(label);
        const unit = s.format === 'session-jsonl' ? 'line' : 'stream-index';
        for (const e of s.events) expect(e.source.unit).toBe(unit);
      }),
      NUM_RUNS,
    );
  });
  // [6.4] The "pointer text names the unit" half is deferred: the drawer's pointer text (task 15.1) does not exist
  // yet, and a local stand-in would test itself.
});

describe('build: every line is accounted for', () => {
  it('[8.8, 13.6] P-3 never throws, validateEvents is empty, each line is one Event, rejected record or blank line', () => {
    fc.assert(
      fc.property(arbText, arbLabel, arbChoice, (text, label, choice) => {
        const r = buildSession({ text, label, choice, sample: null });
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        const s = r.session;
        expect(validateEvents(s.events)).toEqual([]);
        const seen = new Set<number>();
        const take = (p: SourcePointer): void => {
          const i = physical(p);
          expect(seen.has(i)).toBe(false);
          seen.add(i);
        };
        s.events.forEach((e) => take(e.source));
        s.rejected.forEach((x) => take(x.source));
        const total = physicalLineCount(text);
        expect(s.counts.blankLines).toBe(total - seen.size);
        for (const run of s.blankRuns) {
          for (let i = run.first; i <= run.last; i++) {
            expect(seen.has(i)).toBe(false);
            seen.add(i);
          }
        }
        expect(s.events.length + s.rejected.length + s.counts.blankLines).toBe(total);
        expect(seen.size).toBe(total);
      }),
      NUM_RUNS,
    );
  });
});

describe('build: issues and counts', () => {
  it('[8.1, 8.2, 8.3, 8.4, 8.7] P-4 issues and the five counts mirror the result, zeros included', () => {
    fc.assert(
      fc.property(arbText, arbChoice, (text, choice) => {
        const s = build(text, 'f.jsonl', choice);
        const loaded = loadLog(text, 'f.jsonl', choice === 'auto' ? undefined : choice);
        const nonBlank = loaded.rejected.filter((r) => r.class !== 'blank');
        const blank = loaded.rejected.filter((r) => r.class === 'blank');
        const unrec = loaded.events.filter((e) => e.kind === 'unrecognized');
        expect(s.counts).toEqual({
          events: loaded.events.length,
          rejected: nonBlank.length,
          unrecognized: unrec.length,
          warnings: loaded.warnings.length,
          blankLines: blank.length,
        });
        const of = (t: string) => s.issues.filter((i) => i.type === t);
        expect(of('rejected').map((i) => physical(i.source)).sort((a, b) => a - b)).toEqual(
          nonBlank.map((r) => physical(r.source)).sort((a, b) => a - b),
        );
        expect(of('unrecognized')).toHaveLength(unrec.length);
        expect(of('warning')).toHaveLength(loaded.warnings.length);
        expect(of('blank-lines').reduce((n, i) => n + i.lineCount, 0)).toBe(blank.length);
        expect(s.issues).toHaveLength(nonBlank.length + unrec.length + loaded.warnings.length + of('blank-lines').length);
      }),
      NUM_RUNS,
    );
  });

  it('[8.7] a file with nothing wrong shows every count, with zeros', () => {
    const s = build('');
    expect(s.counts).toEqual({ events: 0, rejected: 0, unrecognized: 0, warnings: 0, blankLines: 0 });
    expect(s.issues).toEqual([]);
  });
});

describe('build: wiring to Core', () => {
  it('[1.5, 1.13, 1.14] P-5 the session equals loadLog with the same text, label and choice; the basis follows', () => {
    fc.assert(
      fc.property(arbText, arbLabel, arbChoice, (text, label, choice) => {
        const s = build(text, label, choice);
        const loaded = loadLog(text, label, choice === 'auto' ? undefined : choice);
        expect(s.format).toBe(loaded.format);
        expect(s.events).toEqual(loaded.events);
        expect(s.runStatus).toEqual(loaded.runStatus);
        expect(s.unsupportedSchema).toEqual(loaded.unsupportedSchema);
        expect(s.warnings.map((w) => [w.source, w.message])).toEqual(loaded.warnings.map((w) => [w.source, w.message]));
        expect(s.rejected.map((r) => r.source)).toEqual(loaded.rejected.filter((r) => r.class !== 'blank').map((r) => r.source));
        if (choice !== 'auto') {
          expect(s.formatBasis).toBe('chosen');
          expect(s.detected).toBeNull();
        } else if (loaded.fellBack) {
          expect(s.formatBasis).toBe('fallback');
          expect(s.detected).toBeNull();
        } else {
          expect(s.formatBasis).toBe('detected');
          expect(s.detected).toBe(loaded.format);
        }
      }),
      NUM_RUNS,
    );
  });
});

describe('build: blank-line runs', () => {
  it('[8.14, 13.6] P-23 each maximal run of blank lines is exactly one entry with first, last and count', () => {
    fc.assert(
      fc.property(fc.oneof(arbSessionText, arbAcpText, arbBlankOnlyText), arbChoice, (text, choice) => {
        const s = build(text, 'f.jsonl', choice);
        const blankLines = loadLog(text, 'f.jsonl', choice === 'auto' ? undefined : choice)
          .rejected.filter((r) => r.class === 'blank')
          .map((r) => physical(r.source))
          .sort((a, b) => a - b);
        const runs: { first: number; last: number; count: number }[] = [];
        for (const n of blankLines) {
          const last = runs[runs.length - 1];
          if (last && last.last + 1 === n) {
            last.last = n;
            last.count++;
          } else runs.push({ first: n, last: n, count: 1 });
        }
        expect(s.blankRuns).toEqual(runs);
        expect(s.issues.filter((i) => i.type === 'blank-lines').map((i) => ({ first: i.position, last: i.lastPosition, count: i.lineCount }))).toEqual(runs);
        for (const run of runs) expect(run.count).toBe(run.last - run.first + 1);
        // Entries are separated by at least one non-blank line.
        for (let i = 1; i < runs.length; i++) expect(runs[i]!.first).toBeGreaterThan(runs[i - 1]!.last + 1);
      }),
      NUM_RUNS,
    );
  });

  it('[8.14] a single blank line has count 1', () => {
    const s = build('{"a":1}\n\n{"b":2}\n');
    expect(s.blankRuns).toEqual([{ first: 1, last: 1, count: 1 }]);
  });
});
