import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { ConformanceInfo, Verdict } from '../../src/core';
import { profileLine } from '../../src/model/profile';
import { rootHint, rootOption } from '../../src/model/root';
import { arbVerdict, CANNOT_ASSESS_CODES } from '../support/arb';

const blank = fc.array(fc.constantFrom(' ', '\t', '\n', '\r', '\u00a0', '\u2003'), { maxLength: 8 }).map((a) => a.join(''));

describe('root option and hint', () => {
  it('P-W19 [1.14] rootOption returns no workspaceRoot key for blank text and never null', () => {
    fc.assert(
      fc.property(blank, (text) => {
        expect(rootOption(text)).toEqual({});
        expect('workspaceRoot' in rootOption(text)).toBe(false);
      }),
    );
    fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 30 }), blank, blank, (core, pre, post) => {
        const text = `${pre}${core}${post}`;
        const r = rootOption(text);
        expect(r.workspaceRoot === null).toBe(false);
        if (text.trim() === '') expect(r).toEqual({});
        else expect(r.workspaceRoot).toBe(text.trim());
      }),
    );
  });

  it('[1.14] regression: whitespace-only text from a non-empty draw is blank', () => {
    expect(rootOption(' ')).toEqual({});
  });

  it('P-W19 [1.14] rootHint is true exactly when a no-workspace-root verdict is present, and is a boolean', () => {
    fc.assert(
      fc.property(fc.array(fc.record({ a: arbVerdict, b: arbVerdict }), { maxLength: 6 }), (rows) => {
        const expected = rows.some((r) => [r.a, r.b].some((v: Verdict) => v.status === 'cannot-assess' && v.code === 'no-workspace-root'));
        const hint = rootHint(rows);
        expect(typeof hint).toBe('boolean');
        expect(hint).toBe(expected);
      }),
    );
    expect(CANNOT_ASSESS_CODES).toContain('no-workspace-root');
  });
});

const info = (versions: string[], pending: string[]): ConformanceInfo => ({
  versions,
  checkedShapes: 0,
  pending: pending.map((summary, i) => ({ decision: 'P1', field: `f${i}`, summary })),
  declaredTools: [],
  unverifiedFeatures: [],
});

describe('[8.3] profile line', () => {
  it('[8.3] with no versions it says that no behaviour is recorded and how many decisions are pending', () => {
    const line = profileLine(info([], ['one thing', 'another thing']));
    expect(line.text).toBe('No Kiro behaviour is recorded in this build yet (2 decisions pending): verdicts that need it show Cannot assess.');
    expect(line.pending).toEqual(['one thing', 'another thing']);
    expect(profileLine(info([], ['x'])).text).toContain('(1 decision pending)');
  });

  it('[8.3] with versions it names them and lists the pending summaries verbatim', () => {
    const line = profileLine(info(['Kiro IDE 1.5.11', 'kiro-cli 3.5.0'], ['the default when no rule applies']));
    expect(line.text).toContain('recorded in Kiro IDE 1.5.11 and kiro-cli 3.5.0.');
    expect(line.text).toContain('1 decision still pending');
    expect(line.pending).toEqual(['the default when no rule applies']);
    expect(profileLine(info(['kiro-cli 3.5.0'], [])).text).toBe('Verdicts follow behaviour recorded in kiro-cli 3.5.0.');
    expect(profileLine(info(['a 1', 'b 2', 'c 3'], [])).text).toBe('Verdicts follow behaviour recorded in a 1, b 2 and c 3.');
  });

  it('[8.3] Core\'s real info gives a line that names every pending summary', async () => {
    const { conformanceInfo } = await import('../../src/core');
    const real = conformanceInfo();
    const line = profileLine(real);
    expect(line.pending).toEqual(real.pending.map((p) => p.summary));
  });
});
