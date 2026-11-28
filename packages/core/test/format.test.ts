import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { formatRules, parsePermissions, ruleKey } from '../src/index.js';
import type { Rule } from '../src/index.js';
import { parseGlob } from '../src/permissions/glob.js';
import { EFFECTS } from '../src/permissions/rules.js';
import { withOptions } from './support/globOptions.js';

const rule = (over: Partial<Rule> = {}): Rule => ({ scope: 'user', capability: 'fs_write', match: null, exclude: [], effect: 'ask', position: { line: 1 }, ...over });

describe('formatRules: fixed outputs', () => {
  it('[5.23] an empty list is a file with an empty rules list', () => {
    expect(formatRules([])).toBe('rules: []\n');
    expect(parsePermissions(formatRules([]), 'user')).toEqual({ ruleSet: { rules: [], invalid: [], unmodelled: [] }, errors: [] });
  });

  it('[5.23] a rule with no match and no exclude writes capability and effect only, in the layout of the recorded files', () => {
    expect(formatRules([rule()])).toBe('rules:\n  - capability: fs_write\n    effect: ask\n');
  });

  it('[5.23] the keys come in the order capability, match, exclude, effect, and an empty exclude is not written', () => {
    const text = formatRules([rule({ match: ['src/**', 'README.md'], exclude: ['src/gen/**'], effect: 'allow' }), rule({ capability: 'fs_read', match: ['a'], exclude: [], effect: 'deny' })]);
    expect(text).toBe(
      'rules:\n  - capability: fs_write\n    match:\n      - src/**\n      - README.md\n    exclude:\n      - src/gen/**\n    effect: allow\n' +
        '  - capability: fs_read\n    match:\n      - a\n    effect: deny\n',
    );
  });

  it('[5.23] an empty match list is written as an empty list, and an absent match is not written', () => {
    expect(formatRules([rule({ match: [] })])).toBe('rules:\n  - capability: fs_write\n    match: []\n    effect: ask\n');
    const back = parsePermissions(formatRules([rule({ match: [] }), rule({ match: null })]), 'user').ruleSet.rules;
    expect(back.map((r) => r.match)).toEqual([[], null]);
  });

  it('[5.23] the order of the patterns and of the rules is kept as given', () => {
    const text = formatRules([rule({ match: ['b', 'a'] }), rule({ capability: 'fs_read', match: ['z'] })]);
    expect(text.indexOf('- b')).toBeLessThan(text.indexOf('- a'));
    expect(text.indexOf('fs_write')).toBeLessThan(text.indexOf('fs_read'));
  });

  it('[5.23] a pattern that plain style would read back as something else is quoted, and others are not', () => {
    const quoted = ['**', '*.md', 'true', 'null', '123', '#x', 'a: b', ' lead', '{a,b}/[x]', '~', '- x', '? x', '!tag', '&anchor'];
    const text = formatRules([rule({ match: quoted })]);
    const lines = text.split('\n');
    for (const p of quoted) expect(lines, p).not.toContain(`      - ${p}`);
    for (const p of ['.gitignore', '/.kiro/', 'docs/**', 'README.md', 'ünï', "it's"]) expect(formatRules([rule({ match: [p] })])).toContain(`      - ${p}\n`);
    const parsed = parsePermissions(text, 'user');
    expect(parsed.errors).toEqual([]);
    expect(parsed.ruleSet.rules[0]?.match).toEqual(quoted);
  });

  it('[5.23] a text that YAML 1.1 would read as a boolean, a date or a number is quoted too, because Kiro\'s YAML version is not recorded (P7)', () => {
    const ambiguous = ['yes', 'No', 'on', 'OFF', 'y', 'N', '2026-11-23', '1:30', '017', '1password/**', '-1', '.5', '<<'];
    const text = formatRules([rule({ match: ambiguous })]);
    const lines = text.split('\n');
    for (const p of ambiguous) expect(lines, p).toContain(`      - "${p}"`);
    expect(parsePermissions(text, 'user').ruleSet.rules[0]?.match).toEqual(ambiguous);
    for (const p of ['yesterday', 'only', 'node_modules/', 'a1', 'yn', 'null.txt']) expect(formatRules([rule({ match: [p] })]), p).toContain(`      - ${p}\n`);
  });

  it('[5.23] the text holds no anchor, alias, tag or comment, even when two rules share one pattern list', () => {
    const shared = ['**'];
    const text = formatRules([rule({ match: shared, exclude: shared }), rule({ match: shared, exclude: shared, effect: 'deny' })]);
    expect(text).not.toMatch(/&|\*[a-z0-9]|!!|^\s*#|\s#/m);
    const parsed = parsePermissions(text, 'user');
    expect(parsed.errors).toEqual([]);
    expect(parsed.ruleSet.rules).toHaveLength(2);
  });

  it('[5.23] a long pattern is not folded onto several lines', () => {
    const long = `${'abcdefgh '.repeat(40)}end`;
    const text = formatRules([rule({ match: [long] })]);
    expect(text.split('\n')).toHaveLength(6);
    expect(parsePermissions(text, 'user').ruleSet.rules[0]?.match).toEqual([long]);
  });

  it('[5.23] the scope and the line of a rule are not written, so any scope can be given when the text is read back', () => {
    const text = formatRules([rule({ scope: 'secret-scope', position: { line: 99 } })]);
    expect(text).not.toMatch(/secret-scope|99|scope|position/);
    expect(parsePermissions(text, 'other').ruleSet.rules[0]?.scope).toBe('other');
  });

  it('[5.23] a capability that Core does not model is written as given and is read back as unmodelled, not as an error', () => {
    const parsed = parsePermissions(formatRules([rule({ capability: 'shell', match: ['git status'], effect: 'allow' })]), 'user');
    expect(parsed.errors).toEqual([]);
    expect(parsed.ruleSet.rules).toEqual([]);
    expect(parsed.ruleSet.unmodelled.map((u) => u.kind)).toEqual(['capability']);
  });

  it('[5.23] a rule that is not valid is written as given and read back as invalid', () => {
    const parsed = parsePermissions(formatRules([rule({ match: ['['] }), rule({ match: [''] })]), 'user');
    expect(parsed.ruleSet.rules).toEqual([]);
    expect(parsed.ruleSet.invalid).toHaveLength(2);
  });

  it('[5.23] the input is not changed', () => {
    const rules = [rule({ match: ['b', 'a'], exclude: ['c'] })];
    const before = JSON.stringify(rules);
    formatRules(rules);
    expect(JSON.stringify(rules)).toBe(before);
  });
});

// A pattern that the parser accepts as valid: judged by the glob engine with escapes off, as parse.ts does.
const validity = withOptions({ escapes: false });
const isValid = (p: string): boolean => parseGlob(p, validity).ok;
const YAMLISH = ['a', 'b', ' ', ':', '#', '-', '?', '[', ']', '{', '}', ',', '&', '*', '!', '|', '>', "'", '"', '%', '@', '`', '\\', '/', '.', '~', '=', '\t', 'é', '日', '😀', '0', '1', 'true', 'null', 'yes'] as const;
const arbPatternText: fc.Arbitrary<string> = fc
  .oneof(
    fc.array(fc.constantFrom(...YAMLISH), { minLength: 1, maxLength: 8 }).map((cs) => cs.join('')),
    fc.constantFrom('**', '*', '.gitignore', '/.kiro/', 'README.md', 'docs/**', '**/*.md', 'true', 'null', '123', '1e3', '0x1F', '.5', '2026-11-23'),
    fc.string({ unit: 'binary', minLength: 1, maxLength: 6 }),
  )
  .filter(isValid);
const arbValidRule: fc.Arbitrary<Rule> = fc.record({
  scope: fc.constant('user'),
  capability: fc.constantFrom('fs_read', 'fs_write'),
  match: fc.option(fc.array(arbPatternText, { minLength: 0, maxLength: 4 }), { nil: null }),
  exclude: fc.array(arbPatternText, { maxLength: 3 }),
  effect: fc.constantFrom(...EFFECTS),
  position: fc.record({ line: fc.integer({ min: 1, max: 50 }) }),
});
const keys = (rules: readonly Rule[]): string[] => rules.map(ruleKey).sort();

describe('formatRules: properties', () => {
  it('P-15 [5.23] parsing formatted valid rules gives no errors, no invalid rules, no unmodelled content and the same keys', () => {
    fc.assert(
      fc.property(fc.array(arbValidRule, { maxLength: 6 }), (rules) => {
        const parsed = parsePermissions(formatRules(rules), 'user');
        expect(parsed.errors).toEqual([]);
        expect(parsed.ruleSet.invalid).toEqual([]);
        expect(parsed.ruleSet.unmodelled).toEqual([]);
        expect(keys(parsed.ruleSet.rules)).toEqual(keys(rules));
        expect(parsed.ruleSet.rules.map(ruleKey)).toEqual(rules.map(ruleKey));
      }),
    );
  });

  it('P-15 [5.23] the order and the exact pattern lists survive, not only the canonical keys', () => {
    fc.assert(
      fc.property(fc.array(arbValidRule, { maxLength: 5 }), (rules) => {
        const back = parsePermissions(formatRules(rules), 'user').ruleSet.rules;
        expect(back.map((r) => [r.capability, r.match, r.exclude, r.effect])).toEqual(rules.map((r) => [r.capability, r.match, r.exclude, r.effect]));
      }),
    );
  });

  it('P-15 [5.23] formatting is deterministic, and formatting what was read back gives the same text', () => {
    fc.assert(
      fc.property(fc.array(arbValidRule, { maxLength: 5 }), (rules) => {
        const text = formatRules(rules);
        expect(formatRules(rules)).toBe(text);
        expect(formatRules(parsePermissions(text, 'user').ruleSet.rules)).toBe(text);
      }),
    );
  });

  it('P-15 [5.23] a rule written alone reads back as exactly one rule with the same key (the copy button)', () => {
    fc.assert(
      fc.property(arbValidRule, fc.constantFrom('user', 'workspace', 'x y'), (r, scope) => {
        const parsed = parsePermissions(formatRules([r]), scope);
        expect(parsed.ruleSet.rules).toHaveLength(1);
        expect(ruleKey(parsed.ruleSet.rules[0] as Rule)).toBe(ruleKey({ ...r, scope }));
      }),
    );
  });
});
