import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { parsePermissions, ruleKey } from '../src/index.js';
import type { PermissionsParse, Rule } from '../src/index.js';
import { MAX_PERMISSIONS_TEXT } from '../src/permissions/parse.js';
import { parseGlob } from '../src/permissions/glob.js';
import { listFiles, readText, rel } from './support/files.js';
import { jsonEqual } from './support/jsonEqual.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const fixture = (name: string): string => readText(join(root, 'fixtures/synthetic', name));
const parse = (text: string, scope = 'workspace'): PermissionsParse => parsePermissions(text, scope);

// One rule written under `rules:`; returns the whole result.
const withRule = (lines: string): PermissionsParse => parse(`rules:\n${lines.split('\n').map((l, i) => (i === 0 ? `  - ${l}` : `    ${l}`)).join('\n')}\n`);
const noRules = { rules: [], invalid: [], unmodelled: [] };

describe('the recorded rule files', () => {
  it('[5.14] Rule A: one fs_write rule that asks, with no match field (null) and no exclude', () => {
    const r = parse(fixture('rules-a.yaml'));
    expect(r.errors).toEqual([]);
    expect(r.ruleSet.invalid).toEqual([]);
    expect(r.ruleSet.unmodelled).toEqual([]);
    expect(r.ruleSet.rules).toEqual([{ scope: 'workspace', capability: 'fs_write', match: null, exclude: [], effect: 'ask', position: { line: 2 } }]);
  });

  it('[5.14] Rule B: two fs_write rules, an allow on ** and an ask on .gitignore, each with its line', () => {
    const r = parse(fixture('rules-b.yaml'));
    expect(r.errors).toEqual([]);
    expect(r.ruleSet.rules).toEqual([
      { scope: 'workspace', capability: 'fs_write', match: ['**'], exclude: [], effect: 'allow', position: { line: 2 } },
      { scope: 'workspace', capability: 'fs_write', match: ['.gitignore'], exclude: [], effect: 'ask', position: { line: 5 } },
    ]);
    expect(r.ruleSet.invalid).toEqual([]);
    expect(r.ruleSet.unmodelled).toEqual([]);
  });

  it('[5.19] the shell rule is valid YAML for a capability that is not modelled: reported, not evaluated, not invalid', () => {
    const r = parse(fixture('rules-shell.yaml'));
    expect(r.errors).toEqual([]);
    expect(r.ruleSet.rules).toEqual([]);
    expect(r.ruleSet.invalid).toEqual([]);
    expect(r.ruleSet.unmodelled).toEqual([expect.objectContaining({ kind: 'capability', line: 2, key: 'shell' })]);
    expect(r.ruleSet.unmodelled[0]?.reason).toMatch(/not modelled/);
  });

  it('[5.9] the scope label is the one the caller gave, on every rule, and is part of the identity', () => {
    const a = parse(fixture('rules-b.yaml'), 'A').ruleSet.rules;
    const b = parse(fixture('rules-b.yaml'), 'B').ruleSet.rules;
    expect(a.every((r) => r.scope === 'A')).toBe(true);
    expect(a.map(ruleKey)).not.toEqual(b.map(ruleKey));
  });
});

describe('the mixed fixture: every item, with its line and reason', () => {
  const r = parse(fixture('permissions-mixed.yaml'), 'user');
  const { rules, invalid, unmodelled } = r.ruleSet;

  it('[5.19] it parses without a document error', () => {
    expect(r.errors).toEqual([]);
  });

  it('[5.14] the two valid rules, with their fields and lines', () => {
    expect(rules).toEqual([
      { scope: 'user', capability: 'fs_write', match: ['docs/**'], exclude: ['docs/keep/**'], effect: 'allow', position: { line: 7 } },
      { scope: 'user', capability: 'fs_write', match: [], exclude: [], effect: 'ask', position: { line: 18 } },
      { scope: 'user', capability: 'fs_read', match: null, exclude: [], effect: 'deny', position: { line: 28 } },
    ]);
  });

  it('[5.19] unmodelled content: policies, workspaceTrusted, an unknown key, a shell rule and a meta-capability, in file order', () => {
    expect(unmodelled.map((u) => [u.kind, u.line, u.key])).toEqual([
      ['policies', 2, 'policies'],
      ['workspace-trusted', 4, 'workspaceTrusted'],
      ['unknown-key', 5, 'extra'],
      ['capability', 11, 'shell'],
      ['meta-capability', 14, 'all'],
    ]);
    for (const u of unmodelled) expect(u.reason.length, u.kind).toBeGreaterThan(20);
    expect(unmodelled[0]?.reason).toMatch(/approve-for-me/);
    expect(unmodelled[1]?.reason).toMatch(/trusted/);
    expect(unmodelled[2]?.reason).toMatch(/"extra"/);
    expect(unmodelled[4]?.reason).toMatch(/meta-capability/);
  });

  it('[5.13] invalid rules, each at the line of its first problem, in file order: only the defects that Kiro does not refuse the file for, or that no recording covers', () => {
    expect(invalid.map((i) => i.line)).toEqual([16, 22, 25, 27]);
    const reasons = invalid.map((i) => i.reason);
    expect(reasons[0]).toMatch(/unknown capability "fs_destroy".*Kiro does not refuse the file for it and the rule has no effect \(CT-FILE-004\)/);
    expect(reasons[1]).toMatch(/match item 1 is not a valid pattern: a \[ has no closing \]/);
    expect(reasons[2]).toMatch(/match item 1 is not text \(quote it\)/);
    expect(reasons[3]).toMatch(/a rule must be a mapping/);
  });

  it('[5.19] accounting: 9 rule items = 3 rules + 2 unmodelled capabilities + 4 invalid, and 3 other top-level keys', () => {
    expect(rules.length + invalid.length + unmodelled.filter((u) => u.kind === 'capability' || u.kind === 'meta-capability').length).toBe(9);
    expect(unmodelled.filter((u) => u.kind === 'policies' || u.kind === 'workspace-trusted' || u.kind === 'unknown-key')).toHaveLength(3);
  });
});

describe('document errors: no rules, and every error has a line', () => {
  const failing: [string, string, number, RegExp][] = [
    ['a duplicate key', 'rules: []\nrules: []\n', 2, /unique/i],
    ['a second document', 'rules: []\n---\nrules: []\n', 2, /multiple documents/i],
    ['a tab used as indentation', 'rules:\n\t- a\n', 2, /tab/i],
    ['an alias that names no anchor', 'a: *x\n', 1, /alias \*x names no anchor/],
    ['an alias that comes before its anchor', 'rules:\n  - *r\n  - &r {capability: fs_write, effect: ask}\n', 2, /alias \*r names no anchor/],
    ['an unquoted pattern that starts with a star', 'rules:\n  - {capability: fs_write, match: [*.md], effect: ask}\n', 2, /alias.*quote/],
    ['an explicit tag that Core knows', 'a: !!str 5\n', 1, /tag \(tag:yaml.org,2002:str\)/],
    ['an explicit tag that nobody knows', 'rules:\n  - !custom {capability: fs_write, effect: ask}\n', 2, /tag \(!custom\)/],
  ];
  for (const [name, text, line, message] of failing) {
    it(`[5.14] ${name}`, () => {
      const r = parse(text);
      expect(r.ruleSet).toMatchObject(noRules);
      expect(r.errors.length).toBeGreaterThan(0);
      expect(r.errors.some((e) => e.line === line && message.test(e.message)), JSON.stringify(r.errors)).toBe(true);
      for (const e of r.errors) expect(e.line).toBeGreaterThanOrEqual(1);
    });
  }

  it('[5.14] a flow mapping that is never closed is a syntax error with a line', () => {
    const r = parse('rules:\n  - {capability: fs_write\n');
    expect(r.ruleSet).toMatchObject(noRules);
    expect(r.errors[0]?.line).toBeGreaterThanOrEqual(2);
    expect(r.errors[0]?.message.length).toBeGreaterThan(5);
  });

  it('[5.14] an alias that names an anchor before it is read as the node that it names: the rule twice, at the line of the anchor', () => {
    const r = parse('rules:\n  - &r {capability: fs_write, effect: ask}\n  - *r\n');
    expect(r.errors).toEqual([]);
    expect(r.ruleSet.rules.map((x) => [x.capability, x.effect, x.position.line])).toEqual([['fs_write', 'ask', 2], ['fs_write', 'ask', 2]]);
    expect(r.ruleSet.rules.map(ruleKey)[0]).toBe(r.ruleSet.rules.map(ruleKey)[1]);
  });

  it('[5.14] a top level that is a list or a single value is an error and gives no rules', () => {
    const list = parse('- {capability: fs_write, effect: ask}\n');
    expect(list.ruleSet).toMatchObject(noRules);
    expect(list.errors).toEqual([{ line: 1, kiroRefuses: true, message: expect.stringMatching(/top level is a list.*mapping with a "rules" list.*Kiro refuses a file like this/) }]);
    const scalar = parse('hello\n');
    expect(scalar.ruleSet).toMatchObject(noRules);
    expect(scalar.errors[0]?.message).toMatch(/top level is a single value/);
  });

  it('[5.14] "rules" that is not a list is an error at its value, and gives no rules', () => {
    for (const text of ['rules: 5\n', 'rules: yes\n', 'rules:\n  a: 1\n', 'rules: "x"\n']) {
      const r = parse(text);
      expect(r.ruleSet, text).toMatchObject(noRules);
      expect(r.errors, text).toEqual([{ line: expect.any(Number), kiroRefuses: false, message: '"rules" must be a list of rules' }]);
    }
  });

  it('[5.14] oversize text is refused with one error, and text of exactly the limit is read', () => {
    const big = 'a: ' + 'x'.repeat(MAX_PERMISSIONS_TEXT - 3);
    expect(big).toHaveLength(MAX_PERMISSIONS_TEXT);
    const ok = parse(big);
    expect(ok.errors).toEqual([]);
    expect(ok.ruleSet.unmodelled).toEqual([expect.objectContaining({ kind: 'unknown-key', key: 'a' })]);
    const over = parse(big + 'x');
    expect(over.ruleSet).toMatchObject(noRules);
    expect(over.errors).toEqual([{ line: 1, kiroRefuses: false, code: 'text-too-large', message: expect.stringMatching(/larger than 2097152/) }]);
  });

  it('[5.14] a value that is not text is an error and not an exception', () => {
    for (const v of [undefined, null, 5, {}, [], ['rules: []']]) {
      const r = parsePermissions(v as unknown as string, 'x');
      expect(r.ruleSet).toMatchObject(noRules);
      expect(r.errors).toEqual([{ line: 1, kiroRefuses: false, message: 'the text is not a string' }]);
    }
  });
});

describe('texts with no rules are not errors', () => {
  it('[5.14] empty text, only whitespace, only a comment, and an empty list', () => {
    for (const text of ['', '\n\n', '   \n', '# only a comment\n', 'rules:\n', 'rules: []\n', 'rules: ~\n', 'rules: null\n']) {
      const r = parse(text);
      expect(r, JSON.stringify(text)).toEqual({ ruleSet: noRules, errors: [] });
    }
  });

  it('[5.14] a leading byte order mark is ignored, and lines are counted without it', () => {
    const r = parse('\uFEFFrules:\n  - capability: fs_write\n    effect: ask\n');
    expect(r.errors).toEqual([]);
    expect(r.ruleSet.rules[0]?.position.line).toBe(2);
  });

  it('[5.14] CRLF line endings give the same lines', () => {
    const r = parse(fixture('rules-b.yaml').replace(/\n/g, '\r\n'));
    expect(r.errors).toEqual([]);
    expect(r.ruleSet.rules.map((x) => x.position.line)).toEqual([2, 5]);
  });
});

describe('rule fields', () => {
  const only = (text: string): Rule => {
    const r = withRule(text);
    expect(r.errors, text).toEqual([]);
    expect(r.ruleSet.invalid, text).toEqual([]);
    return r.ruleSet.rules[0] as Rule;
  };
  const reason = (text: string): string => {
    const r = withRule(text);
    expect(r.errors, text).toEqual([]);
    expect(r.ruleSet.rules, text).toEqual([]);
    expect(r.ruleSet.invalid, text).toHaveLength(1);
    return r.ruleSet.invalid[0]?.reason ?? '';
  };
  // A rule that makes Kiro refuse the whole file: the errors that say so, and no rules at all (the other rule of the text is lost too).
  const refusal = (text: string): string[] => {
    const r = parse(`rules:\n  - capability: fs_read\n    effect: deny\n${text.split('\n').map((l, i) => (i === 0 ? `  - ${l}` : `    ${l}`)).join('\n')}\n`);
    expect(r.ruleSet, text).toMatchObject(noRules);
    expect(r.errors.length, text).toBeGreaterThan(0);
    for (const e of r.errors) expect(e.kiroRefuses, text).toBe(true);
    return r.errors.map((e) => e.message);
  };

  it('[5.14] match absent is null, and exclude absent is an empty list', () => {
    const rule = only('capability: fs_read\neffect: allow');
    expect(rule.match).toBeNull();
    expect(rule.exclude).toEqual([]);
  });

  it('[5.14] an empty exclude list is read as no exclude (it excludes nothing under any reading)', () => {
    expect(only('capability: fs_read\nexclude: []\neffect: allow').exclude).toEqual([]);
  });

  it('[5.14] patterns are kept as written, in order, repeats included', () => {
    expect(only('capability: fs_write\nmatch: [b, a, b]\nexclude: ["x/**", y]\neffect: deny')).toMatchObject({ match: ['b', 'a', 'b'], exclude: ['x/**', 'y'] });
  });

  it('[5.14] each of the four effects, and no other word, is an effect', () => {
    for (const effect of ['allow', 'ask', 'deny', 'evaluate']) expect(only(`capability: fs_write\neffect: ${effect}`).effect).toBe(effect);
    // Another text is an effect that Kiro refuses the file for (CT-FILE-003): the whole file is refused.
    for (const bad of ['Allow', 'ALLOW', 'block', 'yes', 'no', '""']) {
      expect(refusal(`capability: fs_write\neffect: ${bad}`), bad).toEqual([expect.stringMatching(/effect must be allow, ask, deny or evaluate.*Kiro refuses a file with another effect.*CT-FILE-003/)]);
    }
    // Something that is not text is not recorded: an invalid rule, and the rest of the file is read.
    for (const bad of ['5', 'true', '[allow]']) {
      expect(reason(`capability: fs_write\neffect: ${bad}`), bad).toMatch(/effect must be allow, ask, deny or evaluate \(found/);
      expect(reason(`capability: fs_write\neffect: ${bad}`), bad).not.toMatch(/Kiro refuses/);
    }
  });

  it('[5.13] a missing capability is refused by Kiro (CT-FILE-005); a missing effect, or an empty or non-text capability, is invalid', () => {
    expect(reason('capability: fs_write')).toBe('missing effect');
    expect(refusal('effect: ask')).toEqual([expect.stringMatching(/^missing capability.*CT-FILE-005/)]);
    expect(reason('capability: ""\neffect: ask')).toMatch(/non-empty name/);
    expect(reason('capability: 5\neffect: ask')).toMatch(/non-empty name/);
    expect(reason('capability: [fs_write]\neffect: ask')).toMatch(/non-empty name/);
  });

  it('[5.13] a name that no document lists is an unknown capability, and the check is case-sensitive', () => {
    expect(reason('capability: fs_destroy\neffect: deny')).toMatch(/unknown capability "fs_destroy"/);
    expect(reason('capability: FS_WRITE\neffect: deny')).toMatch(/unknown capability "FS_WRITE"/);
    expect(reason('capability: fs_write \neffect: deny'.replace('fs_write ', '"fs_write "'))).toMatch(/unknown capability/);
  });

  it('[5.19] every documented capability that is not modelled is unmodelled content, and the three meta names are meta-capabilities', () => {
    for (const name of ['shell', 'web_fetch', 'web_search', 'mcp', 'subagent', 'skill', 'power', 'context', 'diagnostics', 'sandbox_network']) {
      const r = withRule(`capability: ${name}\neffect: allow`);
      expect(r.ruleSet.rules, name).toEqual([]);
      expect(r.ruleSet.invalid, name).toEqual([]);
      expect(r.ruleSet.unmodelled, name).toEqual([expect.objectContaining({ kind: 'capability', key: name, line: 2 })]);
    }
    for (const name of ['all', 'builtin', 'filesystem']) {
      const r = withRule(`capability: ${name}\neffect: deny`);
      expect(r.ruleSet.unmodelled, name).toEqual([expect.objectContaining({ kind: 'meta-capability', key: name })]);
      expect(r.ruleSet.rules).toEqual([]);
    }
  });

  it('[5.19] a rule for an unmodelled capability is not checked further: its patterns have another syntax', () => {
    const r = withRule('capability: shell\nmatch: ["[unclosed"]\neffect: block\nnote: x');
    expect(r.ruleSet.invalid).toEqual([]);
    expect(r.ruleSet.unmodelled).toHaveLength(1);
  });

  it('[5.13] match: a missing value, a single string, a number, a mapping, an empty list, an item that is not text, an empty or malformed pattern', () => {
    expect(reason('capability: fs_write\nmatch:\neffect: ask')).toMatch(/match has no value/);
    expect(refusal('capability: fs_write\nmatch: README.md\neffect: ask')).toEqual([expect.stringMatching(/match is a single string.*Kiro refuses a file with one.*CT-FILE-001/)]);
    expect(reason('capability: fs_write\nmatch: 5\neffect: ask')).toMatch(/match must be a list of patterns/);
    expect(reason('capability: fs_write\nmatch: {a: 1}\neffect: ask')).toMatch(/match must be a list of patterns/);
    expect(reason('capability: fs_write\nmatch: [a, 5]\neffect: ask')).toMatch(/match item 2 is not text/);
    expect(reason('capability: fs_write\nmatch: [a, true]\neffect: ask')).toMatch(/match item 2 is not text/);
    expect(reason('capability: fs_write\nmatch: [a, ~]\neffect: ask')).toMatch(/match item 2 is not text/);
    expect(reason('capability: fs_write\nmatch: [a, [b]]\neffect: ask')).toMatch(/match item 2 is not text/);
    expect(reason('capability: fs_write\nmatch: [""]\neffect: ask')).toMatch(/match item 1 is not a valid pattern: the pattern is empty/);
    expect(reason('capability: fs_write\nmatch: ["[z-a]"]\neffect: ask')).toMatch(/runs backwards/);
    expect(reason('capability: fs_write\nmatch: ["{a,b}{a,b}{a,b}{a,b}{a,b}{a,b}{a,b}{a,b}"]\neffect: ask')).toMatch(/braces expand/);
  });

  it('[5.13] exclude: a single string, a number, a bad pattern', () => {
    expect(reason('capability: fs_write\nexclude: x\neffect: ask')).toMatch(/exclude is a single string/);
    expect(reason('capability: fs_write\nexclude: 5\neffect: ask')).toMatch(/exclude must be a list of patterns/);
    expect(reason('capability: fs_write\nexclude: ["[x"]\neffect: ask')).toMatch(/exclude item 1 is not a valid pattern/);
    expect(reason('capability: fs_write\nexclude:\neffect: ask')).toMatch(/exclude has no value/);
  });

  it('[5.13] several problems in one rule are given together, and the line is that of the first', () => {
    const r = withRule('capability: fs_destroy\nmatch: ["[x"]\nexclude: 5\neffect: 7');
    const only = r.ruleSet.invalid[0];
    expect(r.ruleSet.invalid).toHaveLength(1);
    expect(only?.reason).toMatch(/unknown capability "fs_destroy"/);
    expect(only?.reason).toMatch(/effect must be allow, ask, deny or evaluate/);
    expect(only?.reason).toMatch(/match item 1 is not a valid pattern/);
    expect(only?.reason).toMatch(/exclude must be a list of patterns/);
    expect(only?.line).toBe(2);
  });

  it('[5.13] every defect that Kiro refuses the file for is an error of its own, at its line, with no rules at all', () => {
    const r = parse(fixture('permissions-refused.yaml'));
    expect(r.ruleSet).toMatchObject(noRules);
    expect(r.errors.map((e) => [e.line, e.kiroRefuses])).toEqual([[4, true], [7, true], [8, true], [13, true]]);
    expect(r.errors.map((e) => e.message.match(/CT-FILE-\d+/)?.[0])).toEqual(['CT-FILE-001', 'CT-FILE-003', 'CT-FILE-005', 'CT-FILE-009']);
  });

  it('[5.13] one rule with several refused defects gives one error for each, in the order of the lines', () => {
    const r = parse('rules:\n  - capability: fs_write\n    effect: nope\n    match: x\n    note: y\n');
    expect(r.errors.map((e) => [e.line, e.message.match(/CT-FILE-\d+/)?.[0]])).toEqual([[3, 'CT-FILE-003'], [4, 'CT-FILE-001'], [5, 'CT-FILE-009']]);
  });

  it('[5.13] a defect that Kiro refuses the file for beats the other defects and the unmodelled content: only the refusals are reported', () => {
    const r = parse('policies: [a]\nrules:\n  - capability: fs_destroy\n    effect: deny\n  - capability: shell\n    effect: allow\n  - capability: fs_write\n    effect: nope\n');
    expect(r.ruleSet).toMatchObject(noRules);
    expect(r.errors.map((e) => e.line)).toEqual([8]);
  });

  it('[5.13] a rule is refused through an alias too, once for each place that it is written', () => {
    const r = parse('rules:\n  - &r {capability: fs_write, effect: nope}\n  - *r\n');
    expect(r.ruleSet).toMatchObject(noRules);
    expect(r.errors.map((e) => e.line)).toEqual([2, 2]);
  });

  it('[5.13] an unknown key in a rule makes Kiro refuse the file, and a key that is not text makes the rule invalid', () => {
    expect(refusal('capability: fs_write\neffect: ask\nnote: x')).toEqual([expect.stringMatching(/unknown key "note".*CT-FILE-009/)]);
    expect(reason('capability: fs_write\neffect: ask\n? [a]\n: b')).toMatch(/key of a rule must be plain text/);
  });

  it('[5.13] an item that is not a mapping: a string, a number, a list, an empty item', () => {
    for (const item of ['"text"', '5', '[a]', '~']) {
      const r = parse(`rules:\n  - ${item}\n`);
      expect(r.ruleSet.invalid, item).toEqual([{ line: 2, reason: expect.stringMatching(/a rule must be a mapping/) }]);
    }
  });

  it('[5.14] a rule keeps its line even when the mapping starts on the line after the dash', () => {
    const r = parse('rules:\n  -\n    capability: fs_write\n    effect: ask\n');
    expect(r.ruleSet.rules[0]?.position.line).toBe(3);
  });

  it('[5.14] __proto__ and constructor are ordinary text in a pattern, a scope and a key', () => {
    const r = parse('__proto__: 1\nconstructor: 2\nrules:\n  - capability: fs_write\n    match: ["__proto__", "constructor"]\n    effect: ask\n', '__proto__');
    expect(r.ruleSet.rules[0]).toMatchObject({ scope: '__proto__', match: ['__proto__', 'constructor'] });
    expect(r.ruleSet.unmodelled.map((u) => u.key)).toEqual(['__proto__', 'constructor']);
  });

  it('[5.14] top-level keys: policies and workspaceTrusted are named, others are unknown, and a key that is not text is reported without a name', () => {
    const r = parse('policies: [a]\nworkspaceTrusted: false\nRules: []\n5: x\n? [a, b]\n: y\n');
    expect(r.errors).toEqual([]);
    expect(r.ruleSet.unmodelled.map((u) => [u.kind, u.key])).toEqual([
      ['policies', 'policies'],
      ['workspace-trusted', 'workspaceTrusted'],
      ['unknown-key', 'Rules'],
      ['unknown-key', '5'],
      ['unknown-key', null],
    ]);
  });
});

describe('hostile documents', () => {
  const bomb = (levels: number): string => {
    const lines = ['l0: &l0 [x, x, x, x, x, x, x, x, x]'];
    for (let i = 1; i <= levels; i++) lines.push(`l${i}: &l${i} [${Array.from({ length: 9 }, () => `*l${i - 1}`).join(', ')}]`);
    return lines.join('\n') + '\n';
  };

  it('[5.14] an alias-expansion bomb (more than 100 aliases) is refused quickly, because the aliases are never expanded', () => {
    const started = Date.now();
    const r = parse(bomb(20));
    expect(Date.now() - started).toBeLessThan(2000);
    expect(r.ruleSet).toMatchObject(noRules);
    expect(r.errors).toEqual([{ line: 1, kiroRefuses: false, message: 'the file has 180 aliases; at most 100 are read' }]);
  });

  it('[5.14] a file of 99 aliases that nest is read quickly too: the nested lists are never walked', () => {
    const started = Date.now();
    const r = parse(bomb(11));
    expect(Date.now() - started).toBeLessThan(2000);
    expect(r.errors).toEqual([]);
    expect(r.ruleSet.unmodelled).toHaveLength(12);
  });

  it('[5.14] exactly 100 aliases are read and 101 are refused', () => {
    const anchors = (n: number) => `a: &a x\n${Array.from({ length: n }, (_, i) => `k${i}: *a`).join('\n')}\n`;
    expect(parse(anchors(100)).errors).toEqual([]);
    expect(parse(anchors(101)).errors).toEqual([{ line: 1, kiroRefuses: false, message: 'the file has 101 aliases; at most 100 are read' }]);
  });

  it('[5.14] very deep nesting gives errors or rules and does not throw', () => {
    for (const depth of [1000, 100_000]) {
      const r = parse('rules: ' + '['.repeat(depth) + ']'.repeat(depth) + '\n');
      expect(r.ruleSet.rules).toEqual([]);
      expect(r.errors.length).toBeGreaterThan(0);
    }
  });

  it('[5.14] a very long line and many rules are read in linear time', () => {
    const many = 'rules:\n' + Array.from({ length: 5000 }, (_, i) => `  - {capability: fs_write, match: ["p${i}/**"], effect: ask}`).join('\n') + '\n';
    const started = Date.now();
    const r = parse(many);
    expect(Date.now() - started).toBeLessThan(5000);
    expect(r.ruleSet.rules).toHaveLength(5000);
    expect(r.ruleSet.rules[4999]?.position.line).toBe(5001);
  });
});

describe('the dependency', () => {
  it('[5.14] packages/core lists yaml at exactly the pinned version, as its only runtime dependency', () => {
    const pkg = JSON.parse(readText(join(root, 'package.json'))) as { dependencies?: Record<string, string> };
    expect(pkg.dependencies).toEqual({ yaml: '2.9.1' });
  });

  it('[5.14] only permissions/parse.ts imports yaml', () => {
    const importers = listFiles(join(root, 'src'), '.ts')
      .filter((file) => /from\s+['"]yaml['"]|require\(\s*['"]yaml['"]|import\(\s*['"]yaml['"]/.test(readText(file)))
      .map((file) => rel(root, file));
    expect(importers).toEqual(['src/permissions/parse.ts']);
  });

  it('[5.14] the installed package is the pinned version, under the ISC licence, and has no dependencies of its own', () => {
    const installed = JSON.parse(readText(join(root, '..', '..', 'node_modules', 'yaml', 'package.json'))) as { version: string; license: string; dependencies?: object };
    expect(installed.version).toBe('2.9.1');
    expect(installed.license).toBe('ISC');
    expect(installed.dependencies ?? {}).toEqual({});
  });
});

// --- properties ---

type Item =
  | { kind: 'rule'; obj: Record<string, unknown> }
  | { kind: 'capability'; obj: Record<string, unknown> }
  | { kind: 'invalid'; obj: unknown };

const GOOD_PATTERNS = ['**', '*.ts', 'docs/**', 'README.md', '.gitignore', '{a,b}', '[ab]x', 'src/*.ts', '/tmp/x', '~/p', 'a b'];
const arbGoodPatterns: fc.Arbitrary<string[]> = fc.array(fc.constantFrom(...GOOD_PATTERNS), { minLength: 1, maxLength: 3 });
const arbEffect = fc.constantFrom('allow', 'ask', 'deny', 'evaluate');

const arbItem: fc.Arbitrary<Item> = fc.oneof(
  {
    weight: 4,
    arbitrary: fc
      .record({ capability: fc.constantFrom('fs_read', 'fs_write'), match: fc.option(fc.oneof(arbGoodPatterns, fc.constant<string[]>([])), { nil: undefined }), exclude: fc.option(arbGoodPatterns, { nil: undefined }), effect: arbEffect })
      .map((o): Item => ({ kind: 'rule', obj: { capability: o.capability, ...(o.match === undefined ? {} : { match: o.match }), ...(o.exclude === undefined ? {} : { exclude: o.exclude }), effect: o.effect } })),
  },
  {
    weight: 2,
    arbitrary: fc
      .record({ capability: fc.constantFrom('shell', 'web_fetch', 'mcp', 'all', 'builtin', 'filesystem', 'sandbox_network'), effect: arbEffect })
      .map((o): Item => ({ kind: 'capability', obj: o })),
  },
  {
    weight: 4,
    arbitrary: fc.constantFrom<unknown>(
      { capability: 'fs_destroy', effect: 'deny' },
      { capability: 'fs_write' },
      { capability: 'fs_write', match: ['[bad'], effect: 'ask' },
      { capability: 'fs_write', match: [''], effect: 'ask' },
      { capability: 'fs_write', match: [5], effect: 'ask' },
      { capability: 'fs_write', effect: 5 },
      'just text',
      5,
      [1, 2],
    ).map((obj): Item => ({ kind: 'invalid', obj })),
  },
);

const arbTopKey = fc.constantFrom('policies: [edit-workspace]', 'workspaceTrusted: true', 'extra: 1', 'other: {a: 1}', 'Rules: []');

describe('parser properties', () => {
  it('P-13 [5.14, 5.19] every top-level key and every item of rules is accounted for exactly once, at the line where it is', () => {
    fc.assert(
      fc.property(fc.array(arbItem, { maxLength: 12 }), fc.array(arbTopKey, { maxLength: 3 }), fc.array(arbTopKey, { maxLength: 3 }), (items, before, after) => {
        const lines: string[] = [...new Set(before)];
        lines.push('rules:');
        const itemLines: number[] = [];
        for (const item of items) {
          lines.push(`  - ${JSON.stringify(item.obj)}`);
          itemLines.push(lines.length);
        }
        const afterUnique = [...new Set(after)].filter((k) => !lines.includes(k));
        const keyLines: [string, number][] = [];
        before.forEach(() => undefined);
        lines.slice(0, lines.indexOf('rules:')).forEach((l, i) => keyLines.push([l.split(':')[0] as string, i + 1]));
        for (const k of afterUnique) {
          lines.push(k);
          keyLines.push([k.split(':')[0] as string, lines.length]);
        }
        const r = parse(lines.join('\n') + '\n');
        expect(r.errors).toEqual([]);
        const { rules, invalid, unmodelled } = r.ruleSet;

        // Every item of `rules` is in exactly one place, at its own line, and of the expected kind.
        items.forEach((item, i) => {
          const line = itemLines[i] as number;
          const hits = [
            ...rules.filter((x) => x.position.line === line).map(() => 'rule'),
            ...invalid.filter((x) => x.line === line).map(() => 'invalid'),
            ...unmodelled.filter((x) => x.line === line && (x.kind === 'capability' || x.kind === 'meta-capability')).map(() => 'capability'),
          ];
          expect(hits, `item ${i}: ${JSON.stringify(item.obj)}`).toEqual([item.kind]);
        });
        expect(rules.length + invalid.length + unmodelled.filter((u) => u.kind === 'capability' || u.kind === 'meta-capability').length).toBe(items.length);

        // Every other top-level key is unmodelled content, once, at its line.
        const topLevel = unmodelled.filter((u) => u.kind === 'policies' || u.kind === 'workspace-trusted' || u.kind === 'unknown-key');
        expect(topLevel.map((u) => [u.key, u.line])).toEqual([...keyLines].sort((a, b) => a[1] - b[1]));
        return true;
      }),
    );
  });

  it('P-13b [5.14] every rule that is returned is valid: a modelled capability, an effect, patterns that parse, and the lines of the text', () => {
    fc.assert(
      fc.property(fc.array(arbItem, { maxLength: 12 }), (items) => {
        const text = 'rules:\n' + items.map((i) => `  - ${JSON.stringify(i.obj)}`).join('\n') + '\n';
        const lineCount = text.split('\n').length;
        const { ruleSet, errors } = parse(text);
        expect(errors).toEqual([]);
        for (const rule of ruleSet.rules) {
          expect(['fs_read', 'fs_write']).toContain(rule.capability);
          expect(['allow', 'ask', 'deny', 'evaluate']).toContain(rule.effect);
          expect(rule.match === null || Array.isArray(rule.match)).toBe(true);
          for (const p of [...(rule.match ?? []), ...rule.exclude]) expect(parseGlob(p, { caseSensitive: true, dot: false, braces: true, classes: true, question: true, escapes: false, implicitChildren: false, trailingSlash: 'children', unanchored: false, dropDotSegments: false }).ok).toBe(true);
          expect(rule.position.line).toBeGreaterThanOrEqual(2);
          expect(rule.position.line).toBeLessThanOrEqual(lineCount);
        }
        return true;
      }),
    );
  });

  it('P-13e [5.13] a defect that Kiro refuses the file for gives errors that say so and no rules, wherever it is in the list, and every error is at the line of an item', () => {
    const refusing: unknown[] = [{ capability: 'fs_write', effect: 'block' }, { effect: 'ask' }, { capability: 'fs_write', match: 'README.md', effect: 'ask' }, { capability: 'fs_write', effect: 'ask', note: 'x' }];
    fc.assert(
      fc.property(fc.array(arbItem, { maxLength: 8 }), fc.constantFrom(...refusing), fc.nat({ max: 8 }), (items, bad, at) => {
        const all: unknown[] = items.map((i) => i.obj);
        const position = Math.min(at, all.length);
        all.splice(position, 0, bad);
        const lines = ['rules:', ...all.map((o) => `  - ${JSON.stringify(o)}`)];
        const r = parse(lines.join('\n') + '\n');
        expect(r.ruleSet).toMatchObject(noRules);
        expect(r.errors.length).toBeGreaterThanOrEqual(1);
        for (const e of r.errors) {
          expect(e.kiroRefuses).toBe(true);
          expect(e.line).toBeGreaterThanOrEqual(2);
          expect(e.line).toBeLessThanOrEqual(all.length + 1);
        }
        expect(r.errors.some((e) => e.line === position + 2)).toBe(true);
        return true;
      }),
    );
  });

  const YAMLISH = ['rules:', '- ', '  ', '\n', '\n', 'capability: ', 'fs_write', 'fs_read', 'shell', 'match: [', 'effect: ', 'ask', ']', '[', '{', '}', ',', '"', "'", ':', '#', '&a', '*a', '!t', '---', '...', '\t', '? ', '|', '>', 'policies:', 'null', '~', '5', '\ud800', '\u0000'] as const;
  const arbYamlish = fc.array(fc.constantFrom(...YAMLISH), { maxLength: 40 }).map((p) => p.join(''));

  it('P-13c [5.14] for any text: no throw, a malformed document gives no rules, every line is at least 1 and at most the number of lines, and the answer is the same twice', () => {
    fc.assert(
      fc.property(fc.oneof(arbYamlish, fc.string({ maxLength: 60 }), fc.string({ unit: 'binary', maxLength: 30 })), (text) => {
        const r = parse(text);
        const last = text.split('\n').length + 1;
        if (r.errors.length > 0) expect(r.ruleSet).toMatchObject(noRules);
        for (const e of r.errors) {
          expect(e.line).toBeGreaterThanOrEqual(1);
          expect(e.message.length).toBeGreaterThan(0);
          expect(e.message).not.toBe('the text could not be read');
        }
        for (const x of [...r.ruleSet.invalid, ...r.ruleSet.unmodelled]) {
          expect(x.line).toBeGreaterThanOrEqual(1);
          expect(x.line).toBeLessThanOrEqual(last);
          expect(x.reason.length).toBeGreaterThan(0);
        }
        for (const rule of r.ruleSet.rules) expect(rule.position.line).toBeGreaterThanOrEqual(1);
        expect(jsonEqual(parse(text), r)).toBe(true);
        return true;
      }),
    );
  });

  it('P-13d [5.14] the result is plain data: it survives a serialize and parse round trip, and the rule keys are unchanged', () => {
    fc.assert(
      fc.property(fc.array(arbItem, { maxLength: 8 }), (items) => {
        const r = parse('rules:\n' + items.map((i) => `  - ${JSON.stringify(i.obj)}`).join('\n') + '\n');
        const back = JSON.parse(JSON.stringify(r)) as PermissionsParse;
        expect(jsonEqual(back, r)).toBe(true);
        expect(back.ruleSet.rules.map(ruleKey)).toEqual(r.ruleSet.rules.map(ruleKey));
        return true;
      }),
    );
  });

  it('P-13e [5.9] reordering the items of the file never changes the set of valid rules (identity does not depend on the order)', () => {
    fc.assert(
      fc.property(fc.array(arbItem, { maxLength: 8 }), fc.nat(), (items, shift) => {
        const text = (list: Item[]): string => 'rules:\n' + list.map((i) => `  - ${JSON.stringify(i.obj)}`).join('\n') + '\n';
        const rotated = items.length === 0 ? items : [...items.slice(shift % items.length), ...items.slice(0, shift % items.length)];
        const keys = (t: string): string[] => parse(t).ruleSet.rules.map(ruleKey).sort();
        expect(keys(text(rotated))).toEqual(keys(text(items)));
        return true;
      }),
    );
  });

  it('[9.2] the generators produce every kind of item, with and without match and exclude, and top-level keys (fixed-seed sample)', () => {
    const items = fc.sample(arbItem, { numRuns: 300, seed: 20260111 });
    expect(new Set(items.map((i) => i.kind))).toEqual(new Set(['rule', 'capability', 'invalid']));
    const rules = items.filter((i) => i.kind === 'rule').map((i) => i.obj);
    expect(rules.some((o) => 'match' in o)).toBe(true);
    expect(rules.some((o) => !('match' in o))).toBe(true);
    expect(rules.some((o) => 'exclude' in o)).toBe(true);
    expect(new Set(fc.sample(arbTopKey, { numRuns: 60, seed: 1 })).size).toBeGreaterThan(3);
  });
});
