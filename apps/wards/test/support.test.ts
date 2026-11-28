import fc from 'fast-check';
import { validateEvents } from '@spectertrace/core';
import { describe, expect, it } from 'vitest';
import { arbCandidateText, arbDivergenceResult, arbEventsFor, arbRowSpec, arbRuleSet, arbVerdict, CANNOT_ASSESS_CODES, VERDICT_EFFECTS } from './support/arb';

describe('[13.6] generators', () => {
  it('[13.6] a generated DivergenceResult satisfies its own consistency rules', () => {
    fc.assert(
      fc.property(arbDivergenceResult, (result) => {
        const { rows } = result;
        rows.forEach((row, i) => {
          expect(row.index).toBe(i);
          if (row.differs) {
            expect(row.comparable).toBe(true);
            expect(row.a.status === 'effect' && row.b.status === 'effect' && row.a.effect !== row.b.effect).toBe(true);
          }
          if (row.comparable) expect(row.request).not.toBeNull();
          expect(row.notComparableReason === null).toBe(row.comparable);
        });
        const first = rows.findIndex((r) => r.differs);
        expect(result.firstDifference).toBe(first < 0 ? null : first);
        expect(result.differingCount).toBe(rows.filter((r) => r.differs).length);
        expect(result.notComparableCount).toBe(rows.filter((r) => !r.comparable).length);
      }),
    );
  });

  it('[13.6] generated Events pass validateEvents', () => {
    fc.assert(
      fc.property(fc.array(arbRowSpec, { maxLength: 6 }).chain((rows) => arbEventsFor(rows)), (events) => {
        expect(validateEvents(events)).toEqual([]);
      }),
    );
  });

  it('[13.6] verdicts cover every status, effect and code', () => {
    const seen = new Set<string>();
    fc.assert(
      fc.property(arbVerdict, (v) => {
        seen.add(v.status === 'effect' ? v.effect : v.code);
        if (v.status === 'effect' && v.effect === 'unanswered') expect(v.ruleEffect).toBe('ask');
      }),
      { numRuns: 600 },
    );
    for (const name of [...VERDICT_EFFECTS, ...CANNOT_ASSESS_CODES]) expect(seen.has(name), name).toBe(true);
  });

  it('[13.6] generators shrink (smoke)', () => {
    const text = fc.check(
      fc.property(arbCandidateText, (t) => t.length < 5),
      { numRuns: 200, seed: 7 },
    );
    // The text shrinks to the first well-formed example, not to a random long string.
    expect(text.failed).toBe(true);
    if (text.failed) expect(String(text.counterexample?.[0]).startsWith('rules:\n')).toBe(true);
    const set = fc.check(
      fc.property(arbRuleSet, (rs) => rs.rules.length < 1),
      { numRuns: 200, seed: 7 },
    );
    expect(set.failed).toBe(true);
    if (set.failed) expect(set.counterexample?.[0].rules).toHaveLength(1);
  });
});
