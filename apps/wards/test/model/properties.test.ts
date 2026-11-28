// Properties that run through Core's real parser and `diverge` (22.2). They fail, rather than pass without meaning, while
// the profile still lists P1 or P3 as pending.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { conformanceInfo, diverge } from '../../src/core';
import type { DivergenceResult, Event, Mode } from '../../src/core';
import { buildView } from '../../src/model/view';
import type { View } from '../../src/model/view';
import { parseCandidate } from '../../src/rules/candidate';
import { arbCandidateText, arbRecordedLog, arbRuleSetOfEffects, arbTighten, eventsOfLog, permute, tighten, toText } from '../support/arb';

const ROOT = '/workspace/project';
const MODES: readonly Mode[] = ['interactive', 'headless'];

interface Run {
  readonly result: DivergenceResult;
  readonly view: View;
}

function run(textA: string, textB: string, events: readonly Event[], mode: Mode, nameA: 'A' | 'B' = 'A', nameB: 'A' | 'B' = 'B'): Run {
  const a = parseCandidate(nameA, textA, null);
  const b = parseCandidate(nameB, textB, null);
  const result = diverge({ a: a.ruleSet, b: b.ruleSet, events, mode });
  const session = { events, decisions: [] };
  return { result, view: buildView({ session, a, b, result, mode }) };
}

const effectOf = (v: DivergenceResult['rows'][number]['a']): string => (v.status === 'effect' ? v.effect : `cannot:${v.code}`);
const allowCount = (rows: DivergenceResult['rows'], side: 'a' | 'b'): number => rows.filter((r) => effectOf(r[side]) === 'allow').length;

describe('the profile behind the properties', () => {
  it('[13.6] P1 and P3 are filled, so the properties below are about real verdicts', () => {
    const pending = conformanceInfo().pending.map((p) => p.decision);
    expect(pending, 'the conformance profile still lists P1 or P3 as pending: the properties below would pass without checking anything').not.toContain('P1');
    expect(pending).not.toContain('P3');
  });

  it('[13.6] the generated logs reach real verdicts: some rows are allow, some are not', () => {
    const seen = new Set<string>();
    fc.assert(
      fc.property(arbRecordedLog, arbRuleSetOfEffects, (log, rules) => {
        const { result } = run(toText(rules), '', eventsOfLog(log), 'interactive');
        for (const r of result.rows) seen.add(effectOf(r.a));
      }),
      { numRuns: 150 },
    );
    expect(seen.has('allow')).toBe(true);
    expect([...seen].some((s) => s === 'ask' || s === 'deny')).toBe(true);
  });
});

describe('P-W1 tightening', () => {
  it('P-W1 [13.6] tightening one rule never increases the number of allow rows, in both modes', () => {
    fc.assert(
      fc.property(arbTighten, arbRecordedLog, ({ rules, op, pick }, log) => {
        const events = eventsOfLog(log);
        const tighter = tighten(rules, op, pick);
        for (const mode of MODES) {
          const { result } = run(toText(tighter), toText(rules), events, mode);
          expect(allowCount(result.rows, 'a')).toBeLessThanOrEqual(allowCount(result.rows, 'b'));
        }
      }),
      { numRuns: 300 },
    );
  });
});

describe('P-W2 rule order', () => {
  it('P-W2 [13.6] the same rules in another order change no effect, no deciding rule, no point and no count', () => {
    fc.assert(
      fc.property(arbRuleSetOfEffects, arbRuleSetOfEffects, fc.nat(), arbRecordedLog, fc.constantFrom(...MODES), (a, b, seed, log, mode) => {
        const events = eventsOfLog(log);
        const first = run(toText(a), toText(b), events, mode);
        const second = run(toText(permute(a, seed)), toText(permute(b, seed + 1)), events, mode);
        const shape = (r: Run) => r.result.rows.map((row) => [effectOf(row.a), effectOf(row.b), row.a.status === 'effect' ? (row.a.decidedBy?.key ?? null) : null, row.b.status === 'effect' ? (row.b.decidedBy?.key ?? null) : null]);
        expect(shape(second)).toEqual(shape(first));
        expect(second.view.point).toEqual(first.view.point);
        expect(second.view.summary.counted).toEqual(first.view.summary.counted);
        expect(second.result.differingCount).toBe(first.result.differingCount);
      }),
      { numRuns: 200 },
    );
  });
});

describe('P-W3 headless', () => {
  const noEvaluate = (rules: readonly { readonly effect: string }[]): boolean => rules.every((r) => r.effect !== 'evaluate');

  function check(a: string, b: string, events: readonly Event[], equalToInteractive: boolean): void {
    const interactive = run(a, b, events, 'interactive');
    const headless = run(a, b, events, 'headless');
    expect(headless.result.rows).toHaveLength(interactive.result.rows.length);
    headless.result.rows.forEach((row, i) => {
      const before = interactive.result.rows[i]!;
      for (const side of ['a', 'b'] as const) {
        const h = row[side];
        const t = before[side];
        expect(effectOf(h)).not.toBe('ask');
        if (!equalToInteractive) continue;
        expect(effectOf(h)).toBe(effectOf(t) === 'ask' ? 'unanswered' : effectOf(t));
        if (h.status === 'effect' && t.status === 'effect') expect(h.ruleEffect).toBe(t.ruleEffect);
      }
    });
    for (const row of headless.view.rows) {
      expect(row.a.label).not.toBe('ask');
      expect(row.b.label).not.toBe('ask');
      for (const cell of [row.a, row.b]) {
        if (cell.word === 'unanswered') expect([cell.label, cell.gloss ?? '', cell.ruleEffectText ?? ''].join(' ')).not.toMatch(/denied|blocked|rejected/i);
      }
    }
  }

  it('P-W3 [13.6, 6.9] with the toggle on no cell says ask, and each row equals the interactive one with ask replaced by unanswered', () => {
    // Core does not run `evaluate` rules in a headless run (CT-HEADLESS-008), so a headless row legitimately differs from
    // the interactive one wherever an evaluate rule applies. The equality is checked on rule sets without one.
    fc.assert(
      fc.property(arbRuleSetOfEffects.filter(noEvaluate), arbRuleSetOfEffects.filter(noEvaluate), arbRecordedLog, (a, b, log) => check(toText(a), toText(b), eventsOfLog(log), true)),
      { numRuns: 200 },
    );
  });

  it('P-W3 [13.6, 6.9] with any rules, evaluate rules included, no headless cell says ask and unanswered is never worded as a denial', () => {
    fc.assert(
      fc.property(arbRuleSetOfEffects, arbRuleSetOfEffects, arbRecordedLog, (a, b, log) => check(toText(a), toText(b), eventsOfLog(log), false)),
      { numRuns: 200 },
    );
  });

  it('[6.9] regression: an evaluate rule is skipped in a headless run, so the row is not the interactive row with ask replaced', () => {
    const events = eventsOfLog(fc.sample(arbRecordedLog, { numRuns: 1, seed: 1 })[0] as string);
    const text = 'rules:\n  - capability: fs_read\n    effect: evaluate\n';
    const interactive = run(text, '', events, 'interactive').result.rows.map((r) => effectOf(r.a));
    const headless = run(text, '', events, 'headless').result.rows.map((r) => effectOf(r.a));
    expect(interactive).toContain('evaluate');
    expect(headless).not.toContain('evaluate');
  });
});

describe('P-W4 one row per call', () => {
  it('P-W4 [13.6, 4.1] for any texts and both modes there is one row per tool call, in order, and the count does not change', () => {
    fc.assert(
      fc.property(arbCandidateText, arbCandidateText, arbRecordedLog, (ta, tb, log) => {
        const events = eventsOfLog(log);
        const calls = events.flatMap((e) => (e.kind === 'tool_call' ? [e.data.toolCallId] : []));
        const expected = [...new Set(calls)];
        const baseline = run('', '', events, 'interactive');
        for (const mode of MODES) {
          const { view } = run(ta, tb, events, mode);
          expect(view.rows).toHaveLength(expected.length);
          expect(view.rows.length).toBe(baseline.view.rows.length);
          const ids = view.rows.map((r) => events.find((e) => e.kind === 'tool_call' && e.order === r.eventOrder)).map((e) => (e?.kind === 'tool_call' ? e.data.toolCallId : null));
          expect(ids).toEqual(expected);
        }
      }),
      { numRuns: 150 },
    );
  });
});

describe('P-W15 symmetry', () => {
  it('P-W15 [7.2, 7.3] swapping A and B gives the same point, the same k and n, and mirrored cells', () => {
    fc.assert(
      fc.property(arbRuleSetOfEffects, arbRuleSetOfEffects, arbRecordedLog, fc.constantFrom(...MODES), (a, b, log, mode) => {
        const events = eventsOfLog(log);
        const ab = run(toText(a), toText(b), events, mode, 'A', 'B');
        const ba = run(toText(b), toText(a), events, mode, 'A', 'B');
        expect(ba.view.point).toEqual(ab.view.point);
        expect([ba.view.summary.counted.k, ba.view.summary.counted.n]).toEqual([ab.view.summary.counted.k, ab.view.summary.counted.n]);
        ab.view.rows.forEach((row, i) => {
          const other = ba.view.rows[i]!;
          expect([other.a.word, other.b.word]).toEqual([row.b.word, row.a.word]);
          expect(other.differs).toBe(row.differs);
        });
      }),
      { numRuns: 200 },
    );
  });

  it('P-W15 [7.2, 7.3] equal rule texts give no point, except an unanswered one in headless', () => {
    fc.assert(
      fc.property(arbRuleSetOfEffects, arbRecordedLog, fc.constantFrom(...MODES), (rules, log, mode) => {
        const text = toText(rules);
        const { view } = run(text, text, eventsOfLog(log), mode);
        if (view.point !== null) {
          expect(mode).toBe('headless');
          expect(view.point.reason).toBe('unanswered');
        }
        expect(view.rows.some((r) => r.differs)).toBe(false);
      }),
      { numRuns: 200 },
    );
  });
});
