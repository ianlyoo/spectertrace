import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parsePermissions, ruleKey } from '../../src/core';
import type { Verdict } from '../../src/core';
import { cellOf, NO_RULE_TEXT, UNANSWERED_GLOSS, WORD_LOOKS } from '../../src/model/verdict';
import type { Word } from '../../src/model/verdict';
import { parseCandidate } from '../../src/rules/candidate';
import { arbVerdict, CANNOT_ASSESS_CODES } from '../support/arb';

const none = parseCandidate('A', '', null);
const effect = (e: 'allow' | 'ask' | 'deny' | 'evaluate' | 'unanswered', extra: Partial<Extract<Verdict, { status: 'effect' }>> = {}): Verdict => ({
  status: 'effect',
  effect: e,
  mode: e === 'unanswered' ? 'headless' : 'interactive',
  ruleEffect: e === 'unanswered' ? 'ask' : e,
  decidedBy: null,
  alsoMatched: [],
  reason: 'because',
  invalidRulesPresent: false,
  unmodelledPresent: false,
  ...extra,
});

// What Wards itself writes in a cell, apart from Core's reason.
const ownText = (v: Verdict): string => {
  const c = cellOf(v, none);
  return [c.label, c.gloss ?? '', c.ruleEffectText ?? '', c.decidedBy].join(' ');
};

describe('verdict words', () => {
  it('P-W12 [4.4, 4.5, 4.6] cellOf is defined for every generated verdict; Cannot assess carries Core\'s reason', () => {
    fc.assert(
      fc.property(arbVerdict, (v) => {
        const c = cellOf(v, none);
        expect(c.word).toBe(v.status === 'effect' ? v.effect : 'cannot-assess');
        expect(c.reason).toBe(v.reason);
        expect(c.invalidRulesPresent).toBe(v.invalidRulesPresent);
        expect(c.unmodelledPresent).toBe(v.unmodelledPresent);
        if (v.status === 'cannot-assess') expect(c.label).toBe('Cannot assess');
      }),
    );
  });

  it('P-W12 [4.4, 4.6] labels, glyph and border class names are pairwise different; evaluate reads "Kiro decides at run time"', () => {
    const words = Object.keys(WORD_LOOKS) as Word[];
    for (const field of ['label', 'glyph', 'border'] as const) {
      expect(new Set(words.map((w) => WORD_LOOKS[w][field])).size, field).toBe(words.length);
    }
    expect(cellOf(effect('evaluate'), none).label).toBe('Kiro decides at run time');
    expect(cellOf(effect('allow'), none).label).toBe('allow');
    expect(cellOf(effect('ask'), none).label).toBe('ask');
    expect(cellOf(effect('deny'), none).label).toBe('deny');
  });

  it('[6.9] unanswered is not worded as a denial', () => {
    const c = cellOf(effect('unanswered'), none);
    expect(c.label).toBe('unanswered');
    expect(c.gloss).toBe(UNANSWERED_GLOSS);
    expect(c.ruleEffect).toBe('ask');
    expect(c.ruleEffectText).toBe('the rule says ask');
    expect(ownText(effect('unanswered'))).not.toMatch(/denied|blocked|rejected/i);
    const d = cellOf(effect('deny'), none);
    expect(d.label).toBe('deny');
    expect(d.gloss).toBeNull();
    expect(d.ruleEffectText).toBeNull();
  });

  it('P-W12 [6.9] only unanswered carries the sentence, and none of the words that Wards writes name a denial for it', () => {
    fc.assert(
      fc.property(arbVerdict, (v) => {
        const c = cellOf(v, none);
        expect(c.gloss !== null).toBe(c.word === 'unanswered');
        if (c.word === 'unanswered') expect(ownText(v)).not.toMatch(/denied|blocked|rejected|\bdeny\b/i);
      }),
    );
  });

  it('[4.4] a refused file is worded as its own thing, not as deny or unanswered', () => {
    const { ruleSet } = parsePermissions('rules:\n  - capability: fs_write\n    match: "**"\n    effect: allow\n', 'A');
    expect(ruleSet.refusal).toBeDefined();
    const v: Verdict = { ...(effect('deny') as Extract<Verdict, { status: 'effect' }>), effect: 'refused-file', ruleEffect: 'deny' };
    const c = cellOf(v, none);
    expect(c.word).toBe('refused-file');
    expect(c.label).toBe('file refused');
    expect(c.gloss).toBeNull();
    expect(c.label).not.toMatch(/^(deny|unanswered)$/);
  });

  it('[8.4] conformance-pending shows as Cannot assess with Core\'s reason, not a default', () => {
    expect(CANNOT_ASSESS_CODES).toContain('conformance-pending');
    const v: Verdict = { status: 'cannot-assess', code: 'conformance-pending', reason: 'P1 is pending', invalidRulesPresent: false, unmodelledPresent: false };
    const c = cellOf(v, none);
    expect(c.label).toBe('Cannot assess');
    expect(c.reason).toBe('P1 is pending');
    expect(c.decidedBy).not.toBe(NO_RULE_TEXT);
    expect(c.ruleEffect).toBeNull();
  });

  it('[4.7] the decided-by text names the candidate and the line, or the built-in default', () => {
    const cand = parseCandidate('A', 'rules:\n  - capability: fs_write\n    effect: ask\n', null);
    const entry = cand.entries[0]!;
    const key = ruleKey(entry.rule);
    const c = cellOf(effect('ask', { decidedBy: { scope: 'A', key, position: 2 } }), cand);
    expect(c.decidedBy).toBe('A line 2');
    expect(c.rule).toBe(entry);
    const unknownKey = cellOf(effect('ask', { decidedBy: { scope: 'B', key: 'nope', position: 7 } }), cand);
    expect(unknownKey.decidedBy).toBe('B line 7');
    expect(unknownKey.rule).toBeNull();
    expect(cellOf(effect('allow'), cand).decidedBy).toBe(NO_RULE_TEXT);
  });
});
