// Generators for rules and rule sets. Private to tests. Later tasks add generators for globs, paths and requests.

import fc from 'fast-check';
import { EFFECTS } from '../../src/permissions/rules.js';
import type { Request } from '../../src/permissions/evaluate.js';
import type { GlobOptions } from '../../src/permissions/glob.js';
import type { Mode, Rule, RuleSet } from '../../src/permissions/rules.js';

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

// --- globs and paths ---

export const arbGlobOptions: fc.Arbitrary<GlobOptions> = fc.record({
  caseSensitive: fc.boolean(),
  dot: fc.boolean(),
  braces: fc.boolean(),
  classes: fc.boolean(),
  question: fc.boolean(),
  escapes: fc.boolean(),
  implicitChildren: fc.boolean(),
  trailingSlash: fc.constantFrom<'children' | 'literal'>('children', 'literal'),
  unanchored: fc.boolean(),
  dropDotSegments: fc.boolean(),
});

// Text that is hard on a glob parser and matcher: every special character, doubled slashes, dots, escapes.
const GLOB_CHARS = ['a', 'b', 'A', '.', '/', '/', '*', '*', '?', '[', ']', '{', '}', ',', '!', '^', '-', '\\', '~', ' '] as const;
export const arbHostileText: fc.Arbitrary<string> = fc.array(fc.constantFrom(...GLOB_CHARS), { maxLength: 24 }).map((cs) => cs.join(''));

// --- requests ---

const arbMaybe = <T>(a: fc.Arbitrary<T>): fc.Arbitrary<T | null> => fc.option(a, { nil: null });

export const arbMode: fc.Arbitrary<Mode> = fc.constantFrom<Mode>('interactive', 'headless');

// A well-formed Request, with the awkward values that the evaluator must handle: no path, an empty path, a NUL, a
// capability that is not modelled, shell.
export const arbRequest: fc.Arbitrary<Request> = fc.record({
  capability: fc.constantFrom('fs_read', 'fs_write', 'fs_read', 'fs_write', 'shell', 'web_fetch', 'mcp', 'FS_READ'),
  path: arbMaybe(fc.oneof(fc.constantFrom('README.md', 'docs/a.txt', '/abs/x', '.gitignore', '', 'a\u0000b', ' '), arbHostileText)),
  command: arbMaybe(fc.string({ maxLength: 10 })),
  workspaceRoot: arbMaybe(fc.constantFrom('/workspace/project', '/other', '')),
  origin: fc.record({ toolName: arbMaybe(fc.string({ maxLength: 8 })), toolCallId: arbMaybe(fc.string({ maxLength: 8 })), eventOrder: arbMaybe(fc.nat({ max: 100 })) }),
});

// A rule set with invalid rules and unmodelled content, so that the flags vary.
export const arbRuleSetWithExtras: fc.Arbitrary<RuleSet> = fc
  .tuple(arbRules, fc.nat({ max: 2 }), fc.nat({ max: 2 }))
  .map(([rules, invalid, unmodelled]) => ({
    rules,
    invalid: Array.from({ length: invalid }, (_, i) => ({ line: i + 1, reason: 'x' })),
    unmodelled: Array.from({ length: unmodelled }, (_, i) => ({ kind: 'unknown-key' as const, line: i + 1, key: 'k', reason: 'x' })),
  }));
