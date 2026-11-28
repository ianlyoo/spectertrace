// Verdict words (4.4 to 4.8, 6.9, design 4.2). `cellOf` turns Core's Verdict into what a cell shows. It reads the
// Verdict; it never decides one.
import { ruleKey } from '../core';
import type { Effect, Verdict } from '../core';
import type { Candidate, RuleEntry } from '../rules/candidate';

export type Word = 'allow' | 'ask' | 'deny' | 'evaluate' | 'unanswered' | 'refused-file' | 'cannot-assess';
export type Tone = 'allow' | 'ask' | 'deny' | 'evaluate' | 'unanswered' | 'none';

export interface CellView {
  readonly kind: 'effect' | 'cannot-assess';
  readonly word: Word;
  // The words shown.
  readonly label: string;
  readonly tone: Tone;
  // Class names for the glyph and the border. They differ for every word, so the words are told apart without colour.
  readonly glyph: string;
  readonly border: string;
  // Core's `ruleEffect`: `ask` under `unanswered`. Null when there is no effect.
  readonly ruleEffect: Effect | null;
  // "the rule says ask", only where the winning effect was turned into `unanswered`.
  readonly ruleEffectText: string | null;
  // The fixed sentence that precedes Core's reason for `unanswered`; null for every other word.
  readonly gloss: string | null;
  readonly decidedBy: string;
  // The rule behind `decidedBy`, when it is one of the candidate's entries.
  readonly rule: RuleEntry | null;
  // Core's reason, verbatim.
  readonly reason: string;
  readonly invalidRulesPresent: boolean;
  readonly unmodelledPresent: boolean;
}

export const UNANSWERED_GLOSS = 'The call does not run because nobody could answer the prompt.';
export const NO_RULE_TEXT = "no rule matched: Kiro's built-in default";
export const NOT_ASSESSED_TEXT = 'not assessed: no rule was applied';

interface Look {
  readonly label: string;
  readonly tone: Tone;
  readonly glyph: string;
  readonly border: string;
}

const LOOKS: Record<Word, Look> = {
  allow: { label: 'allow', tone: 'allow', glyph: 'glyph-tick', border: 'border-solid' },
  ask: { label: 'ask', tone: 'ask', glyph: 'glyph-question', border: 'border-dotted' },
  deny: { label: 'deny', tone: 'deny', glyph: 'glyph-square-filled', border: 'border-solid-heavy' },
  evaluate: { label: 'Kiro decides at run time', tone: 'evaluate', glyph: 'glyph-diamond', border: 'border-double' },
  unanswered: { label: 'unanswered', tone: 'unanswered', glyph: 'glyph-circle-open', border: 'border-dashed' },
  // Kiro refused the whole permissions file and denies every tool call: not a rule's deny, not an unanswered ask.
  'refused-file': { label: 'file refused', tone: 'deny', glyph: 'glyph-cross', border: 'border-ridge' },
  'cannot-assess': { label: 'Cannot assess', tone: 'none', glyph: 'glyph-dash', border: 'border-none' },
};

export const WORD_LOOKS: Readonly<Record<Word, Look>> = LOOKS;

export function cellOf(verdict: Verdict, candidate: Pick<Candidate, 'entries'>): CellView {
  const flags = { invalidRulesPresent: verdict.invalidRulesPresent, unmodelledPresent: verdict.unmodelledPresent };
  if (verdict.status === 'cannot-assess') {
    return { kind: 'cannot-assess', word: 'cannot-assess', ...LOOKS['cannot-assess'], ruleEffect: null, ruleEffectText: null, gloss: null, decidedBy: NOT_ASSESSED_TEXT, rule: null, reason: verdict.reason, ...flags };
  }
  const word: Word = verdict.effect;
  const ref = verdict.decidedBy;
  const rule = ref === null ? null : (candidate.entries.find((e) => ruleKey(e.rule) === ref.key) ?? null);
  return {
    kind: 'effect',
    word,
    ...LOOKS[word],
    ruleEffect: verdict.ruleEffect,
    ruleEffectText: word === 'unanswered' ? `the rule says ${verdict.ruleEffect}` : null,
    gloss: word === 'unanswered' ? UNANSWERED_GLOSS : null,
    decidedBy: ref === null ? NO_RULE_TEXT : `${ref.scope} line ${ref.position}`,
    rule,
    reason: verdict.reason,
    ...flags,
  };
}
