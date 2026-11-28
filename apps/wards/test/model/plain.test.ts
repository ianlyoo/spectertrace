import { describe, expect, it } from 'vitest';
import { DECLARED_NOTE, plain } from '../../src/model/plain';

describe('[3.4a, 4.7] plain words for Core messages', () => {
  it('removes a bracketed row id and keeps it', () => {
    const p = plain('match is a single string; write a list. Kiro refuses a file with one and denies every tool call (CT-FILE-001)');
    expect(p.text).toBe('match is a single string; write a list. Kiro refuses a file with one and denies every tool call');
    expect(p.ids).toEqual(['CT-FILE-001']);
  });

  it('removes a list of ids and a nested id, and a decision id', () => {
    const p = plain('Kiro refused the permissions file (line 3: bad (CT-FILE-001)) and denies every call until fixed (CT-FILE-003, CT-FILE-005). Needs the default (decision P1)');
    expect(p.text).toBe('Kiro refused the permissions file (line 3: bad) and denies every call until fixed. Needs the default');
    expect(p.ids).toEqual(['CT-FILE-001', 'CT-FILE-003', 'CT-FILE-005', 'P1']);
  });

  it('agrees the number with the noun', () => {
    expect(plain('the most restrictive effect among the 1 rule that apply is ask').text).toBe('the most restrictive effect among the 1 rule that applies is ask');
    expect(plain('the most restrictive effect among the 3 rules that apply is ask').text).toBe('the most restrictive effect among the 3 rules that apply is ask');
  });

  it('leaves text without ids unchanged', () => {
    const p = plain('no rule applied (the default for a read is allow)');
    expect(p.text).toBe('no rule applied (the default for a read is allow)');
    expect(p.ids).toEqual([]);
  });

  it('[4.16] drops the declared-row sentence only when told to', () => {
    const reason = 'allow by rule. The tool mapping for this request is declared by the adapter (APPROVAL-1), not recorded in Kiro.';
    expect(plain(reason, { declared: true }).text).toBe('allow by rule.');
    expect(plain(reason).ids).toEqual(['APPROVAL-1']);
    expect(DECLARED_NOTE).toContain('not a Kiro tool');
  });
});
