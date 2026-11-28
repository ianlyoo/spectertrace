import { describe, expect, it } from 'vitest';
import { lookupCheckedShape, parsePermissions } from '../../src/core';
import { copyReason } from '../../src/model/copy-reason';
import { parseCandidate } from '../../src/rules/candidate';

const only = (body: string) => parseCandidate('A', `rules:\n${body}`, null).entries[0]!.copy;

describe('[9.3] why a rule has no copy button', () => {
  it('names the shape in words, without an id', () => {
    const copy = only('  - capability: fs_write\n    exclude: [".github/**"]\n    effect: allow\n');
    expect(copy.checked).toBe(false);
    if (!copy.checked) expect(copyReason(copy)).toBe('no copy button: an allow rule on fs_write with no match and exclude patterns (dotfile, globstar) was not among the shapes checked against Kiro');
    const deny = only('  - capability: fs_read\n    match: ["secrets/**"]\n    effect: deny\n');
    if (!deny.checked) expect(copyReason(deny)).toBe('no copy button: a deny rule on fs_read with match patterns (globstar) was not among the shapes checked against Kiro');
    for (const c of [copy, deny]) if (!c.checked) expect(copyReason(c)).not.toMatch(/CT-|[A-Z]+-\d/);
  });

  it('a checked shape has no reason to give', () => {
    const rule = parsePermissions('rules:\n  - capability: fs_write\n    effect: ask\n', 'A').ruleSet.rules[0]!;
    expect(lookupCheckedShape(rule).checked).toBe(true);
  });
});
