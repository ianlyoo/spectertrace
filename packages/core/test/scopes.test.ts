import { describe, expect, it } from 'vitest';
import type { Request, Rule, RuleSet } from '../src/index.js';
import { evaluateWith } from '../src/permissions/evaluate.js';
import { RECORDED_PROFILE } from '../src/permissions/recorded.js';
import { cite, loadTable } from './support/conformance.js';
import type { EffectRow } from './support/conformance.js';
import { citationProblems, replayRow } from './support/replay.js';

// Scopes and precedence (P2, task 36), one test for each row.
const table = loadTable();
const row = (id: string): EffectRow => table.rows.find((r) => r.id === id) as EffectRow;

describe('the recorded scopes', () => {
  it('[5.4] the profile cites rows that exist with the versions that they have; scope is a label (no value)', () => {
    expect(citationProblems(RECORDED_PROFILE, table)).toEqual([]);
    expect(RECORDED_PROFILE.scopes).toMatchObject({ value: null });
  });

  const titles: Record<string, string> = {
    'CT-SCOPE-001': 'a user allow does not override a workspace ask: the ask wins and names the workspace rule',
    'CT-SCOPE-002': 'a user deny is not overridden by a workspace allow',
    'CT-PRECEDENCE-001': 'an ask wins over an allow',
    'CT-PRECEDENCE-002': 'the order of the rules does not change the result',
    'CT-PRECEDENCE-003': 'a deny wins over an ask and an allow',
  };
  for (const [id, title] of Object.entries(titles)) {
    it(`${cite(id)} [5.4, 5.5] ${title}`, () => {
      const r = replayRow(RECORDED_PROFILE, row(id));
      expect(r.status, r.detail).toBe('match');
    });
  }

  it('[5.5] with the scope names user and workspace the scope labels the deciding rule and never changes the effect', () => {
    const NO_ORIGIN = { toolName: null, toolCallId: null, eventOrder: null } as const;
    const req: Request = { capability: 'fs_write', path: 'README.md', command: null, workspaceRoot: '/workspace/project', origin: NO_ORIGIN };
    const rule = (scope: string, effect: Rule['effect']): Rule => ({ scope, capability: 'fs_write', match: ['README.md'], exclude: [], effect, position: { line: 1 } });
    for (const [a, b] of [['user', 'workspace'], ['workspace', 'user']] as const) {
      const set: RuleSet = { rules: [rule(a, 'allow'), rule(b, 'deny')], invalid: [], unmodelled: [] };
      const v = evaluateWith(RECORDED_PROFILE, set, req, 'interactive');
      expect(v).toMatchObject({ status: 'effect', effect: 'deny' });
      expect(v.status === 'effect' && v.decidedBy?.scope).toBe(b);
    }
  });
});
