import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { MAX_PERMISSIONS_TEXT, evaluate, parsePermissions, sameRuleSet } from '../src/index.js';
import type { Request, RuleSet, Verdict } from '../src/index.js';
import { divergeWith } from '../src/diverge/diverge.js';
import { evaluateWith } from '../src/permissions/evaluate.js';
import { PENDING_PROFILE } from '../src/permissions/profile.js';
import { RECORDED_PROFILE } from '../src/permissions/recorded.js';
import { arbMode, arbRequest, arbRuleSetWithExtras } from './support/arbitraries-rules.js';
import { toolCallEv } from './support/builders.js';
import { filled, profileWith } from './support/syntheticProfile.js';

const NO_ORIGIN = { toolName: null, toolCallId: null, eventOrder: null } as const;
const req = (over: Partial<Request> = {}): Request => ({ capability: 'fs_read', path: 'README.md', command: null, workspaceRoot: '/workspace/project', origin: NO_ORIGIN, ...over });
const ok = '  - capability: fs_write\n    effect: deny\n';
// One text for each defect that a CT-FILE row records Kiro refusing the file for.
const DEFECTS: readonly [string, string][] = [
  ['CT-FILE-001', 'rules:\n  - capability: fs_write\n    match: "docs/a.md"\n    effect: allow\n'],
  ['CT-FILE-003', 'rules:\n  - capability: fs_write\n    effect: maybe\n'],
  ['CT-FILE-005', 'rules:\n  - effect: allow\n'],
  ['CT-FILE-007', 'rules: [\n'],
  ['CT-FILE-008', '- capability: fs_write\n  effect: allow\n'],
  ['CT-FILE-009', 'rules:\n  - capability: fs_write\n    effect: allow\n    colour: red\n'],
  ['CT-FILE-013', 'rules:\n  - capability: fs_write\n    match:\n      - *.ts\n    effect: allow\n'],
];
const refusedSet = (text: string): RuleSet => parsePermissions(text, 'workspace').ruleSet;
const effectOf = (v: Verdict): string => (v.status === 'effect' ? v.effect : v.code);

describe('the parser carries the refusal on the rule set', () => {
  for (const [row, text] of DEFECTS) {
    it(`[5.25] ${row}: the rule set carries the first refusing error and no rules`, () => {
      const r = parsePermissions(text, 'workspace');
      const first = r.errors.find((e) => e.kiroRefuses);
      expect(first).toBeDefined();
      expect(r.ruleSet).toEqual({ rules: [], invalid: [], unmodelled: [], refusal: { line: first?.line, message: first?.message } });
    });
  }

  it('[5.25] with several refusing errors the first by line is carried', () => {
    const r = parsePermissions('rules:\n  - capability: fs_write\n    effect: maybe\n  - effect: allow\n', 'workspace');
    expect(r.errors.filter((e) => e.kiroRefuses).length).toBeGreaterThan(1);
    expect(r.ruleSet.refusal).toEqual({ line: r.errors[0]?.line, message: r.errors[0]?.message });
  });

  it('[5.25] a parse error without kiroRefuses leaves no refusal, and a valid file has none', () => {
    const dup = parsePermissions('rules: []\nrules: []\n', 'workspace');
    expect(dup.errors.length).toBeGreaterThan(0);
    expect(dup.errors.every((e) => !e.kiroRefuses)).toBe(true);
    expect(dup.ruleSet).toEqual({ rules: [], invalid: [], unmodelled: [] });
    expect(Object.hasOwn(refusedSet('rules:\n' + ok), 'refusal')).toBe(false);
    expect(Object.hasOwn(parsePermissions('x'.repeat(MAX_PERMISSIONS_TEXT + 1), 'workspace').ruleSet, 'refusal')).toBe(false);
  });

  it('[5.26] the size limit is exported, and the oversize error has its own code, not recorded as a refusal', () => {
    const over = parsePermissions('a'.repeat(MAX_PERMISSIONS_TEXT + 1), 'workspace');
    expect(over.errors).toEqual([expect.objectContaining({ code: 'text-too-large', kiroRefuses: false, line: 1 })]);
    const at = parsePermissions('a'.repeat(MAX_PERMISSIONS_TEXT), 'workspace');
    expect(at.errors.some((e) => e.code === 'text-too-large')).toBe(false);
    const others = DEFECTS.flatMap(([, text]) => parsePermissions(text, 'workspace').errors);
    expect(others.some((e) => e.code !== undefined)).toBe(false);
  });
});

describe('the evaluator: a refused file is its own verdict', () => {
  for (const [row, text] of DEFECTS) {
    it(`[5.25] ${row}: every request is refused-file, reads and shell included, in both modes`, () => {
      const set = refusedSet(text);
      const refusal = set.refusal as { line: number; message: string };
      for (const mode of ['interactive', 'headless'] as const) {
        for (const r of [req(), req({ capability: 'fs_write' }), req({ capability: 'shell', path: null, command: 'ls' }), req({ capability: 'web', path: null })]) {
          const v = evaluate(set, r, mode);
          expect(v).toMatchObject({ status: 'effect', effect: 'refused-file', mode, ruleEffect: 'deny', decidedBy: null, alsoMatched: [] });
          const reason = (v as { reason: string }).reason;
          expect(reason).toContain(`line ${refusal.line}: ${refusal.message}`);
          expect(reason).toContain('CT-FILE-001, CT-FILE-003, CT-FILE-005, CT-FILE-007, CT-FILE-008, CT-FILE-009, CT-FILE-013');
          expect(reason).toMatch(/denies every tool call, reads included/);
          expect(reason).toMatch(/neither a deny by a rule, nor an ask that nobody answered, nor a rejection by a person/);
        }
      }
    });
  }

  it('[5.25] the four things stay apart: a rule deny, unanswered, refused-file', () => {
    const deny = evaluate(parsePermissions('rules:\n' + ok, 'workspace').ruleSet, req({ capability: 'fs_write' }), 'interactive');
    const ask = evaluate(parsePermissions('rules:\n  - capability: fs_write\n    effect: ask\n', 'workspace').ruleSet, req({ capability: 'fs_write' }), 'headless');
    const refused = evaluate(refusedSet(DEFECTS[0]?.[1] as string), req({ capability: 'fs_write' }), 'headless');
    expect([effectOf(deny), effectOf(ask), effectOf(refused)]).toEqual(['deny', 'unanswered', 'refused-file']);
  });

  it('[5.25] a bad request is still bad-request, and a profile with no refusal row says conformance-pending', () => {
    const set = refusedSet(DEFECTS[0]?.[1] as string);
    expect(evaluate(set, { nope: 1 } as unknown as Request, 'interactive')).toMatchObject({ status: 'cannot-assess', code: 'bad-request' });
    expect(evaluateWith(PENDING_PROFILE, set, req(), 'interactive')).toMatchObject({ status: 'cannot-assess', code: 'conformance-pending' });
  });

  it('[5.25] the recorded profile cites exactly the seven CT-FILE rows', () => {
    expect(RECORDED_PROFILE.refusedFile).toMatchObject({ rows: ['CT-FILE-001', 'CT-FILE-003', 'CT-FILE-005', 'CT-FILE-007', 'CT-FILE-008', 'CT-FILE-009', 'CT-FILE-013'] });
  });

  it('[5.25] a hostile refusal value does not throw', () => {
    for (const refusal of [null, 5, 'x', [], {}, { line: 'a', message: 3 }]) {
      const v = evaluate({ rules: [], invalid: [], unmodelled: [], refusal } as unknown as RuleSet, req(), 'interactive');
      expect(v.status === 'effect' ? v.effect : 'none').toMatch(/refused-file|allow|ask|deny|none/);
    }
  });

  it('P-14 [5.25, 5.8, 9.7] for any rules in the refused set, any request and mode: refused-file, the same in both modes, and the rules are not read', () => {
    fc.assert(
      fc.property(arbRuleSetWithExtras, arbRequest, arbMode, (rules, request, mode) => {
        const set: RuleSet = { ...rules, refusal: { line: 3, message: 'm' } };
        const v = evaluate(set, request, mode);
        const other = evaluate(set, request, mode === 'headless' ? 'interactive' : 'headless');
        if (v.status === 'cannot-assess') return v.code === 'bad-request' && other.status === 'cannot-assess';
        return v.effect === 'refused-file' && other.status === 'effect' && other.effect === 'refused-file' && v.ruleEffect === 'deny';
      }),
    );
  });
});

describe('divergence and identity', () => {
  const TABLE = [{ id: 'SYN-1', nameSource: 'ide-tool-name', toolName: 'read_file', capability: 'fs_read', argument: { kind: 'path', key: 'path' } }] as const;
  const P = profileWith({ tools: filled([...TABLE]) });
  const events = [toolCallEv(1, { toolCallId: 'c1', tool: { name: 'read_file', nameSource: 'ide-tool-name' }, args: { path: 'a.txt' } })];
  const empty: RuleSet = { rules: [], invalid: [], unmodelled: [] };
  const refused = refusedSet(DEFECTS[0]?.[1] as string);
  const other = refusedSet(DEFECTS[3]?.[1] as string);
  const run = (a: RuleSet, b: RuleSet) => divergeWith(P, { a, b, events, mode: 'interactive', workspaceRoot: '/workspace/project' });

  it('[5.25, 8.2] a refused file differs from an empty rule set on a read, in both orders; two refused files do not differ', () => {
    for (const r of [run(refused, empty), run(empty, refused)]) {
      expect(r.firstDifference).toBe(0);
      expect(r.rows[0]?.comparable).toBe(true);
    }
    expect(run(refused, empty).rows[0]?.a).toMatchObject({ effect: 'refused-file' });
    expect(run(refused, other)).toMatchObject({ firstDifference: null, differingCount: 0 });
  });

  it('[5.25] sameRuleSet: a refused file is not the same as an empty one; two refused files are', () => {
    expect(sameRuleSet(refused, empty)).toBe(false);
    expect(sameRuleSet(empty, refused)).toBe(false);
    expect(sameRuleSet(refused, other)).toBe(true);
    expect(sameRuleSet(empty, empty)).toBe(true);
    const rule = { scope: 'workspace', capability: 'fs_read', match: null, exclude: [], effect: 'allow', position: { line: 1 } } as const;
    expect(sameRuleSet({ ...refused, rules: [rule] }, other)).toBe(true);
  });
});
