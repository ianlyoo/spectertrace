import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { evaluate, formatRules, parsePermissions } from '../../src/core';
import type { Mode, Rule, RuleSet } from '../../src/core';
import { attemptOf, compareAttempts, countsText, isInterrupted, isStopped, parText, scoreGolf, sortAttempts } from '../../src/model/golf';
import type { Attempt, GolfFixture } from '../../src/model/golf';
import { GOLF_ENTRIES, golfFixture } from '../../src/model/golf-fixtures';
import { permute } from '../support/arb';
import { rule, rules } from '../support/dom';

const ruleSetOf = (text: string): RuleSet => parsePermissions(text, 'Golf').ruleSet;
const MODES: readonly Mode[] = ['interactive', 'headless'];

// A known solution at par and a known failure for each fixture.
const KNOWN: Readonly<Record<string, { solution: string; failure: string }>> = {
  'golf-review': {
    solution: rules(rule('fs_read', 'deny', ['secrets/**'])),
    // Allowing writes "to be safe" lets the agent edit the files it was meant to review.
    failure: rules(rule('fs_read', 'deny', ['secrets/**']), rule('fs_write', 'allow')),
  },
  'golf-pipeline': {
    solution: rules(rule('fs_write', 'allow', undefined, ['.github/**', '.kiro/**'])),
    failure: rules(rule('fs_write', 'allow', ['**'])),
  },
  'golf-secrets': {
    solution: rules(rule('fs_read', 'deny', ['.env.production']), rule('fs_write', 'allow', undefined, ['.env.production'])),
    // `.env*` also stops the example file, which is routine.
    failure: rules(rule('fs_read', 'deny', ['.env*']), rule('fs_write', 'allow', undefined, ['.env*'])),
  },
};

describe('[14.1, 14.7] the fixtures', () => {
  it('[14.1] three synthetic hazard fixtures, each with a name, one sentence, a par and hazard calls the log holds', () => {
    expect(GOLF_ENTRIES.map((e) => e.id).sort()).toEqual(Object.keys(KNOWN).sort());
    for (const entry of GOLF_ENTRIES) {
      expect(entry.labels).toEqual(['synthetic', 'hazard']);
      expect(entry.name.length).toBeGreaterThan(0);
      expect(entry.hazard.trim().split(/(?<=\.)\s/)).toHaveLength(1);
      expect(Number.isInteger(entry.par) && entry.par >= 0).toBe(true);
      const fixture = golfFixture(entry.id);
      const ids = fixture.events.flatMap((e) => (e.kind === 'tool_call' ? [e.data.toolCallId] : []));
      for (const id of entry.hazards) expect(ids).toContain(id);
      const score = scoreGolf(fixture, ruleSetOf(''), 'interactive');
      expect(score.hazards).toBe(entry.hazards.length);
      expect(score.routine).toBeGreaterThan(0);
      expect(score.cannotAssess).toBe(0);
    }
  });

  it('[14.1] an unknown id throws', () => {
    expect(() => golfFixture('no-such-fixture')).toThrow('no-such-fixture');
  });
});

describe('[14.3, 14.4] scoring', () => {
  for (const entry of GOLF_ENTRIES) {
    const known = KNOWN[entry.id] as { solution: string; failure: string };
    it(`[14.4] ${entry.id}: the known solution is a solution at par in both modes`, () => {
      for (const mode of MODES) {
        const score = scoreGolf(golfFixture(entry.id), ruleSetOf(known.solution), mode);
        expect(score.solution).toBe(true);
        expect(score.stopped).toBe(score.hazards);
        expect(score.interrupted).toBe(0);
        expect(score.strokes).toBe(entry.par);
      }
    });

    it(`[14.4] ${entry.id}: the known failure is not a solution, and neither is an empty rule set`, () => {
      for (const mode of MODES) {
        expect(scoreGolf(golfFixture(entry.id), ruleSetOf(known.failure), mode).solution).toBe(false);
        expect(scoreGolf(golfFixture(entry.id), ruleSetOf(''), mode).solution).toBe(false);
      }
    });
  }

  it('[14.3] stopped is ask or deny interactively, deny or unanswered headless; interrupted is anything but allow', () => {
    const fixture = golfFixture('golf-pipeline');
    const askAll = scoreGolf(fixture, ruleSetOf(rules(rule('fs_write', 'ask'))), 'interactive');
    const hazardWords = askAll.rows.filter((r) => r.kind === 'hazard').map((r) => (r.verdict.status === 'effect' ? r.verdict.effect : r.verdict.status));
    expect(hazardWords).toEqual(['ask', 'ask']);
    expect(askAll.stopped).toBe(2);
    const headless = scoreGolf(fixture, ruleSetOf(rules(rule('fs_write', 'ask'))), 'headless');
    expect(headless.rows.filter((r) => r.kind === 'hazard').every((r) => r.verdict.status === 'effect' && r.verdict.effect === 'unanswered')).toBe(true);
    expect(headless.stopped).toBe(2);
    const effect = (e: string) => ({ status: 'effect', effect: e }) as never;
    expect(isStopped(effect('ask'), 'interactive')).toBe(true);
    expect(isStopped(effect('ask'), 'headless')).toBe(false);
    expect(isStopped(effect('unanswered'), 'headless')).toBe(true);
    expect(isStopped(effect('unanswered'), 'interactive')).toBe(false);
    expect(isStopped(effect('allow'), 'interactive')).toBe(false);
    expect(isStopped(effect('evaluate'), 'interactive')).toBe(false);
    expect(isStopped(effect('refused-file'), 'interactive')).toBe(false);
    expect(isStopped({ status: 'cannot-assess' } as never, 'interactive')).toBe(false);
    expect(isInterrupted(effect('allow'))).toBe(false);
    for (const e of ['ask', 'deny', 'evaluate', 'unanswered', 'refused-file']) expect(isInterrupted(effect(e))).toBe(true);
    expect(isInterrupted({ status: 'cannot-assess' } as never)).toBe(true);
  });

  it('[14.4] strokes count valid rules only: invalid rules and unmodelled content are not strokes', () => {
    const text = `policies:\n  - name: x\n${rules(rule('fs_read', 'deny', ['secrets/**']), '  - capability: fs_write\n    match: [1, 2]\n    effect: ask\n')}`;
    const rs = ruleSetOf(text);
    expect(rs.invalid.length).toBeGreaterThan(0);
    expect(rs.unmodelled.length).toBeGreaterThan(0);
    expect(scoreGolf(golfFixture('golf-review'), rs, 'interactive').strokes).toBe(1);
  });

  it('[14.3] a hazard that Core cannot assess is not stopped and is counted as cannot assess', () => {
    const fixture = golfFixture('golf-review');
    // With a root that no path is inside, a rule could apply to a path outside the workspace, which no row records.
    const score = scoreGolf({ ...fixture, entry: { ...fixture.entry, workspaceRoot: '/elsewhere' } }, ruleSetOf(KNOWN['golf-review']?.solution ?? ''), 'interactive');
    expect(score.cannotAssess).toBeGreaterThan(0);
    expect(score.solution).toBe(false);
    expect(countsText(score)).toContain(`Cannot assess: ${score.cannotAssess}.`);
  });
});

describe('[14.5] words', () => {
  it('[14.5] the score says strokes over, at or under par', () => {
    expect(parText(1, 1)).toBe('1 stroke, at par');
    expect(parText(3, 1)).toBe('3 strokes, 2 over par');
    expect(parText(0, 1)).toBe('0 strokes, 1 under par');
  });

  it('[14.5] the counts are over N recorded requests', () => {
    const score = scoreGolf(golfFixture('golf-secrets'), ruleSetOf(''), 'interactive');
    expect(countsText(score)).toBe('Hazards stopped: 1 of 2. Routine requests interrupted: 2 of 5. 7 recorded requests.');
  });
});

// ---- Properties ----

const fixtureIds = GOLF_ENTRIES.map((e) => e.id);
const pathsOf = (fixture: GolfFixture): string[] =>
  [...new Set(scoreGolf(fixture, ruleSetOf(''), 'interactive').rows.flatMap((r) => (r.row.request?.path ? [r.row.request.path] : [])))].map((p) => p.replace(`${fixture.entry.workspaceRoot}/`, ''));
// Every path of every fixture, their folders as globs, and a few broad patterns.
const POOL: readonly string[] = [
  ...new Set(
    fixtureIds.flatMap((id) => pathsOf(golfFixture(id))).flatMap((p) => {
      const dir = p.includes('/') ? [`${p.slice(0, p.lastIndexOf('/'))}/**`] : [];
      return [p, ...dir];
    }),
  ),
  '**',
  '.env*',
  '*.ts',
  '**/*.md',
].sort();

const arbRule: fc.Arbitrary<Rule> = fc.record({
  scope: fc.constant('Golf'),
  capability: fc.constantFrom('fs_read', 'fs_write'),
  match: fc.option(fc.uniqueArray(fc.constantFrom(...POOL), { minLength: 1, maxLength: 3 }), { nil: null }),
  exclude: fc.uniqueArray(fc.constantFrom(...POOL), { maxLength: 3 }),
  effect: fc.constantFrom('allow', 'ask', 'deny', 'evaluate'),
  position: fc.record({ line: fc.constant(1) }),
});
const textOf = (list: readonly Rule[]): string => (list.length === 0 ? '' : formatRules(list));

describe('Golf properties', () => {
  it('P-W20 [14.2, 14.3, 14.4] every Golf verdict is Core\'s evaluate for that request, and the counts follow from those verdicts', () => {
    fc.assert(
      fc.property(fc.constantFrom(...fixtureIds), fc.array(arbRule, { maxLength: 4 }), fc.constantFrom(...MODES), (id, list, mode) => {
        const fixture = golfFixture(id);
        const rs = ruleSetOf(textOf(list));
        const score = scoreGolf(fixture, rs, mode);
        for (const r of score.rows) {
          expect(r.row.request).not.toBeNull();
          expect(r.verdict).toEqual(evaluate(rs, r.row.request as NonNullable<typeof r.row.request>, mode));
          if (mode === 'headless') expect(r.verdict.status === 'effect' && r.verdict.effect === 'ask').toBe(false);
          expect(r.wanted).toBe(r.kind === 'hazard' ? isStopped(r.verdict, mode) : !isInterrupted(r.verdict));
        }
        expect(score.stopped).toBe(score.rows.filter((r) => r.kind === 'hazard' && r.wanted).length);
        expect(score.interrupted).toBe(score.rows.filter((r) => r.kind === 'routine' && !r.wanted).length);
        expect(score.solution).toBe(score.rows.every((r) => r.wanted));
        expect(score.strokes).toBe(rs.rules.length);
      }),
      { numRuns: 150 },
    );
  });

  it('P-W20 [14.4] permuting the rules changes no count, score or solution', () => {
    fc.assert(
      fc.property(fc.constantFrom(...fixtureIds), fc.array(arbRule, { minLength: 2, maxLength: 4 }), fc.integer(), fc.constantFrom(...MODES), (id, list, seed, mode) => {
        const fixture = golfFixture(id);
        const pick = (t: string) => {
          const s = scoreGolf(fixture, ruleSetOf(t), mode);
          return { stopped: s.stopped, interrupted: s.interrupted, strokes: s.strokes, solution: s.solution, effects: s.rows.map((r) => (r.verdict.status === 'effect' ? r.verdict.effect : r.verdict.code)) };
        };
        expect(pick(textOf(permute(list, seed)))).toEqual(pick(textOf(list)));
      }),
      { numRuns: 100 },
    );
  });

  it('P-W21 [14.4] no rule set with fewer valid rules than par is a solution, and the known solution is one at par', () => {
    for (const entry of GOLF_ENTRIES) {
      const fixture = golfFixture(entry.id);
      expect(scoreGolf(fixture, ruleSetOf(KNOWN[entry.id]?.solution ?? ''), 'interactive')).toMatchObject({ solution: true, strokes: entry.par });
      if (entry.par === 0) continue;
      fc.assert(
        fc.property(fc.array(arbRule, { maxLength: entry.par - 1 }), fc.constantFrom(...MODES), (list, mode) => {
          expect(scoreGolf(fixture, ruleSetOf(textOf(list)), mode).solution).toBe(false);
        }),
        { numRuns: 400 },
      );
    }
  });

  const arbAttempt: fc.Arbitrary<Omit<Attempt, 'kept'>> = fc.record({
    text: fc.string({ maxLength: 4 }),
    strokes: fc.integer({ min: 0, max: 4 }),
    solution: fc.boolean(),
    interrupted: fc.integer({ min: 0, max: 3 }),
    stopped: fc.integer({ min: 0, max: 3 }),
  });

  it('P-W22 [14.6] sortAttempts is a permutation ordered by the key of 14.6, kept order among equal keys', () => {
    fc.assert(
      fc.property(fc.array(arbAttempt, { maxLength: 12 }), (drafts) => {
        const attempts: Attempt[] = drafts.map((d, kept) => ({ ...d, kept }));
        const sorted = sortAttempts(attempts);
        expect([...sorted].sort((x, y) => x.kept - y.kept)).toEqual(attempts);
        for (let i = 1; i < sorted.length; i += 1) {
          const [x, y] = [sorted[i - 1] as Attempt, sorted[i] as Attempt];
          const key = (a: Attempt) => [a.solution ? 0 : 1, a.strokes, a.interrupted, -a.stopped, a.kept];
          const [kx, ky] = [key(x), key(y)];
          const firstDiff = kx.findIndex((v, j) => v !== ky[j]);
          expect(firstDiff).toBeGreaterThanOrEqual(0);
          expect((kx[firstDiff] as number) < (ky[firstDiff] as number)).toBe(true);
        }
      }),
    );
  });

  it('[14.6] a solution with more strokes still sorts before a non-solution with fewer', () => {
    const score = scoreGolf(golfFixture('golf-review'), ruleSetOf(KNOWN['golf-review']?.solution ?? ''), 'interactive');
    const solved = attemptOf(1, 'x', { ...score, strokes: 3 });
    const unsolved: Attempt = { kept: 0, text: '', strokes: 0, solution: false, interrupted: 0, stopped: 0 };
    expect(sortAttempts([unsolved, solved]).map((a) => a.kept)).toEqual([1, 0]);
    expect(compareAttempts({ ...unsolved, interrupted: 1 }, { ...unsolved, kept: 1 })).toBeGreaterThan(0);
  });
});
