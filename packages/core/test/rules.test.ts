import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { ruleKey, sameRuleSet } from '../src/index.js';
import type { Effect, InvalidRule, Rule, RuleSet, UnmodelledItem } from '../src/index.js';
import { ruleRef } from '../src/permissions/rules.js';
import { arbPatternList, arbPermutationOf, arbRule, arbRules, arbRuleSet, ruleSetOf } from './support/arbitraries-rules.js';
import { deepFreeze } from './support/deepFreeze.js';
import { jsonEqual } from './support/jsonEqual.js';

const rule = (over: Partial<Rule> = {}): Rule => ({
  scope: 'workspace',
  capability: 'fs_write',
  match: ['b', 'a'],
  exclude: [],
  effect: 'ask',
  position: { line: 3 },
  ...over,
});

describe('ruleKey: examples', () => {
  it('[5.9] is the canonical JSON of scope, capability, match, exclude and effect', () => {
    expect(ruleKey(rule())).toBe('["workspace","fs_write",["a","b"],[],"ask"]');
    expect(ruleKey(rule({ match: null, exclude: ['z', 'y'], effect: 'deny', scope: 'user', capability: 'fs_read' }))).toBe('["user","fs_read",null,["y","z"],"deny"]');
  });

  it('[5.9] an absent match and an empty match list are different rules', () => {
    expect(ruleKey(rule({ match: null }))).not.toBe(ruleKey(rule({ match: [] })));
    expect(ruleKey(rule({ match: [] }))).toBe('["workspace","fs_write",[],[],"ask"]');
  });

  it('[5.9] sorts patterns by UTF-16 code unit, not by locale: capitals first, then lower case, then accents, then astral characters', () => {
    const key = ruleKey(rule({ match: ['\u{1F600}', 'ä', 'b', 'a', 'B', '\uffff'] }));
    expect(JSON.parse(key)[2]).toEqual(['B', 'a', 'b', 'ä', '\u{1F600}', '\uffff']);
  });

  it('[5.9] repeated patterns count once, in match and in exclude', () => {
    expect(ruleKey(rule({ match: ['a', 'a', 'b', 'a'], exclude: ['x', 'x'] }))).toBe(ruleKey(rule({ match: ['a', 'b'], exclude: ['x'] })));
  });

  it('[5.9] position is not part of the identity', () => {
    expect(ruleKey(rule({ position: { line: 1 } }))).toBe(ruleKey(rule({ position: { line: 999 } })));
  });

  it('[5.9] scope, capability, effect and every pattern are part of the identity', () => {
    const base = ruleKey(rule());
    for (const changed of [rule({ scope: 'user' }), rule({ capability: 'fs_read' }), rule({ effect: 'allow' }), rule({ match: ['a'] }), rule({ match: ['a', 'b', 'c'] }), rule({ match: null }), rule({ exclude: ['a'] })]) {
      expect(ruleKey(changed)).not.toBe(base);
    }
  });

  it('[5.9] a pattern cannot be confused with a list boundary: ["a,b"] is not ["a","b"]', () => {
    expect(ruleKey(rule({ match: ['a,b'] }))).not.toBe(ruleKey(rule({ match: ['a', 'b'] })));
    expect(ruleKey(rule({ match: ['a"]'] }))).not.toBe(ruleKey(rule({ match: ['a'] })));
    expect(ruleKey(rule({ match: ['x'], exclude: ['y'] }))).not.toBe(ruleKey(rule({ match: ['y'], exclude: ['x'] })));
  });

  it('[5.9] names like __proto__ and constructor are ordinary text, and lone surrogates are kept', () => {
    expect(JSON.parse(ruleKey(rule({ scope: '__proto__', match: ['constructor', '__proto__', '\ud800'] })))).toEqual(['__proto__', 'fs_write', ['__proto__', 'constructor', '\ud800'], [], 'ask']);
  });

  it('[5.9] does not change its input, which may be frozen', () => {
    const r = deepFreeze(rule({ match: ['b', 'a', 'b'], exclude: ['z', 'y'] }));
    ruleKey(r);
    expect(r.match).toEqual(['b', 'a', 'b']);
    expect(r.exclude).toEqual(['z', 'y']);
  });

  it('[5.1] ruleRef names the scope, the key and the line', () => {
    expect(ruleRef(rule({ position: { line: 7 } }))).toEqual({ scope: 'workspace', key: ruleKey(rule()), position: 7 });
  });
});

describe('sameRuleSet: examples', () => {
  const a = rule({ match: ['a'] });
  const b = rule({ match: ['b'], effect: 'allow' });

  it('[8.6] equal sets, in any order and with repeats, are the same', () => {
    expect(sameRuleSet(ruleSetOf([a, b]), ruleSetOf([b, a]))).toBe(true);
    expect(sameRuleSet(ruleSetOf([a, b, a]), ruleSetOf([b, a]))).toBe(true);
    expect(sameRuleSet(ruleSetOf([a]), ruleSetOf([rule({ match: ['a'], position: { line: 40 } })]))).toBe(true);
    expect(sameRuleSet(ruleSetOf([]), ruleSetOf([]))).toBe(true);
  });

  it('[8.6] sets with different rules are not the same, including a subset', () => {
    expect(sameRuleSet(ruleSetOf([a]), ruleSetOf([a, b]))).toBe(false);
    expect(sameRuleSet(ruleSetOf([a, b]), ruleSetOf([a]))).toBe(false);
    expect(sameRuleSet(ruleSetOf([a]), ruleSetOf([]))).toBe(false);
    expect(sameRuleSet(ruleSetOf([a]), ruleSetOf([b]))).toBe(false);
  });

  it('[8.6] only the valid rules count: invalid rules and unmodelled content are not part of it', () => {
    const invalid: InvalidRule = { line: 4, reason: 'effect is not allow, ask, deny or evaluate' };
    const unmodelled: UnmodelledItem = { kind: 'policies', line: 1, key: 'policies', reason: 'not evaluated' };
    const plain: RuleSet = ruleSetOf([a]);
    const noisy: RuleSet = { rules: [a], invalid: [invalid], unmodelled: [unmodelled] };
    expect(sameRuleSet(plain, noisy)).toBe(true);
    expect(sameRuleSet({ rules: [a] }, plain)).toBe(true);
  });

  it('[8.6] the same pattern under another scope is another rule', () => {
    expect(sameRuleSet(ruleSetOf([rule({ scope: 'A' })]), ruleSetOf([rule({ scope: 'B' })]))).toBe(false);
  });
});

describe('rule identity: properties', () => {
  const shuffledCopy = (r: Rule): fc.Arbitrary<Rule> =>
    fc.tuple(arbPermutationOf(r.match ?? []), arbPermutationOf(r.exclude), fc.nat({ max: 3 }), fc.nat({ max: 3 }), fc.integer({ min: 1, max: 500 })).map(([match, exclude, repeatMatch, repeatExclude, line]) => ({
      ...r,
      match: r.match === null ? null : [...match, ...match.slice(0, repeatMatch)],
      exclude: [...exclude, ...exclude.slice(0, repeatExclude)],
      position: { line },
    }));

  it('P-R1 [5.9] the key does not change when patterns are reordered or repeated, or when the position changes', () => {
    fc.assert(
      fc.property(arbRule.chain((r) => fc.tuple(fc.constant(r), shuffledCopy(r))), ([r, copy]) => ruleKey(r) === ruleKey(copy)),
    );
  });

  it('P-R2 [5.9] the key is injective on rule content: equal keys exactly when the canonical contents are equal (an independent comparison)', () => {
    const canon = (r: Rule): unknown => {
      const sorted = (xs: readonly string[]): string[] => Array.from(new Set(xs)).sort((p, q) => (p < q ? -1 : p > q ? 1 : 0));
      return { scope: r.scope, capability: r.capability, effect: r.effect, match: r.match === null ? 'absent' : sorted(r.match), exclude: sorted(r.exclude) };
    };
    fc.assert(
      fc.property(arbRule, arbRule, (a, b) => (ruleKey(a) === ruleKey(b)) === jsonEqual(canon(a), canon(b))),
    );
    // Rules that are likely to be equal: the same rule with the same fields shuffled.
    fc.assert(fc.property(arbRule.chain((r) => fc.tuple(fc.constant(r), shuffledCopy(r))), ([a, b]) => jsonEqual(canon(a), canon(b))));
  });

  it('P-R3 [5.9] changing the effect, the capability or the scope changes the key; so does adding or removing a pattern', () => {
    fc.assert(
      fc.property(arbRule, fc.constantFrom<Effect>('allow', 'ask', 'deny', 'evaluate'), fc.string({ maxLength: 4 }), (r, effect, extra) => {
        fc.pre(effect !== r.effect);
        expect(ruleKey({ ...r, effect })).not.toBe(ruleKey(r));
        expect(ruleKey({ ...r, capability: r.capability + 'x' })).not.toBe(ruleKey(r));
        expect(ruleKey({ ...r, scope: r.scope + 'x' })).not.toBe(ruleKey(r));
        const patterns = r.exclude;
        if (!patterns.includes(extra)) expect(ruleKey({ ...r, exclude: [...patterns, extra] })).not.toBe(ruleKey(r));
        return true;
      }),
    );
  });

  it('P-R4 [5.9, 1.10] the key is a string that parses back to the five fields, and a second call gives the same key', () => {
    fc.assert(
      fc.property(arbRule, (r) => {
        const key = ruleKey(r);
        const parsed = JSON.parse(key) as unknown[];
        expect(parsed).toHaveLength(5);
        expect(parsed[0]).toBe(r.scope);
        expect(parsed[1]).toBe(r.capability);
        expect(parsed[4]).toBe(r.effect);
        expect(Array.isArray(parsed[3])).toBe(true);
        expect(parsed[2] === null).toBe(r.match === null);
        return ruleKey(r) === key && JSON.stringify(parsed) === key;
      }),
    );
  });

  it('P-R5 [8.6] sameRuleSet is reflexive and symmetric, and unaffected by the order of the rules or by repeating them', () => {
    fc.assert(
      fc.property(arbRules.chain((rules) => fc.tuple(fc.constant(rules), arbPermutationOf(rules), fc.array(fc.constantFrom(...(rules.length === 0 ? [undefined] : rules)), { maxLength: 4 }))), ([rules, permuted, extra]) => {
        const set = ruleSetOf(rules);
        const other = ruleSetOf([...permuted, ...extra.filter((r): r is Rule => r !== undefined)]);
        expect(sameRuleSet(set, set)).toBe(true);
        expect(sameRuleSet(set, other)).toBe(true);
        expect(sameRuleSet(other, set)).toBe(true);
        return true;
      }),
    );
  });

  it('P-R6 [8.6] sameRuleSet agrees with the keys: two sets are the same exactly when their sets of keys are equal', () => {
    fc.assert(
      fc.property(arbRuleSet, arbRuleSet, (a, b) => {
        const keys = (s: RuleSet): string[] => Array.from(new Set(s.rules.map((r) => ruleKey(r)))).sort((p, q) => (p < q ? -1 : p > q ? 1 : 0));
        return sameRuleSet(a, b) === jsonEqual(keys(a), keys(b));
      }),
    );
  });

  it('P-R7 [8.6] sameRuleSet is transitive, and adding a rule that is not in a set makes it a different set', () => {
    fc.assert(
      fc.property(arbRules, arbRule, (rules, extra) => {
        const set = ruleSetOf(rules);
        const present = rules.some((r) => ruleKey(r) === ruleKey(extra));
        expect(sameRuleSet(set, ruleSetOf([...rules, extra]))).toBe(present);
        return true;
      }),
    );
    fc.assert(
      fc.property(arbRules, arbPermutationOf([0, 1, 2]), (rules, order) => {
        const a = ruleSetOf(rules);
        const b = ruleSetOf([...rules].reverse());
        const c = ruleSetOf([...rules, ...rules]);
        const triple = [a, b, c];
        const [x, y, z] = order.map((i) => triple[i] as RuleSet);
        return !(sameRuleSet(x as RuleSet, y as RuleSet) && sameRuleSet(y as RuleSet, z as RuleSet)) || sameRuleSet(x as RuleSet, z as RuleSet);
      }),
    );
  });

  it('P-R8 [8.6] invalid rules and unmodelled content never change sameRuleSet', () => {
    fc.assert(
      fc.property(arbRules, fc.array(fc.record({ line: fc.integer({ min: 1, max: 99 }), reason: fc.string({ maxLength: 8 }) }), { maxLength: 3 }), (rules, invalid) => {
        const bare = ruleSetOf(rules);
        const noisy: RuleSet = { rules, invalid, unmodelled: [{ kind: 'unknown-key', line: 1, key: 'k', reason: 'r' }] };
        return sameRuleSet(bare, noisy) && sameRuleSet(noisy, bare);
      }),
    );
  });

  it('P-R9 [5.9] the helpers never change a frozen input', () => {
    fc.assert(
      fc.property(arbRuleSet, arbRuleSet, (a, b) => {
        deepFreeze(a);
        deepFreeze(b);
        a.rules.forEach((r) => ruleKey(r));
        return typeof sameRuleSet(a, b) === 'boolean';
      }),
    );
  });

  it('[9.2] the generators produce absent matches, repeated patterns, every effect and several scopes (fixed-seed sample)', () => {
    const rules = fc.sample(arbRule, { numRuns: 400, seed: 20260109 });
    expect(rules.some((r) => r.match === null)).toBe(true);
    expect(rules.some((r) => r.match !== null && new Set(r.match).size < r.match.length)).toBe(true);
    expect(new Set(rules.map((r) => r.effect))).toEqual(new Set(['allow', 'ask', 'deny', 'evaluate']));
    expect(new Set(rules.map((r) => r.scope)).size).toBeGreaterThan(3);
    expect(rules.some((r) => r.exclude.length > 0)).toBe(true);
    expect(fc.sample(arbPatternList, { numRuns: 50, seed: 1 }).some((l) => l.length === 0)).toBe(true);
  });
});
