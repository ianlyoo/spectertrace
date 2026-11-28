import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { Mode, Request, Rule, Verdict } from '../src/index.js';
import { evaluateWith } from '../src/permissions/evaluate.js';
import { RECORDED_PROFILE } from '../src/permissions/recorded.js';
import { EFFECTS } from '../src/permissions/rules.js';
import { cite, loadTable } from './support/conformance.js';
import type { EffectRow } from './support/conformance.js';
import { citationProblems, replayRow } from './support/replay.js';
import { ruleSetOf } from './support/arbitraries-rules.js';
import { profileWith, filled } from './support/syntheticProfile.js';

// `evaluate` in a headless run (P5, task 37).
const NO_ORIGIN = { toolName: null, toolCallId: null, eventOrder: null } as const;
const PATHS = ['README.md', 'docs/a.txt', '.gitignore', 'src/x/y.ts', './src/a.ts', 'a/b/c/d.md'];
const PATTERNS = ['**', '*', 'docs/**', '*.md', 'src/*', '.*', '**/*.ts', 'README.md', '{src,docs}/**'];
const arbPoolRule: fc.Arbitrary<Rule> = fc.record({
  scope: fc.constantFrom('workspace', 'user'),
  capability: fc.constantFrom('fs_read', 'fs_write'),
  match: fc.option(fc.array(fc.constantFrom(...PATTERNS), { minLength: 1, maxLength: 3 }), { nil: null }),
  exclude: fc.array(fc.constantFrom(...PATTERNS), { maxLength: 2 }),
  effect: fc.constantFrom(...EFFECTS),
  position: fc.record({ line: fc.integer({ min: 1, max: 30 }) }),
});
const arbPoolRequest: fc.Arbitrary<Request> = fc.record({
  capability: fc.constantFrom('fs_read', 'fs_write'),
  path: fc.constantFrom<string | null>(...PATHS),
  command: fc.constant(null),
  workspaceRoot: fc.constant<string | null>('/workspace/project'),
  origin: fc.constant(NO_ORIGIN),
});
const table = loadTable();
const req = (over: Partial<Request> = {}): Request => ({ capability: 'fs_write', path: 'README.md', command: null, workspaceRoot: '/workspace/project', origin: NO_ORIGIN, ...over });
const rule = (over: Partial<Rule> = {}): Rule => ({ scope: 'workspace', capability: 'fs_write', match: ['README.md'], exclude: [], effect: 'allow', position: { line: 1 }, ...over });
const run = (rules: Rule[], mode: Mode, r: Request = req()): Verdict => evaluateWith(RECORDED_PROFILE, ruleSetOf(rules), r, mode);
const effect = (v: Verdict): Extract<Verdict, { status: 'effect' }> => {
  if (v.status !== 'effect') throw new Error(`cannot-assess ${v.code}: ${v.reason}`);
  return v;
};

describe('the recorded headless behaviour of evaluate', () => {
  it('[5.6] the profile says skipped and cites rows that exist', () => {
    expect(citationProblems(RECORDED_PROFILE, table)).toEqual([]);
    expect(RECORDED_PROFILE.headlessEvaluate).toMatchObject({ value: 'skipped', rows: ['CT-HEADLESS-008'] });
  });

  it(`${cite('CT-HEADLESS-008')} [5.6] an evaluate rule alone: the default decides (ask, unanswered), as with no rule`, () => {
    const r = replayRow(RECORDED_PROFILE, table.rows.find((x) => x.id === 'CT-HEADLESS-008') as EffectRow);
    expect(r.status, r.detail).toBe('match');
  });

  it('[5.6] interactive mode still returns evaluate', () => {
    expect(effect(run([rule({ effect: 'evaluate' })], 'interactive'))).toMatchObject({ effect: 'evaluate', ruleEffect: 'evaluate' });
  });

  it('[5.6, 5.7] headless: a skipped rule is not the decider, is not in alsoMatched, and the reason says it was skipped', () => {
    const v = effect(run([rule({ effect: 'evaluate' }), rule({ scope: 'user', effect: 'allow', match: ['**'] })], 'headless'));
    expect(v).toMatchObject({ effect: 'allow', ruleEffect: 'allow', alsoMatched: [] });
    expect(v.decidedBy?.scope).toBe('user');
    expect(v.reason).toMatch(/1 evaluate rule was skipped/);
    const alone = effect(run([rule({ effect: 'evaluate' })], 'headless'));
    expect(alone).toMatchObject({ effect: 'unanswered', ruleEffect: 'ask', decidedBy: null });
    expect(alone.reason).toMatch(/^no matching rule.*1 evaluate rule was skipped/);
  });

  it('[5.6] a profile that says evaluate or unanswered keeps its earlier behaviour', () => {
    const p = profileWith({ headlessEvaluate: filled('unanswered') });
    expect(effect(evaluateWith(p, ruleSetOf([rule({ effect: 'evaluate' })]), req(), 'headless')).effect).toBe('unanswered');
  });

  it('P-6 [5.6, 5.7, 5.8, 9.7] headless equals interactive for the rules without their evaluate rules, with ask replaced by unanswered', () => {
    fc.assert(
      fc.property(fc.array(arbPoolRule, { maxLength: 6 }), arbPoolRequest, (rules, r) => {
        const h = evaluateWith(RECORDED_PROFILE, ruleSetOf(rules), r, 'headless');
        const i = evaluateWith(RECORDED_PROFILE, ruleSetOf(rules.filter((x) => x.effect !== 'evaluate')), r, 'interactive');
        if (h.status !== 'effect' || i.status !== 'effect') {
          expect(h.status).toBe(i.status);
          return;
        }
        expect(h.effect).not.toBe('ask');
        expect(h.effect).not.toBe('evaluate');
        expect(h.effect).toBe(i.effect === 'ask' ? 'unanswered' : i.effect);
        expect(h.decidedBy).toEqual(i.decidedBy);
        expect(h.alsoMatched).toEqual(i.alsoMatched);
      }),
    );
  });
});
