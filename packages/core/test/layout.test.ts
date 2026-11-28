import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { parsePermissions, ruleKey } from '../src/index.js';
import { MAX_ALIASES } from '../src/permissions/parse.js';
import { PENDING_PROFILE } from '../src/permissions/profile.js';
import { RECORDED_PROFILE } from '../src/permissions/recorded.js';
import { cite, loadTable } from './support/conformance.js';
import type { EffectRow } from './support/conformance.js';
import { citationProblems, replayRow } from './support/replay.js';
import { filled } from './support/syntheticProfile.js';

// The layout of the permissions file (P7, task 32), one test for each row that shows it. The text of each file is the
// one that the row holds.
const table = loadTable();
const file = (id: string): EffectRow => table.rows.find((r) => r.id === id) as EffectRow;
const parseRow = (id: string) => parsePermissions(file(id).file as string, 'workspace');

describe('the layout of the file: the rows of the probes', () => {
  it(`${cite('CT-FILE-008')} a bare list, with no rules key, is refused: an error that says so, and no rules`, () => {
    const r = parseRow('CT-FILE-008');
    expect(r.ruleSet).toMatchObject({ rules: [], invalid: [], unmodelled: [] });
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]).toMatchObject({ line: 1, kiroRefuses: true });
    expect(r.errors[0]?.message).toMatch(/top level is a list.*Kiro refuses a file like this and denies every tool call/);
  });

  it(`${cite('CT-FILE-013')} an unquoted pattern that starts with a star is an alias that names no anchor: refused, with advice to quote it`, () => {
    const r = parseRow('CT-FILE-013');
    expect(r.ruleSet.rules).toEqual([]);
    expect(r.errors).toEqual([expect.objectContaining({ line: 3, kiroRefuses: true, message: expect.stringMatching(/alias \*\.md names no anchor before it; quote a pattern that starts with \*/) })]);
  });

  it(`${cite('CT-FILE-007')} a YAML syntax error is refused, with the line of the library's error`, () => {
    const r = parseRow('CT-FILE-007');
    expect(r.ruleSet.rules).toEqual([]);
    expect(r.errors.length).toBeGreaterThan(0);
    expect(r.errors.every((e) => e.kiroRefuses && e.line >= 1 && /Kiro refuses a file like this/.test(e.message))).toBe(true);
  });

  it(`${cite('CT-FILE-010')} an unknown top-level key next to rules is accepted: unmodelled content, and the rule is read`, () => {
    const r = parseRow('CT-FILE-010');
    expect(r.errors).toEqual([]);
    expect(r.ruleSet.rules.map((x) => [x.capability, x.match, x.effect])).toEqual([['fs_write', ['**'], 'allow']]);
    expect(r.ruleSet.unmodelled).toEqual([expect.objectContaining({ kind: 'unknown-key', key: 'extra', line: 6 })]);
  });

  it(`${cite('CT-FILE-011', 'CT-FILE-012')} an anchor and an alias of it are two rules with one identity, both at the line where the anchored rule starts`, () => {
    for (const id of ['CT-FILE-011', 'CT-FILE-012']) {
      const r = parseRow(id);
      expect(r.errors, id).toEqual([]);
      expect(r.ruleSet.invalid, id).toEqual([]);
      expect(r.ruleSet.rules, id).toHaveLength(2);
      expect(r.ruleSet.rules.map(ruleKey)[0], id).toBe(r.ruleSet.rules.map(ruleKey)[1]);
      expect(r.ruleSet.rules.map((x) => x.position.line), id).toEqual([3, 3]);
      expect(r.ruleSet.rules[0], id).toMatchObject({ capability: 'fs_write', match: ['README.md'], effect: 'ask' });
    }
  });

  it(`${cite('CT-FILE-014', 'CT-FILE-015')} policies: is accepted and reported as unmodelled content, and the explicit rule is read`, () => {
    for (const id of ['CT-FILE-014', 'CT-FILE-015']) {
      const r = parseRow(id);
      expect(r.errors, id).toEqual([]);
      expect(r.ruleSet.unmodelled.map((u) => u.kind), id).toEqual(['policies']);
      expect(r.ruleSet.rules.map((x) => [x.match, x.effect]), id).toEqual([[['README.md'], 'ask']]);
    }
  });

  it(`${cite('CT-FILE-002')} an empty match list is a rule that applies to every path: valid, with the empty list kept, and a different key from an absent match`, () => {
    const r = parseRow('CT-FILE-002');
    expect(r.errors).toEqual([]);
    expect(r.ruleSet.invalid).toEqual([]);
    expect(r.ruleSet.rules.map((x) => x.match)).toEqual([['**'], []]);
    const absent = parsePermissions('rules:\n  - capability: fs_write\n    effect: ask\n', 'workspace').ruleSet.rules[0];
    expect(ruleKey(r.ruleSet.rules[1] as never)).not.toBe(ruleKey(absent as never));
  });
});

describe('aliases', () => {
  const doc = (body: string): string => `rules:\n${body}`;

  it('[5.14] an alias can stand for a whole rule, a list of patterns, an effect or a capability', () => {
    const r = parsePermissions(
      doc(
        [
          '  - capability: &cap fs_write',
          '    match: &docs [docs/**, "*.md"]',
          '    effect: &eff ask',
          '  - capability: *cap',
          '    match: *docs',
          '    exclude: *docs',
          '    effect: *eff',
        ].join('\n') + '\n',
      ),
      'user',
    );
    expect(r.errors).toEqual([]);
    expect(r.ruleSet.invalid).toEqual([]);
    expect(r.ruleSet.rules.map((x) => [x.capability, x.match, x.exclude, x.effect])).toEqual([
      ['fs_write', ['docs/**', '*.md'], [], 'ask'],
      ['fs_write', ['docs/**', '*.md'], ['docs/**', '*.md'], 'ask'],
    ]);
  });

  it('[5.14] a pattern that is an alias of a text is that text, and an alias of a mapping where a text is wanted is not text', () => {
    const r = parsePermissions(doc('  - capability: fs_write\n    match: [&p "a/*", *p]\n    effect: deny\n  - capability: fs_write\n    match: [*m]\n    effect: deny\n').replace('rules:\n', 'm: &m {a: 1}\nrules:\n'), 'user');
    expect(r.errors).toEqual([]);
    expect(r.ruleSet.rules.map((x) => x.match)).toEqual([['a/*', 'a/*']]);
    expect(r.ruleSet.invalid).toEqual([expect.objectContaining({ reason: expect.stringMatching(/match item 1 is not text/) })]);
  });

  it('[5.14] an anchor on a top-level value that nobody uses is harmless, and the key is unmodelled content', () => {
    const r = parsePermissions('x: &a [1, 2]\nrules: []\n', 'user');
    expect(r.errors).toEqual([]);
    expect(r.ruleSet.unmodelled).toEqual([expect.objectContaining({ key: 'x' })]);
  });

  it('[5.14] the rules list itself can be an alias', () => {
    const r = parsePermissions('base: &b\n  - {capability: fs_read, effect: deny}\nrules: *b\n', 'user');
    expect(r.errors).toEqual([]);
    expect(r.ruleSet.rules.map((x) => [x.capability, x.effect, x.position.line])).toEqual([['fs_read', 'deny', 2]]);
  });

  it('[5.14] a node that contains an alias of itself makes a cycle, which is never followed: the rule is invalid, and nothing loops', () => {
    const own = parsePermissions('rules:\n  - &a {capability: fs_write, effect: ask, match: *a}\n', 'user');
    expect(own.errors).toEqual([]);
    expect(own.ruleSet.rules).toEqual([]);
    expect(own.ruleSet.invalid).toEqual([expect.objectContaining({ reason: expect.stringMatching(/match must be a list of patterns/) })]);
    const list = parsePermissions('rules: &a [*a, *a]\n', 'user');
    expect(list.errors).toEqual([]);
    expect(list.ruleSet.invalid).toHaveLength(2);
  });

  it('[5.14] the limit is MAX_ALIASES references in one file, counted where they are written', () => {
    expect(MAX_ALIASES).toBe(100);
    const rule = '  - &r {capability: fs_write, match: [a], effect: ask}\n';
    const many = (n: number) => `rules:\n${rule}${'  - *r\n'.repeat(n)}`;
    const ok = parsePermissions(many(100), 'u');
    expect(ok.errors).toEqual([]);
    expect(ok.ruleSet.rules).toHaveLength(101);
    expect(parsePermissions(many(101), 'u').errors).toEqual([{ line: 1, kiroRefuses: false, message: 'the file has 101 aliases; at most 100 are read' }]);
  });

  it('[5.14] a rule that is aliased 100 times is read in linear time', () => {
    const big = `rules:\n  - &r\n    capability: fs_write\n    match: [${Array.from({ length: 2000 }, (_, i) => `"p${i}/**"`).join(', ')}]\n    effect: ask\n${'  - *r\n'.repeat(100)}`;
    const started = Date.now();
    const r = parsePermissions(big, 'u');
    expect(Date.now() - started).toBeLessThan(5000);
    expect(r.errors).toEqual([]);
    expect(r.ruleSet.rules).toHaveLength(101);
  });
});

describe('explicit tags and the other documents', () => {
  it('[5.14] an explicit tag is still an error (no row shows what Kiro does with one), and it is not marked as refused by Kiro', () => {
    const r = parsePermissions('rules:\n  - !custom {capability: fs_write, effect: ask}\n', 'u');
    expect(r.ruleSet.rules).toEqual([]);
    expect(r.errors.some((e) => e.line === 2 && /tag \(!custom\)/.test(e.message))).toBe(true);
    expect(r.errors.every((e) => !e.kiroRefuses)).toBe(true);
  });

  it('[5.14] a duplicate key and a second document are errors that no row covers: not marked as refused by Kiro', () => {
    expect(parsePermissions('rules: []\nrules: []\n', 'u').errors.every((e) => !e.kiroRefuses)).toBe(true);
    expect(parsePermissions('rules: []\n---\nrules: []\n', 'u').errors.every((e) => !e.kiroRefuses)).toBe(true);
  });

  it('[5.14] every other YAML syntax error is marked as refused by Kiro (one row shows a syntax error, CT-FILE-007)', () => {
    for (const text of ['rules: [a\n', 'rules:\n\t- a\n', 'rules: {a: 1\n', 'rules: "x\n']) {
      const r = parsePermissions(text, 'u');
      expect(r.errors.length, text).toBeGreaterThan(0);
      expect(r.errors.every((e) => e.kiroRefuses), text).toBe(true);
    }
  });
});

describe('the profile field and the replay of the rows', () => {
  it('[5.15] RECORDED_PROFILE fills the layout and the rejections with rows that exist and the version that they have', () => {
    expect(citationProblems(RECORDED_PROFILE, table)).toEqual([]);
    expect(RECORDED_PROFILE.layout).not.toBe('PENDING');
    expect(RECORDED_PROFILE.invalidRules).not.toBe('PENDING');
    expect(PENDING_PROFILE.layout).toBe('PENDING');
  });

  it('[5.15] with the layout and the rejections filled, every row about a refused file replays as a match', () => {
    const profile = { ...PENDING_PROFILE, layout: filled(null), invalidRules: filled(null) };
    const refused = table.rows.filter((r): r is EffectRow => r.area === 'FILE' && (r as EffectRow).observed.effect === 'file-refused');
    expect(refused.map((r) => r.id)).toEqual(['CT-FILE-001', 'CT-FILE-003', 'CT-FILE-005', 'CT-FILE-007', 'CT-FILE-008', 'CT-FILE-009', 'CT-FILE-013']);
    for (const r of refused) expect(replayRow(profile, r).status, r.id).toBe('match');
  });

  it('[5.15] a FILE row is pending while the layout or the rejections are PENDING', () => {
    expect(replayRow(PENDING_PROFILE, file('CT-FILE-008')).status).toBe('pending');
    expect(replayRow({ ...PENDING_PROFILE, layout: filled(null) }, file('CT-FILE-008')).status).toBe('pending');
  });

  it('[5.15] a file that Kiro accepted but the parser refuses is a mismatch, and so is one that Kiro refused and the parser accepts', () => {
    const profile = { ...PENDING_PROFILE, layout: filled(null), invalidRules: filled(null) };
    const accepted = { ...file('CT-FILE-010'), file: 'rules: 5\n' } as EffectRow;
    expect(replayRow(profile, accepted)).toMatchObject({ status: 'mismatch', detail: expect.stringMatching(/expected the file to be accepted/) });
    const refused = { ...file('CT-FILE-008'), file: 'rules: []\n' } as EffectRow;
    expect(replayRow(profile, refused)).toMatchObject({ status: 'mismatch', detail: expect.stringMatching(/expected the file to be refused/) });
    const noText = { ...file('CT-FILE-008'), file: null } as EffectRow;
    expect(replayRow(profile, noText).status).toBe('mismatch');
  });
});

describe('properties', () => {
  it('[5.14] every error that says Kiro refuses the file comes with no rules, and the result is the same twice', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 80 }), (text) => {
        const r = parsePermissions(text, 'u');
        if (r.errors.some((e) => e.kiroRefuses)) expect(r.ruleSet).toMatchObject({ rules: [], invalid: [], unmodelled: [] });
        expect(parsePermissions(text, 'u')).toEqual(r);
      }),
    );
  });
});
