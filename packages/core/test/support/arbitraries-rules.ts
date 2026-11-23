// Generators for rules and rule sets. Private to tests. Later tasks add generators for globs, paths and requests.

import fc from 'fast-check';
import { EFFECTS } from '../../src/permissions/rules.js';
import type { Rule, RuleSet } from '../../src/permissions/rules.js';

// Patterns are drawn from a small alphabet that includes glob characters, so that generated rules collide often.
export const arbPattern: fc.Arbitrary<string> = fc.oneof(
  { weight: 5, arbitrary: fc.stringMatching(/^[ab.*?/\[\]{}]{1,6}$/) },
  { weight: 2, arbitrary: fc.constantFrom('**', '*', 'README.md', '.gitignore', 'docs/**', 'src/*.ts', '**/*.md', '', '__proto__', 'constructor') },
  { weight: 1, arbitrary: fc.string({ unit: 'binary', minLength: 1, maxLength: 4 }) },
);

export const arbPatternList: fc.Arbitrary<string[]> = fc.array(arbPattern, { maxLength: 4 });

export const arbRule: fc.Arbitrary<Rule> = fc.record({
  scope: fc.constantFrom('workspace', 'user', 'A', 'B', '__proto__'),
  capability: fc.constantFrom('fs_read', 'fs_write', 'fs_read', 'fs_write', 'shell'),
  match: fc.option(fc.array(arbPattern, { minLength: 1, maxLength: 4 }), { nil: null }),
  exclude: arbPatternList,
  effect: fc.constantFrom(...EFFECTS),
  position: fc.record({ line: fc.integer({ min: 1, max: 60 }) }),
});

export const arbRules: fc.Arbitrary<Rule[]> = fc.array(arbRule, { maxLength: 6 });

export function ruleSetOf(rules: readonly Rule[]): RuleSet {
  return { rules, invalid: [], unmodelled: [] };
}

export const arbRuleSet: fc.Arbitrary<RuleSet> = arbRules.map(ruleSetOf);

// Any ordering of the given items (the same items, each once).
export function arbPermutationOf<T>(items: readonly T[]): fc.Arbitrary<T[]> {
  return fc.shuffledSubarray([...items], { minLength: items.length, maxLength: items.length });
}
