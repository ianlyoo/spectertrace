import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { DivergenceRow, Mode, Verdict } from '../../src/core';
import { isDimmed, POINT_TEXT_DIFFER, POINT_TEXT_UNANSWERED, pointOf } from '../../src/model/point';
import type { Point } from '../../src/model/point';
import { codesOf, countRowOf, countUpTo, NO_REQUEST_KEY, sentences } from '../../src/model/summary';
import { buildStrip, UNKNOWN_LABEL } from '../../src/model/strip';
import { arbDivergenceResult, arbDivergenceRow, resultOf } from '../support/arb';

const arbMode = fc.constantFrom<Mode>('interactive', 'headless');
const unansweredSide = (v: Verdict): boolean => v.status === 'effect' && v.effect === 'unanswered';

const summaryOf = (rows: readonly DivergenceRow[], point: Point | null) => countUpTo(rows.map(countRowOf), point);
const stripOf = (rows: readonly DivergenceRow[], point: Point | null, capacity: number) => buildStrip(rows, point, capacity);

// Rows after the point replaced by other generated rows, keeping their index.
const withLaterRows = (rows: readonly DivergenceRow[], point: Point, later: readonly DivergenceRow[]): DivergenceRow[] =>
  rows.map((row, i) => (i > point.index ? { ...(later[i % Math.max(1, later.length)] ?? row), index: i, eventOrder: row.eventOrder, source: row.source } : row));

describe('the Divergence point', () => {
  it('P-W8 [7.2, 7.3, 4.10] interactive: the point is firstDifference; headless: the smaller of it and the first unanswered row', () => {
    fc.assert(
      fc.property(arbDivergenceResult, arbMode, (result, mode) => {
        const point = pointOf(result.rows, result.firstDifference, mode);
        const firstUnanswered = result.rows.findIndex((r) => unansweredSide(r.a) || unansweredSide(r.b));
        if (mode === 'interactive' || firstUnanswered < 0) {
          expect(point).toEqual(result.firstDifference === null ? null : { index: result.firstDifference, reason: 'differ' });
          return;
        }
        const diff = result.firstDifference;
        if (diff !== null && diff <= firstUnanswered) expect(point).toEqual({ index: diff, reason: 'differ' });
        else expect(point).toEqual({ index: firstUnanswered, reason: 'unanswered' });
        // a cannot-assess row is never the point on its own, and a differing point row is one that differs
        if (point !== null && point.reason === 'differ') expect(result.rows[point.index]?.differs).toBe(true);
        if (point !== null && point.reason === 'unanswered') {
          const row = result.rows[point.index] as DivergenceRow;
          expect(unansweredSide(row.a) || unansweredSide(row.b)).toBe(true);
        }
      }),
    );
  });

  it('P-W8 [7.3] a row where both are the same index gets the reason differ', () => {
    const rows = fc.sample(arbDivergenceRow(0), 1);
    const unans: Verdict = { status: 'effect', effect: 'unanswered', mode: 'headless', ruleEffect: 'ask', decidedBy: null, alsoMatched: [], reason: 'r', invalidRulesPresent: false, unmodelledPresent: false };
    const allow: Verdict = { ...unans, effect: 'allow', ruleEffect: 'allow' };
    const row = { ...(rows[0] as DivergenceRow), request: { capability: 'fs_write', path: 'a', command: null, workspaceRoot: null, origin: { toolName: null, toolCallId: null, eventOrder: null } }, a: unans, b: allow, comparable: true, differs: true };
    expect(pointOf([row], 0, 'headless')).toEqual({ index: 0, reason: 'differ' });
    expect(pointOf([{ ...row, differs: false, b: unans } as DivergenceRow], null, 'headless')).toEqual({ index: 0, reason: 'unanswered' });
  });

  it('P-W8 [4.10] a not comparable row never counts as differs', () => {
    fc.assert(
      fc.property(arbDivergenceResult, (result) => {
        const counted = summaryOf(result.rows, null);
        expect(counted.differing).toBe(result.rows.filter((r) => r.differs && r.comparable).length);
        expect(counted.differing).toBe(result.differingCount);
      }),
    );
  });
});

describe('counts', () => {
  it('P-W6 [5.6, 13.7] every number equals a recount over the rows it names, and n is the row count', () => {
    fc.assert(
      fc.property(arbDivergenceResult, arbMode, (result, mode) => {
        const point = pointOf(result.rows, result.firstDifference, mode);
        const c = summaryOf(result.rows, point);
        const named = point === null ? result.rows : result.rows.slice(0, point.index + 1);
        expect(c.n).toBe(result.rows.length);
        expect(c.k).toBe(named.length);
        expect(c.differing).toBe(named.filter((r) => r.differs).length);
        expect(c.notComparable).toBe(named.filter((r) => !r.comparable).length);
        expect(c.compared).toBe(named.filter((r) => r.comparable).length);
        expect([...c.reasons.values()].reduce((a, b) => a + b, 0)).toBe(c.notComparable);
        for (const [key, count] of c.reasons) {
          expect(named.filter((r) => !r.comparable && (codesOf(r.a, r.b).join(' + ') || NO_REQUEST_KEY) === key).length).toBe(count);
        }
      }),
    );
  });

  it('P-W7 [5.3, 5.7, 7.4] changing rows after the point changes no count, sentence or strip cell up to and after the point', () => {
    fc.assert(
      fc.property(arbDivergenceResult, arbMode, fc.array(arbDivergenceRow(0), { minLength: 1, maxLength: 5 }), fc.integer({ min: 1, max: 14 }), (result, mode, later, capacity) => {
        const point = pointOf(result.rows, result.firstDifference, mode);
        if (point === null) return;
        const changed = withLaterRows(result.rows, point, later);
        const c1 = summaryOf(result.rows, point);
        const c2 = summaryOf(changed, point);
        expect(c2).toEqual(c1);
        expect(sentences(c2, point)).toEqual(sentences(c1, point));
        // the whole strip is unchanged: cells at or before the point read the same rows, cells after carry a fixed label
        expect(stripOf(changed, point, capacity)).toEqual(stripOf(result.rows, point, capacity));
        for (const cell of stripOf(changed, point, capacity)) if (cell.dimmed) expect(cell).toMatchObject({ label: UNKNOWN_LABEL, note: null, name: expect.stringMatching(/: outcome unknown from here$/) });
      }),
    );
  });

  it('P-W18 [5.1 to 5.4] every sentence names A vs B and N, never "Kiro defaults", and holds "first K of N" exactly when a point exists', () => {
    fc.assert(
      fc.property(arbDivergenceResult, arbMode, (result, mode) => {
        const point = pointOf(result.rows, result.firstDifference, mode);
        const c = summaryOf(result.rows, point);
        const s = sentences(c, point);
        const text = `${s.headline} ${s.detail} ${s.reasons}`;
        expect(text).not.toMatch(/Kiro defaults|vs Kiro/i);
        if (result.rows.length === 0) {
          expect(s.headline).toBe('No recorded requests in this session.');
          return;
        }
        expect(s.headline).toContain('A vs B over');
        expect(s.headline).toContain(String(c.n));
        expect(s.headline.includes(`the first ${c.k} of ${c.n}`)).toBe(point !== null);
      }),
    );
  });

  it('[5.4] no difference with M not comparable rows says so; with none it does not', () => {
    const base = fc.sample(arbDivergenceRow(0), 1)[0] as DivergenceRow;
    const rows = [{ ...base, comparable: true, differs: false }, { ...base, comparable: false, differs: false }, { ...base, comparable: true, differs: false }];
    expect(sentences(summaryOf(rows, null), null).headline).toBe('A vs B over 3 recorded requests: no difference. 1 not comparable.');
    expect(sentences(summaryOf([rows[0] as DivergenceRow, rows[2] as DivergenceRow], null), null).headline).toBe('A vs B over 2 recorded requests: no difference.');
  });

  it('[4.15] N = 0 gives the empty sentence and no point', () => {
    const c = countUpTo([], null);
    expect(c).toMatchObject({ k: 0, n: 0, differing: 0, notComparable: 0, compared: 0 });
    expect(sentences(c, null)).toEqual({ headline: 'No recorded requests in this session.', detail: '', reasons: '' });
    expect(pointOf([], null, 'headless')).toBeNull();
    expect(buildStrip([], null, 10)).toEqual([]);
  });

  it('[7.3] the headless sentence says the call does not run and never says the run stops', () => {
    fc.assert(
      fc.property(arbDivergenceResult, (result) => {
        const point = pointOf(result.rows, result.firstDifference, 'headless');
        const s = sentences(summaryOf(result.rows, point), point);
        expect(`${s.headline} ${POINT_TEXT_UNANSWERED}`).not.toMatch(/run stops|run ends|stopped/i);
        if (point?.reason === 'unanswered') expect(s.headline).toContain('does not run');
      }),
    );
    expect(POINT_TEXT_DIFFER).toBe('A and B differ here');
  });

  it('[4.9] reason counts cover the counted rows only', () => {
    const rowsWithCodes = fc.sample(arbDivergenceResult.filter((r) => r.firstDifference !== null && r.firstDifference < r.rows.length - 1), 20);
    for (const result of rowsWithCodes) {
      const point = pointOf(result.rows, result.firstDifference, 'interactive') as Point;
      const all = summaryOf(result.rows, null);
      const upTo = summaryOf(result.rows, point);
      expect(upTo.notComparable).toBeLessThanOrEqual(all.notComparable);
      expect(upTo.k).toBe(point.index + 1);
    }
  });
});

describe('the strip', () => {
  it('P-W14 [7.1, 7.4, 7.10] cells cover every row exactly once, in order, for any capacity; the point is a cell of its own; capacity >= N gives one cell per row', () => {
    fc.assert(
      fc.property(arbDivergenceResult, arbMode, fc.integer({ min: 1, max: 20 }), (result, mode, capacity) => {
        const n = result.rows.length;
        const point = pointOf(result.rows, result.firstDifference, mode);
        const cells = buildStrip(result.rows, point, capacity);
        let next = 0;
        for (const cell of cells) {
          expect(cell.from).toBe(next);
          expect(cell.to).toBeGreaterThanOrEqual(cell.from);
          next = cell.to + 1;
        }
        expect(next).toBe(n);
        if (point !== null) {
          const pointCells = cells.filter((c) => c.isPoint);
          expect(pointCells).toHaveLength(1);
          expect(pointCells[0]).toMatchObject({ from: point.index, to: point.index });
          for (const cell of cells) expect(cell.dimmed).toBe(cell.from > point.index);
        } else {
          expect(cells.some((c) => c.isPoint || c.dimmed)).toBe(false);
        }
        if (capacity >= n) expect(cells).toHaveLength(n);
        else expect(cells.length).toBeLessThanOrEqual(Math.max(capacity, 3));
        for (const cell of cells) expect(cell.name).toMatch(/^request \d+( to \d+)? of \d+: /);
      }),
    );
  });

  it('[7.1] a single cell uses the row\'s own label, and a group the worst of its rows (a label, not a count)', () => {
    const base = fc.sample(arbDivergenceRow(0), 1)[0] as DivergenceRow;
    const rows = [
      { ...base, comparable: true, differs: false },
      { ...base, comparable: false, differs: false },
      { ...base, comparable: true, differs: true },
    ];
    expect(buildStrip(rows, null, 3).map((c) => c.label)).toEqual(['same', 'not comparable', 'differs']);
    expect(buildStrip(rows, null, 1)).toHaveLength(1);
    expect(buildStrip(rows, null, 1)[0]).toMatchObject({ label: 'differs', name: 'request 1 to 3 of 3: differs' });
    expect(buildStrip(rows.slice(0, 2), null, 1)[0]?.label).toBe('not comparable');
  });

  it('[7.4] the point cell names its note, the cells after it carry only the fixed label, and rows after are dimmed', () => {
    const base = fc.sample(arbDivergenceRow(0), 1)[0] as DivergenceRow;
    const rows = [0, 1, 2, 3].map((i) => ({ ...base, index: i, comparable: true, differs: i === 1 }));
    const cells = buildStrip(rows, { index: 1, reason: 'differ' }, 10);
    expect(cells.map((c) => c.label)).toEqual(['same', 'differs', UNKNOWN_LABEL, UNKNOWN_LABEL]);
    expect(cells[1]?.name).toBe('request 2 of 4: differs; A and B differ here');
    expect(cells[2]?.name).toBe('request 3 of 4: outcome unknown from here');
    expect(isDimmed(2, { index: 1, reason: 'differ' })).toBe(true);
    expect(isDimmed(1, { index: 1, reason: 'differ' })).toBe(false);
    expect(isDimmed(5, null)).toBe(false);
  });
});
