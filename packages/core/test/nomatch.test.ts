import { describe, expect, it } from 'vitest';
import type { Mode, Request, Rule, RuleSet, Verdict } from '../src/index.js';
import { evaluateWith } from '../src/permissions/evaluate.js';
import { PENDING } from '../src/permissions/profile.js';
import type { NoMatchPolicy } from '../src/permissions/profile.js';
import { RECORDED_PROFILE } from '../src/permissions/recorded.js';
import { cite, loadTable } from './support/conformance.js';
import type { EffectRow } from './support/conformance.js';
import { citationProblems, replayRow } from './support/replay.js';

// The built-in default when no rule applies (P1, task 35), one test for each row.
const table = loadTable();
const row = (id: string): EffectRow => table.rows.find((r) => r.id === id) as EffectRow;
const noMatch = (RECORDED_PROFILE.noMatch as { value: NoMatchPolicy }).value;

describe('the recorded default when no rule applies', () => {
  it('[5.15] the profile cites rows that exist with the versions that they have, and holds the recorded table', () => {
    expect(citationProblems(RECORDED_PROFILE, table)).toEqual([]);
    expect(noMatch).toEqual({ fs_read: { inside: 'allow', outside: 'ask' }, fs_write: { inside: 'ask', outside: 'ask' } });
  });

  const titles: Record<string, string> = {
    'CT-NOMATCH-001': 'fs_read inside the workspace, with a rule file that has only fs_write rules: allowed',
    'CT-NOMATCH-002': 'fs_read outside the workspace, with a rule file that has only a shell rule: asks (unanswered in headless mode)',
    'CT-NOMATCH-003': 'fs_write inside the workspace, with an fs_write rule that does not match: asks',
    'CT-NOMATCH-004': 'fs_write inside the workspace, with no permissions file at all: asks',
    'CT-NOMATCH-005': 'fs_read inside the workspace, with an fs_read rule that does not match: allowed (the default survives)',
    'CT-NOMATCH-006': 'fs_write outside the workspace (a path through ..), with an fs_write rule that does not match: asks',
  };
  for (const [id, title] of Object.entries(titles)) {
    it(`${cite(id)} ${title}`, () => {
      const r = replayRow(RECORDED_PROFILE, row(id));
      // CT-NOMATCH-006 is outside the workspace with a rule of its capability: how patterns match such a path is not
      // recorded, so the evaluator waits there and the row is not replayed.
      expect(r.status, r.detail).toBe(id === 'CT-NOMATCH-006' ? 'deferred' : 'match');
    });
  }
});

describe('the evaluator under the recorded default', () => {
  const NO_ORIGIN = { toolName: null, toolCallId: null, eventOrder: null } as const;
  const req = (over: Partial<Request> = {}): Request => ({ capability: 'fs_write', path: 'README.md', command: null, workspaceRoot: '/workspace/project', origin: NO_ORIGIN, ...over });
  const empty: RuleSet = { rules: [], invalid: [], unmodelled: [] };
  const rule = (over: Partial<Rule>): Rule => ({ scope: 'workspace', capability: 'fs_write', match: null, exclude: [], effect: 'allow', position: { line: 1 }, ...over });
  const run = (rules: Rule[], r: Request, mode: Mode): Verdict => evaluateWith(RECORDED_PROFILE, { ...empty, rules }, r, mode);
  const effect = (v: Verdict) => (v.status === 'effect' ? { effect: v.effect, ruleEffect: v.ruleEffect, decidedBy: v.decidedBy } : v);

  it('[5.10] the four defaults, in both modes, with the reason that says "no matching rule" and names the place', () => {
    const cases: [Request, string, string][] = [
      [req({ capability: 'fs_read', path: 'a.txt' }), 'allow', 'inside'],
      [req({ capability: 'fs_read', path: '/workspace/other.txt' }), 'ask', 'outside'],
      [req({ capability: 'fs_write', path: 'a.txt' }), 'ask', 'inside'],
      [req({ capability: 'fs_write', path: '/workspace/other.txt' }), 'ask', 'outside'],
    ];
    for (const [r, expected, place] of cases) {
      const i = run([], r, 'interactive');
      const h = run([], r, 'headless');
      expect(effect(i)).toEqual({ effect: expected, ruleEffect: expected, decidedBy: null });
      expect(effect(h)).toEqual({ effect: expected === 'ask' ? 'unanswered' : expected, ruleEffect: expected, decidedBy: null });
      for (const v of [i, h]) expect(v.reason).toMatch(new RegExp(`^no matching rule: Kiro's built-in default for ${r.capability} ${place} the workspace is ${expected}`));
    }
  });

  it('[5.10] a rule of another capability, or one that does not match, leaves the default in charge: an fs_read allow does not change an fs_write ask', () => {
    expect(effect(run([rule({ capability: 'fs_read', effect: 'allow' })], req(), 'interactive'))).toMatchObject({ effect: 'ask', decidedBy: null });
    expect(effect(run([rule({ match: ['docs/**'], effect: 'allow' })], req(), 'interactive'))).toMatchObject({ effect: 'ask', decidedBy: null });
    expect(effect(run([rule({ capability: 'fs_read', match: ['secrets/**'], effect: 'ask' })], req({ capability: 'fs_read', path: 'README.md' }), 'interactive'))).toMatchObject({ effect: 'allow', decidedBy: null });
  });

  it('[5.10] a capability that the table does not list waits (no row, no guess)', () => {
    const profile = { ...RECORDED_PROFILE, capabilities: ['fs_read', 'fs_write', 'fs_delete'] };
    const v = evaluateWith(profile, empty, req({ capability: 'fs_delete' }), 'interactive');
    expect(v).toMatchObject({ status: 'cannot-assess', code: 'conformance-pending' });
  });

  it('[5.10] with the table PENDING it waits and names P1, and only when no rule applies', () => {
    const profile = { ...RECORDED_PROFILE, noMatch: PENDING };
    expect(evaluateWith(profile, empty, req(), 'interactive')).toMatchObject({ status: 'cannot-assess', code: 'conformance-pending', reason: expect.stringMatching(/decision P1/) });
    expect(evaluateWith(profile, { ...empty, rules: [rule({ effect: 'deny' })] }, req(), 'interactive')).toMatchObject({ status: 'effect', effect: 'deny' });
  });
});
