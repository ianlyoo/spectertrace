import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { formatRules, parsePermissions, ruleKey } from '../../src/core';
import type { Rule } from '../../src/core';

const arbPattern = fc.constantFrom('**', '*.md', '.gitignore', 'src/**', 'docs/*.md', 'a/{b,c}/*.ts', '[abc]*.txt', 'x?y');
const arbRule: fc.Arbitrary<Rule> = fc.record({
  scope: fc.constantFrom('A', 'B', 'workspace'),
  capability: fc.constantFrom('fs_read', 'fs_write'),
  match: fc.option(fc.array(arbPattern, { maxLength: 3 }), { nil: null }),
  exclude: fc.array(arbPattern, { maxLength: 2 }),
  effect: fc.constantFrom('allow', 'ask', 'deny', 'evaluate'),
  position: fc.record({ line: fc.integer({ min: 1, max: 50 }) }),
});

describe('copy round trip', () => {
  it('P-W17 [9.6] parsing the formatted snippet gives exactly one rule with an equal key once the scope is equal', () => {
    fc.assert(
      fc.property(arbRule, (rule) => {
        const { ruleSet, errors } = parsePermissions(formatRules([rule]), rule.scope);
        expect(errors).toEqual([]);
        expect(ruleSet.invalid).toEqual([]);
        expect(ruleSet.rules).toHaveLength(1);
        expect(ruleKey(ruleSet.rules[0] as Rule)).toBe(ruleKey(rule));
      }),
      { numRuns: 200 },
    );
  });
});
