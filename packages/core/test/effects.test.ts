import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { Effect, Mode, Request, Rule, RuleSet, Verdict } from '../src/index.js';
import { evaluateWith } from '../src/permissions/evaluate.js';
import { PENDING } from '../src/permissions/profile.js';
import type { ConformanceProfile } from '../src/permissions/profile.js';
import { RECORDED_PROFILE } from '../src/permissions/recorded.js';
import { ruleKey } from '../src/permissions/rules.js';
import { EFFECTS } from '../src/permissions/rules.js';
import { arbMode, arbPermutationOf, arbRequest, arbRuleSetWithExtras, ruleSetOf } from './support/arbitraries-rules.js';
import { jsonEqual } from './support/jsonEqual.js';
import { withOptions } from './support/globOptions.js';
import { SYNTHETIC_TEST_PROFILE, filled, profileWith } from './support/syntheticProfile.js';

// Every profile value used here is invented to test the mechanism. It is NOT Kiro's behaviour.
const P = SYNTHETIC_TEST_PROFILE;
const NO_ORIGIN = { toolName: null, toolCallId: null, eventOrder: null } as const;
const req = (over: Partial<Request> = {}): Request => ({ capability: 'fs_write', path: 'README.md', command: null, workspaceRoot: '/workspace/project', origin: NO_ORIGIN, ...over });
const rule = (over: Partial<Rule> = {}): Rule => ({ scope: 'workspace', capability: 'fs_write', match: null, exclude: [], effect: 'allow', position: { line: 1 }, ...over });
// The profile of the tests that follow. The properties at the end run twice: under the synthetic profile, and under the
// recorded path and glob (task 34) with the synthetic remainder, so that the verdicts that wait for a case that no row covers
// are part of what they check.
let current: ConformanceProfile = P;
const run = (rules: Rule[], r: Request = req(), mode: Mode = 'interactive', profile = current): Verdict => evaluateWith(profile, ruleSetOf(rules), r, mode);

function effect(v: Verdict): Extract<Verdict, { status: 'effect' }> {
  if (v.status !== 'effect') throw new Error(`expected an effect, got cannot-assess ${v.code}: ${v.reason}`);
  return v;
}
function cannot(v: Verdict): Extract<Verdict, { status: 'cannot-assess' }> {
  if (v.status !== 'cannot-assess') throw new Error(`expected cannot-assess, got ${v.effect}`);
  return v;
}

const RANK: Record<string, number> = { evaluate: 0, allow: 1, ask: 2, unanswered: 2, deny: 3 };
const mostRestrictive = (a: Effect, b: Effect): Effect => ((RANK[a] as number) >= (RANK[b] as number) ? a : b);

describe('applicability (5.3)', () => {
  it('[5.3] a rule with no match applies to every path', () => {
    for (const path of ['README.md', 'a/b/c.ts', '.hidden', '/etc/passwd']) {
      expect(effect(run([rule({ effect: 'deny' })], req({ path }))).effect, path).toBe('deny');
    }
  });

  it('[5.3] a rule applies when some match glob matches, and not when none does', () => {
    const r = rule({ effect: 'deny', match: ['*.ts', '*.md'] });
    expect(effect(run([r], req({ path: 'README.md' }))).decidedBy?.key).toBe(ruleKey(r));
    expect(effect(run([r], req({ path: 'a.ts' }))).decidedBy?.key).toBe(ruleKey(r));
    expect(effect(run([r], req({ path: 'a.js' }))).decidedBy).toBeNull();
  });

  it('[5.3] an exclude glob stops the rule from applying, even when match matches', () => {
    const r = rule({ effect: 'deny', match: ['**'], exclude: ['docs/**', '*.md'] });
    expect(effect(run([r], req({ path: 'src/a.ts' }))).decidedBy).not.toBeNull();
    expect(effect(run([r], req({ path: 'docs/a.txt' }))).decidedBy).toBeNull();
    expect(effect(run([r], req({ path: 'README.md' }))).decidedBy).toBeNull();
  });

  it('[5.3] a rule with no match and an exclude applies except where the exclude matches', () => {
    const r = rule({ effect: 'deny', exclude: ['*.md'] });
    expect(effect(run([r], req({ path: 'a.ts' }))).decidedBy).not.toBeNull();
    expect(effect(run([r], req({ path: 'a.md' }))).decidedBy).toBeNull();
  });

  it('[5.3] a rule with an empty match list applies to every path, like one with no match, and is another rule by its key (CT-FILE-002)', () => {
    for (const path of ['README.md', 'a/b/c.ts', '.hidden']) {
      const v = effect(run([rule({ effect: 'deny', match: [] })], req({ path })));
      expect(v.effect, path).toBe('deny');
      expect(v.decidedBy?.key, path).toBe(ruleKey(rule({ effect: 'deny', match: [] })));
    }
    expect(ruleKey(rule({ match: [] }))).not.toBe(ruleKey(rule({ match: null })));
    const both = effect(run([rule({ scope: 'a', effect: 'deny', match: [] }), rule({ scope: 'b', effect: 'deny', match: null })]));
    expect(both.alsoMatched).toHaveLength(1);
  });

  it('[5.3] a rule for another capability never applies, shell rules included', () => {
    expect(effect(run([rule({ capability: 'fs_read', effect: 'deny' }), rule({ capability: 'shell', effect: 'deny' })])).decidedBy).toBeNull();
    expect(effect(run([rule({ capability: 'fs_read', effect: 'deny' })], req({ capability: 'fs_read' }))).effect).toBe('deny');
  });

  it('[5.1] the path is normalised before it is matched, and the rule sees the relative form of an absolute path', () => {
    const r = rule({ effect: 'deny', match: ['src/**'] });
    for (const path of ['src/a.ts', './src/a.ts', 'x/../src/a.ts', 'src//a.ts', '/workspace/project/src/a.ts', '/workspace/project/./src/a.ts']) {
      expect(effect(run([r], req({ path }))).decidedBy, path).not.toBeNull();
    }
    for (const path of ['other/src/a.ts', '/other/src/a.ts', '../src/a.ts']) expect(effect(run([r], req({ path }))).decidedBy, path).toBeNull();
  });

  it('[5.1] the glob dialect is the profile\'s: with dot protection a wildcard does not match a dotfile, without it does', () => {
    const r = rule({ effect: 'deny', match: ['*'] });
    const protectedProfile = profileWith({ glob: filled(withOptions({ dot: false })) });
    const openProfile = profileWith({ glob: filled(withOptions({ dot: true })) });
    expect(effect(run([r], req({ path: '.env' }), 'interactive', protectedProfile)).decidedBy).toBeNull();
    expect(effect(run([r], req({ path: '.env' }), 'interactive', openProfile)).decidedBy).not.toBeNull();
  });
});

describe('precedence (5.4)', () => {
  for (const a of EFFECTS) {
    for (const b of EFFECTS) {
      it(`[5.4] ${a} and ${b} together give ${mostRestrictive(a, b)}`, () => {
        const ra = rule({ scope: 'A', effect: a, match: ['*.md'], position: { line: 1 } });
        const rb = rule({ scope: 'B', effect: b, match: ['README.*'], position: { line: 2 } });
        for (const rules of [[ra, rb], [rb, ra]]) {
          const v = effect(run(rules));
          const expected = mostRestrictive(a, b);
          expect(v.effect).toBe(expected);
          expect(v.ruleEffect).toBe(expected);
          const decider = a === expected ? ra : rb;
          const other = decider === ra ? rb : ra;
          expect(v.decidedBy?.key).toBe(ruleKey(a === b ? (ruleKey(ra) < ruleKey(rb) ? ra : rb) : decider));
          expect(v.alsoMatched.map((x) => x.key)).toEqual([ruleKey(a === b ? (ruleKey(ra) < ruleKey(rb) ? rb : ra) : other)]);
        }
      });
    }
  }

  it('[5.4] deny beats ask beats allow beats evaluate, with all four present', () => {
    const rules = EFFECTS.map((e, i) => rule({ scope: `S${i}`, effect: e }));
    expect(effect(run(rules)).effect).toBe('deny');
    expect(effect(run(rules.filter((r) => r.effect !== 'deny'))).effect).toBe('ask');
    expect(effect(run(rules.filter((r) => r.effect === 'allow' || r.effect === 'evaluate'))).effect).toBe('allow');
    expect(effect(run(rules.filter((r) => r.effect === 'evaluate'))).effect).toBe('evaluate');
  });

  it('[5.4] the deciding rule is the one with the smallest key among those with the winning effect; the others are sorted by key', () => {
    const rules = [rule({ scope: 'C', effect: 'deny' }), rule({ scope: 'A', effect: 'deny' }), rule({ scope: 'B', effect: 'deny' }), rule({ scope: 'A0', effect: 'allow' })];
    const v = effect(run(rules));
    expect(v.decidedBy?.scope).toBe('A');
    const keys = v.alsoMatched.map((x) => x.key);
    expect(keys).toEqual([...keys].sort());
    expect(keys).toHaveLength(3);
    expect(v.alsoMatched.map((x) => x.scope).sort()).toEqual(['A0', 'B', 'C']);
  });

  it('[5.5] the scope labels the deciding rule and never changes the effect', () => {
    for (const [s1, s2] of [['workspace', 'user'], ['user', 'workspace'], ['x', 'y']] as const) {
      const v = effect(run([rule({ scope: s1, effect: 'allow' }), rule({ scope: s2, effect: 'deny' })]));
      expect(v.effect).toBe('deny');
      expect(v.decidedBy?.scope).toBe(s2);
      expect(v.alsoMatched.map((x) => x.scope)).toEqual([s1]);
    }
  });

  it('[5.4] a rule that repeats another is the same rule: it is not listed twice, and the earlier line is shown', () => {
    const a = rule({ effect: 'deny', position: { line: 9 } });
    const b = rule({ effect: 'deny', position: { line: 3 } });
    for (const rules of [[a, b], [b, a]]) {
      const v = effect(run(rules));
      expect(v.decidedBy?.position).toBe(3);
      expect(v.alsoMatched).toEqual([]);
    }
  });

  it('[5.4] the reason counts the rules that apply and names the winning effect', () => {
    expect(effect(run([rule({ effect: 'deny' })])).reason).toBe('the most restrictive effect among the 1 rule that applies is deny');
    expect(effect(run([rule({ effect: 'deny' }), rule({ scope: 'u', effect: 'allow' })])).reason).toMatch(/among the 2 rules that apply is deny/);
  });
});

describe('the evaluate effect (5.6)', () => {
  it('[5.6] is returned as evaluate with the reason "Kiro decides at run time", and is never simulated', () => {
    const v = effect(run([rule({ effect: 'evaluate' })]));
    expect(v.effect).toBe('evaluate');
    expect(v.ruleEffect).toBe('evaluate');
    expect(v.reason).toContain('Kiro decides at run time');
  });

  it('[5.6] in headless mode it follows the profile: unchanged when the profile says evaluate', () => {
    const v = effect(run([rule({ effect: 'evaluate' })], req(), 'headless'));
    expect(v.effect).toBe('evaluate');
    expect(v.reason).toContain('Kiro decides at run time');
  });

  it('[5.6] in headless mode it follows the profile: unanswered when the profile says so, with the rule effect kept', () => {
    const profile = profileWith({ headlessEvaluate: filled('unanswered') });
    const v = effect(run([rule({ effect: 'evaluate' })], req(), 'headless', profile));
    expect(v.effect).toBe('unanswered');
    expect(v.ruleEffect).toBe('evaluate');
  });

  it('[5.10] in headless mode with the field pending it is conformance-pending, naming P5, and only when evaluate wins', () => {
    const profile = profileWith({ headlessEvaluate: PENDING });
    const v = cannot(run([rule({ effect: 'evaluate' })], req(), 'headless', profile));
    expect(v.code).toBe('conformance-pending');
    expect(v.reason).toContain('decision P5');
    expect(effect(run([rule({ effect: 'evaluate' })], req(), 'interactive', profile)).effect).toBe('evaluate');
    expect(effect(run([rule({ effect: 'evaluate' }), rule({ scope: 'u', effect: 'allow' })], req(), 'headless', profile)).effect).toBe('allow');
    expect(effect(run([rule({ effect: 'deny' })], req(), 'headless', profile)).effect).toBe('deny');
  });
});

describe('headless mode (5.7, 5.8)', () => {
  const REASON = [/rule's effect|winning effect is ask/, /raises the permission request and cancels it/, /no interactive channel can answer/, /does not run/, /neither a deny by a rule nor a rejection by a person/];

  it('[5.7] a winning ask from a rule is unanswered, the rule effect stays ask, and the reason says what happened', () => {
    const v = effect(run([rule({ effect: 'ask' })], req(), 'headless'));
    expect(v.effect).toBe('unanswered');
    expect(v.ruleEffect).toBe('ask');
    for (const re of REASON) expect(v.reason).toMatch(re);
    expect(v.decidedBy).not.toBeNull();
  });

  it('[5.7] a winning ask from the built-in default is unanswered too, with no deciding rule', () => {
    const v = effect(run([], req({ capability: 'fs_write' }), 'headless'));
    expect(v.effect).toBe('unanswered');
    expect(v.ruleEffect).toBe('ask');
    expect(v.decidedBy).toBeNull();
    expect(v.reason).toMatch(/^no matching rule/);
    for (const re of REASON) expect(v.reason).toMatch(re);
  });

  it('[5.7] deny stays deny, and allow stays allow, in both modes', () => {
    for (const e of ['deny', 'allow'] as const) {
      for (const mode of ['interactive', 'headless'] as const) {
        const v = effect(run([rule({ effect: e })], req(), mode));
        expect(v.effect).toBe(e);
        expect(v.ruleEffect).toBe(e);
      }
    }
  });

  it('[5.7] an ask beaten by a deny is deny, and an ask beating an allow is unanswered', () => {
    expect(effect(run([rule({ effect: 'ask' }), rule({ scope: 'u', effect: 'deny' })], req(), 'headless')).effect).toBe('deny');
    expect(effect(run([rule({ effect: 'ask' }), rule({ scope: 'u', effect: 'allow' })], req(), 'headless')).effect).toBe('unanswered');
  });

  it('[5.7] interactive mode keeps ask', () => {
    const v = effect(run([rule({ effect: 'ask' })], req(), 'interactive'));
    expect(v.effect).toBe('ask');
    expect(v.mode).toBe('interactive');
    expect(v.reason).not.toMatch(/headless/);
  });

  it('[5.8] the Verdict carries its mode', () => {
    expect(effect(run([rule()], req(), 'headless')).mode).toBe('headless');
  });
});

describe('no rule applies (5.10)', () => {
  it('[5.10] the default of the profile decides, by capability and by inside or outside, and the reason says "no matching rule"', () => {
    const cases: [Request, Effect][] = [
      [req({ capability: 'fs_read', path: 'a.txt' }), 'allow'],
      [req({ capability: 'fs_read', path: '/etc/hosts' }), 'ask'],
      [req({ capability: 'fs_read', path: '../x' }), 'ask'],
      [req({ capability: 'fs_write', path: 'a.txt' }), 'ask'],
      [req({ capability: 'fs_write', path: '/etc/hosts' }), 'ask'],
    ];
    for (const [r, expected] of cases) {
      const v = effect(run([], r));
      expect(v.effect, `${r.capability} ${r.path}`).toBe(expected);
      expect(v.ruleEffect).toBe(expected);
      expect(v.decidedBy).toBeNull();
      expect(v.alsoMatched).toEqual([]);
      expect(v.reason).toMatch(/^no matching rule: Kiro's built-in default/);
      expect(v.reason).toContain(r.capability);
    }
  });

  it('[5.10] the reason names where the path is', () => {
    expect(effect(run([], req({ capability: 'fs_read', path: 'a' }))).reason).toContain('inside the workspace');
    expect(effect(run([], req({ capability: 'fs_read', path: '/etc/x' }))).reason).toContain('outside the workspace');
  });

  it('[5.10] rules for other capabilities, and rules that do not match, leave the default in charge', () => {
    const rules = [rule({ capability: 'fs_read', effect: 'deny' }), rule({ match: ['*.ts'], effect: 'deny' })];
    const v = effect(run(rules, req({ capability: 'fs_write', path: 'README.md' })));
    expect(v.decidedBy).toBeNull();
    expect(v.effect).toBe('ask');
  });

  it('[5.10] with the default pending it is conformance-pending and names P1, but only when no rule applies', () => {
    const profile = profileWith({ noMatch: PENDING });
    const v = cannot(run([], req(), 'interactive', profile));
    expect(v.code).toBe('conformance-pending');
    expect(v.reason).toContain('decision P1');
    expect(effect(run([rule({ effect: 'allow' })], req(), 'interactive', profile)).effect).toBe('allow');
  });

  it('[5.10] a capability that the default table does not list is conformance-pending, not a guess', () => {
    const profile = profileWith({ noMatch: filled({ fs_read: { inside: 'allow', outside: 'allow' } }) });
    const v = cannot(run([], req({ capability: 'fs_write' }), 'interactive', profile));
    expect(v.code).toBe('conformance-pending');
    expect(v.reason).toContain('fs_write');
    expect(effect(run([], req({ capability: 'fs_read' }), 'interactive', profile)).effect).toBe('allow');
  });

  it('[5.10] a capability name that is also an inherited object key is not read from the prototype', () => {
    const profile = profileWith({ capabilities: ['fs_read', 'constructor'] });
    expect(cannot(run([], req({ capability: 'constructor' }), 'interactive', profile)).code).toBe('conformance-pending');
  });

  it('[5.10] the default can be ask, deny or evaluate, and goes through the same Mode rules', () => {
    for (const e of EFFECTS) {
      const profile = profileWith({ noMatch: filled({ fs_write: { inside: e, outside: e } }) });
      const i = effect(run([], req(), 'interactive', profile));
      expect(i.effect).toBe(e);
      const h = effect(run([], req(), 'headless', profile));
      expect(h.effect).toBe(e === 'ask' ? 'unanswered' : e);
    }
  });
});

describe('what cannot be decided (5.2, 5.13, 5.18)', () => {
  it('[5.18] an absolute path with no workspace root is no-workspace-root, and an absolute path is fine with one', () => {
    const v = cannot(run([rule()], req({ path: '/etc/passwd', workspaceRoot: null })));
    expect(v.code).toBe('no-workspace-root');
    expect(effect(run([rule()], req({ path: '/etc/passwd' }))).effect).toBe('allow');
  });

  it('[5.18] a relative path needs no workspace root', () => {
    expect(effect(run([rule()], req({ workspaceRoot: null }))).effect).toBe('allow');
  });

  it('[5.1] a path that cannot be rewritten is bad-path, with the reason', () => {
    const v = cannot(run([rule()], req({ path: '~/x' })));
    expect(v.code).toBe('bad-path');
    expect(v.reason).toMatch(/home folder/);
  });

  it('[5.2] a match over the step budget is glob-budget and never "no match", in match and in exclude', () => {
    const long = 'a'.repeat(100_001);
    expect(cannot(run([rule({ effect: 'deny', match: ['**'] })], req({ path: long }))).code).toBe('glob-budget');
    expect(cannot(run([rule({ effect: 'deny', match: ['zzz'] })], req({ path: long }))).code).toBe('glob-budget');
    expect(cannot(run([rule({ effect: 'deny', exclude: ['**'] })], req({ path: long }))).code).toBe('glob-budget');
    // With no rule there is nothing to match, so the default decides.
    expect(effect(run([], req({ path: long }))).decidedBy).toBeNull();
  });

  it('[5.2] a rule for another capability is not matched, so it cannot run over the budget', () => {
    const long = 'a'.repeat(100_001);
    expect(effect(run([rule({ capability: 'fs_read', match: ['**'] })], req({ path: 'ok' }))).effect).toBe('ask');
    expect(cannot(run([rule({ capability: 'fs_read', match: ['**'] })], req({ capability: 'fs_read', path: long }))).code).toBe('glob-budget');
  });

  it('[5.13] a pattern that the profile dialect cannot read is bad-request and is never read as "no match"', () => {
    const v = cannot(run([rule({ match: ['['] })]));
    expect(v.code).toBe('bad-request');
    expect(v.reason).toMatch(/cannot be read under the glob dialect/);
    const literal = profileWith({ glob: filled(withOptions({ classes: false })) });
    expect(effect(run([rule({ match: ['['] })], req({ path: '[' }), 'interactive', literal)).decidedBy).not.toBeNull();
  });

  it('[5.13] a bad pattern in a rule of another capability does not matter', () => {
    expect(effect(run([rule({ capability: 'fs_read', match: ['['] })])).effect).toBe('ask');
  });

  it('[5.9] the same problem is reported whatever the order of the rules and patterns', () => {
    const long = 'a'.repeat(100_001);
    const a = rule({ scope: 'a', match: ['**'] });
    const b = rule({ scope: 'b', match: ['['] });
    expect(cannot(run([a, b], req({ path: 'x' }))).code).toBe('bad-request');
    expect(cannot(run([b, a], req({ path: 'x' }))).code).toBe('bad-request');
    expect(cannot(run([rule({ match: ['x', '['] })], req({ path: 'x' }))).code).toBe('bad-request');
    expect(cannot(run([rule({ match: ['[', 'x'] })], req({ path: 'x' }))).code).toBe('bad-request');
    expect(cannot(run([a, b], req({ path: long }))).code).toBe('glob-budget');
    // Two different problems in one rule: the patterns are tried in sorted order, so the report is the same for any order.
    expect(cannot(run([rule({ match: ['[', '**'] })], req({ path: long }))).code).toBe('glob-budget');
    expect(cannot(run([rule({ match: ['**', '['] })], req({ path: long }))).code).toBe('glob-budget');
  });

  it('[5.13] both flags are on the verdicts of this part too', () => {
    const rs: RuleSet = { rules: [rule({ effect: 'deny' })], invalid: [{ line: 3, reason: 'x' }], unmodelled: [{ kind: 'policies', line: 1, key: 'policies', reason: 'x' }] };
    for (const v of [evaluateWith(P, rs, req(), 'interactive'), evaluateWith(P, rs, req({ path: '~' }), 'interactive'), evaluateWith(P, rs, req({ path: 'a'.repeat(100_001) }), 'interactive')]) {
      expect(v.invalidRulesPresent).toBe(true);
      expect(v.unmodelledPresent).toBe(true);
    }
    const clean = effect(run([rule()]));
    expect(clean.invalidRulesPresent).toBe(false);
    expect(clean.unmodelledPresent).toBe(false);
  });

  it('[5.16] a rule set whose rules are not rules is bad-request, not a throw', () => {
    const hostile: unknown[] = [null, 1, 'x', [], {}, { capability: 'fs_write' }, { ...rule(), scope: 1 }, { ...rule(), position: null }, { ...rule(), position: { line: 'x' } }, { ...rule(), effect: 'maybe' }, { ...rule(), match: 'x' }, { ...rule(), exclude: 'x' }];
    for (const item of hostile) {
      const v = evaluateWith(P, { rules: [item as Rule], invalid: [], unmodelled: [] }, req(), 'interactive');
      expect(cannot(v).code).toBe('bad-request');
    }
  });

  it('[5.16] inherited properties of a rule are not read', () => {
    const proto = rule({ effect: 'deny' });
    const inherited = Object.create(proto) as Rule;
    expect(cannot(evaluateWith(P, { rules: [inherited], invalid: [], unmodelled: [] }, req(), 'interactive')).code).toBe('bad-request');
  });

  it('[5.16] the input is not changed', () => {
    const rules = [rule({ effect: 'deny', match: ['b', 'a'] }), rule({ scope: 'z', effect: 'allow', exclude: ['q', 'p'] })];
    const before = JSON.stringify(rules);
    const request = req();
    const requestBefore = JSON.stringify(request);
    run(rules, request);
    expect(JSON.stringify(rules)).toBe(before);
    expect(JSON.stringify(request)).toBe(requestBefore);
  });
});

// --- properties ---

const PATHS = ['README.md', 'docs/a.txt', '.gitignore', 'src/x/y.ts', 'src/a.ts', './src/a.ts', '/workspace/project/src/a.ts', '/etc/hosts', '../up.md', 'a/b/c/d.md'];
const PATTERNS = ['**', '*', 'docs/**', '*.md', 'src/*', '.*', '**/*.ts', 'README.md', 'src', '**/*.md', 'a/**/d.md', '{src,docs}/**'];
const arbPoolRule: fc.Arbitrary<Rule> = fc.record({
  scope: fc.constantFrom('workspace', 'user', 'A'),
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
  workspaceRoot: fc.constantFrom<string | null>('/workspace/project', null),
  origin: fc.constant(NO_ORIGIN),
});

const RECORDED_PATH_AND_GLOB = profileWith({ path: RECORDED_PROFILE.path, glob: RECORDED_PROFILE.glob, unverifiedFeatures: RECORDED_PROFILE.unverifiedFeatures });

describe.each([
  ['synthetic', P],
  ['recorded path and glob', RECORDED_PATH_AND_GLOB],
] as const)('properties under the %s profile', (_name, profile) => {
  beforeEach(() => {
    current = profile;
  });
  afterAll(() => {
    current = P;
  });

  it('P-5 [5.9, 9.6] permuting the rules gives the same verdict, whole', () => {
    fc.assert(
      fc.property(fc.array(arbPoolRule, { maxLength: 6 }).chain((rules) => fc.tuple(fc.constant(rules), arbPermutationOf(rules))), arbPoolRequest, arbMode, ([rules, permuted], r, mode) => {
        jsonEqual(run(rules, r, mode), run(permuted, r, mode));
      }),
    );
  });

  it('P-5 [5.9] permuting the patterns of a rule gives the same verdict', () => {
    fc.assert(
      fc.property(arbPoolRule, arbPoolRequest, arbMode, (base, r, mode) => {
        const flipped: Rule = { ...base, match: base.match === null ? null : [...base.match].reverse(), exclude: [...base.exclude].reverse() };
        jsonEqual(run([base], r, mode), run([flipped], r, mode));
      }),
    );
  });

  it('P-5 [5.9] a repeated rule changes nothing', () => {
    fc.assert(
      fc.property(fc.array(arbPoolRule, { maxLength: 5 }), arbPoolRequest, (rules, r) => {
        jsonEqual(run(rules, r), run([...rules, ...rules], r));
      }),
    );
  });

  it('P-6 [5.7, 5.8, 9.7] headless never returns ask, and is the interactive verdict with ask replaced by unanswered', () => {
    fc.assert(
      fc.property(fc.array(arbPoolRule, { maxLength: 6 }), arbPoolRequest, (rules, r) => {
        const i = run(rules, r, 'interactive');
        const h = run(rules, r, 'headless');
        if (i.status === 'cannot-assess' || h.status === 'cannot-assess') {
          expect(h.status).toBe(i.status);
          if (i.status === 'cannot-assess' && h.status === 'cannot-assess') expect(h.code).toBe(i.code);
          return;
        }
        expect(h.effect).not.toBe('ask');
        expect(h.effect).toBe(i.effect === 'ask' ? 'unanswered' : i.effect);
        expect(h.ruleEffect).toBe(i.ruleEffect);
        expect(h.decidedBy).toEqual(i.decidedBy);
        expect(h.alsoMatched).toEqual(i.alsoMatched);
        expect(i.effect === 'ask' || i.effect === ('unanswered' as string) ? true : h.reason === i.reason).toBe(true);
      }),
    );
  });

  it('P-6 [5.8] with any rule set, request and mode the effect is one of allow, deny, evaluate, unanswered, or ask in interactive mode only', () => {
    fc.assert(
      fc.property(arbRuleSetWithExtras, arbRequest, arbMode, (rs, r, mode) => {
        const v = evaluateWith(current, rs, r, mode);
        if (v.status === 'effect') {
          expect(['allow', 'deny', 'evaluate', 'unanswered', 'ask']).toContain(v.effect);
          if (mode === 'headless') expect(v.effect).not.toBe('ask');
          expect(v.mode).toBe(mode);
          expect(v.reason.length).toBeGreaterThan(0);
        } else {
          expect(v.reason.length).toBeGreaterThan(0);
        }
        expect(v.invalidRulesPresent).toBe(rs.invalid.length > 0);
        expect(v.unmodelledPresent).toBe(rs.unmodelled.length > 0);
      }),
    );
  });

  it('P-7 [5.3, 9.8] adding an exclude glob to a rule never makes it apply to more requests', () => {
    fc.assert(
      fc.property(arbPoolRule, fc.constantFrom(...PATTERNS), arbPoolRequest, (base, extra, r) => {
        const narrowed: Rule = { ...base, exclude: [...base.exclude, extra] };
        const a = run([base], r);
        const b = run([narrowed], r);
        fc.pre(a.status === 'effect' && b.status === 'effect');
        if (b.status === 'effect' && b.decidedBy !== null) expect(a.status === 'effect' && a.decidedBy !== null).toBe(true);
      }),
    );
  });

  it('P-12 [5.4] when a rule already decided, adding a rule never lowers the restrictiveness of the result', () => {
    fc.assert(
      fc.property(fc.array(arbPoolRule, { maxLength: 5 }), arbPoolRule, arbPoolRequest, arbMode, (rules, extra, r, mode) => {
        const before = run(rules, r, mode);
        const after = run([...rules, extra], r, mode);
        fc.pre(before.status === 'effect' && after.status === 'effect' && before.decidedBy !== null);
        if (before.status === 'effect' && after.status === 'effect') {
          expect(RANK[after.effect] as number).toBeGreaterThanOrEqual(RANK[before.effect] as number);
        }
      }),
    );
  });

  it('[5.4] the effect is the most restrictive effect among the applicable rules (independent oracle: one rule at a time)', () => {
    fc.assert(
      fc.property(fc.array(arbPoolRule, { minLength: 1, maxLength: 5 }), arbPoolRequest, (rules, r) => {
        const together = run(rules, r);
        const each = rules.map((x) => run([x], r));
        fc.pre(together.status === 'effect' && each.every((v) => v.status === 'effect'));
        const applying = each.filter((v) => v.status === 'effect' && v.decidedBy !== null) as Extract<Verdict, { status: 'effect' }>[];
        if (together.status !== 'effect') return;
        if (applying.length === 0) expect(together.decidedBy).toBeNull();
        else expect(together.ruleEffect).toBe(applying.map((v) => v.ruleEffect).reduce(mostRestrictive));
      }),
    );
  });
});
