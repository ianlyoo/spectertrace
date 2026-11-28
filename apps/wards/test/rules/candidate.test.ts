import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { lookupCheckedShape, parsePermissions } from '../../src/core';
import { parseCandidate } from '../../src/rules/candidate';
import { arbCandidateText } from '../support/arb';

const mixed = readFileSync(resolve(process.cwd(), 'test/fixtures/permissions-mixed.yaml'), 'utf8');

describe('parse accounting', () => {
  it('P-W16 [3.4, 3.5, 3.6, 3.9] every error, invalid rule and unmodelled item appears once; each valid rule has one entry', () => {
    fc.assert(
      fc.property(arbCandidateText, fc.constantFrom('A' as const, 'B' as const), (text, name) => {
        const core = parsePermissions(text, name);
        const c = parseCandidate(name, text, null);
        expect(c.errors).toEqual(core.errors);
        expect(c.invalid).toEqual(core.ruleSet.invalid);
        expect(c.unmodelled).toEqual(core.ruleSet.unmodelled);
        expect(c.entries.map((e) => e.rule)).toEqual(core.ruleSet.rules);
        expect(c.entries.map((e) => e.line)).toEqual(core.ruleSet.rules.map((r) => r.position.line));
        // Nothing is listed twice: the lists are Core's lists, not a union of them.
        expect(c.errors.length + c.invalid.length + c.unmodelled.length + c.entries.length).toBe(
          core.errors.length + core.ruleSet.invalid.length + core.ruleSet.unmodelled.length + core.ruleSet.rules.length,
        );
      }),
    );
  });

  it('P-W17 [9.1, 9.2, 9.3, 9.8] an entry has copy.checked equal to lookupCheckedShape(rule).checked; invalid and unmodelled items have no entry', () => {
    fc.assert(
      fc.property(arbCandidateText, (text) => {
        const c = parseCandidate('A', text, null);
        for (const e of c.entries) expect(e.copy.checked).toBe(lookupCheckedShape(e.rule).checked);
        expect(c.entries.length).toBe(c.ruleSet.rules.length);
      }),
    );
  });

  it('[3.8] empty text gives empty: true and an empty rule set', () => {
    for (const text of ['', '   \n', '# only a comment\n']) {
      const c = parseCandidate('A', text, null);
      expect(c.empty, JSON.stringify(text)).toBe(true);
      expect(c.entries).toEqual([]);
    }
    expect(parseCandidate('A', 'rules:\n  - capability: fs_write\n    effect: ask\n', null).empty).toBe(false);
  });

  it('[3.13] a text over Core\'s limit keeps the previous candidate and carries Core\'s error', () => {
    const previous = parseCandidate('A', 'rules:\n  - capability: fs_write\n    effect: ask\n', null);
    const huge = `# ${'x'.repeat(2 * 1024 * 1024)}\n`;
    const kept = parseCandidate('A', huge, previous);
    expect(kept.entries).toEqual(previous.entries);
    expect(kept.text).toBe(previous.text);
    expect(kept.keptPrevious?.message).toBe(parsePermissions(huge, 'A').errors[0]?.message);
    // With nothing to keep, the error is shown as the Candidate's own.
    const first = parseCandidate('A', huge, null);
    expect(first.keptPrevious).toBeNull();
    expect(first.errors).toHaveLength(1);
    // An ordinary error does not keep the previous Candidate.
    const bad = parseCandidate('A', 'rules: [\n', previous);
    expect(bad.keptPrevious).toBeNull();
    expect(bad.text).toBe('rules: [\n');
  });

  it('[3.6] permissions-mixed.yaml lists its policies, workspaceTrusted, unknown key and unmodelled capability items with lines', () => {
    const c = parseCandidate('A', mixed, null);
    const kinds = c.unmodelled.map((u) => u.kind);
    expect(kinds).toEqual(expect.arrayContaining(['policies', 'workspace-trusted', 'unknown-key', 'capability']));
    for (const u of c.unmodelled) expect(u.line).toBeGreaterThan(0);
    expect(c.unmodelled.find((u) => u.kind === 'policies')?.line).toBe(2);
    expect(c.invalid.length).toBeGreaterThan(0);
    expect(c.entries.length).toBeGreaterThan(0);
  });

  it('[9.8] the entry text is the rule as Core writes it', () => {
    const c = parseCandidate('B', 'rules:\n  - capability: fs_write\n    match: [".gitignore"]\n    effect: ask\n', null);
    expect(c.entries[0]?.text).toContain('capability: fs_write');
    expect(c.entries[0]?.text).not.toMatch(/scope|line/);
  });
});
