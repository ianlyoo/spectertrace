import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createTimeline } from '../../src/core';
import type { DivergenceResult, DivergenceRow, Event, Mode } from '../../src/core';
import { UNKNOWN_LABEL } from '../../src/model/strip';
import { buildView } from '../../src/model/view';
import type { View } from '../../src/model/view';
import { parseCandidate } from '../../src/rules/candidate';
import { arbDivergenceResult, arbDivergenceRow, arbEventsFor, resultOf } from '../support/arb';
import type { RowSpec } from '../support/arb';
import { deepFreeze } from '../support/guards';

const candA = parseCandidate('A', 'rules:\n  - capability: fs_write\n    effect: ask\n', null);
const candB = parseCandidate('B', '', null);
const arbMode = fc.constantFrom<Mode>('interactive', 'headless');
const specs = (n: number): RowSpec[] => Array.from({ length: n }, (_, i) => ({ toolCallId: `tool-${i}`, toolName: 'Replace in File', path: `f${i}.md` }));

const sessionOf = (events: Event[]) => ({ events, decisions: createTimeline(events).trailAll });
const callOrders = (events: readonly Event[]): number[] => events.filter((e) => e.kind === 'tool_call').map((e) => e.order);

// A generated result whose rows point at the calls of `events`.
const align = (result: DivergenceResult, events: readonly Event[]): DivergenceResult => {
  const orders = callOrders(events);
  return resultOf(result.rows.map((r, i) => ({ ...r, eventOrder: orders[i % Math.max(1, orders.length)] ?? r.eventOrder })));
};

const arbCase = fc.record({ result: arbDivergenceResult, events: arbEventsFor(specs(5)), mode: arbMode });

const verdictLabels = ['allow', 'ask', 'deny', 'Kiro decides at run time', 'unanswered', 'Cannot assess'];

describe('the view', () => {
  it('P-W4 [4.1] one row per DivergenceRow, in order, including not comparable rows and rows with no request', () => {
    fc.assert(
      fc.property(arbCase, ({ result, events, mode }) => {
        const view = buildView({ session: sessionOf(events), a: candA, b: candB, result, mode });
        expect(view.rows).toHaveLength(result.rows.length);
        view.rows.forEach((r, i) => {
          const core = result.rows[i] as DivergenceRow;
          expect(r.index).toBe(core.index);
          expect(r.source).toEqual(core.source);
          expect(r.comparable).toBe(core.comparable);
          expect(r.differs).toBe(core.differs);
          expect(typeof r.request).toBe('string');
        });
      }),
    );
  });

  it('P-W5 [3.2, 6.8, 6.12] equal inputs give deeply equal views on frozen inputs; Headless on and off returns the first view', () => {
    fc.assert(
      fc.property(arbCase, ({ result, events }) => {
        const session = deepFreeze(sessionOf(events));
        const frozen = deepFreeze(result);
        const input = { session, a: candA, b: candB, result: frozen };
        const first = buildView({ ...input, mode: 'interactive' });
        expect(buildView({ ...input, mode: 'interactive' })).toEqual(first);
        buildView({ ...input, mode: 'headless' });
        expect(buildView({ ...input, mode: 'interactive' })).toEqual(first);
        expect(buildView({ ...input, mode: 'interactive', previous: first })).toEqual(first);
      }),
    );
  });

  it('[3.2] a row view that has not changed is reused from the previous view', () => {
    const [events, result] = fc.sample(arbEventsFor(specs(3)), 1).flatMap((e) => [e, fc.sample(arbDivergenceResult.filter((r) => r.rows.length >= 3), 1)[0] as DivergenceResult] as const);
    const session = sessionOf(events as Event[]);
    const input = { session, a: candA, b: candB, result: result as DivergenceResult, mode: 'interactive' as const };
    const first = buildView(input);
    const again = buildView({ ...input, previous: first });
    again.rows.forEach((r, i) => expect(r).toBe(first.rows[i]));
  });

  it('P-W7 [5.3, 5.7, 7.4] rows after the point are dimmed and none at or before it is; the summary and strip do not depend on them', () => {
    fc.assert(
      fc.property(arbCase, fc.array(arbDivergenceRow(0), { minLength: 1, maxLength: 4 }), fc.integer({ min: 1, max: 12 }), ({ result, events, mode }, later, capacity) => {
        const session = sessionOf(events);
        const view = buildView({ session, a: candA, b: candB, result, mode, capacity });
        view.rows.forEach((r, i) => expect(r.dimmed).toBe(view.point !== null && i > view.point.index));
        if (view.point === null) return;
        const changed = resultOf(result.rows.map((r, i) => (i > (view.point as { index: number }).index ? { ...(later[i % later.length] as DivergenceRow), index: i, eventOrder: r.eventOrder, source: r.source } : r)));
        const view2 = buildView({ session, a: candA, b: candB, result: { ...changed, firstDifference: result.firstDifference }, mode, capacity });
        expect(view2.point).toEqual(view.point);
        expect(view2.summary).toEqual(view.summary);
        expect(view2.strip).toEqual(view.strip);
        for (const cell of view.strip) if (cell.dimmed) expect(cell.label).toBe(UNKNOWN_LABEL);
      }),
    );
  });

  it('P-W9 [6.5, 6.6] removing or changing every recorded decision leaves A and B, the point, the strip and the summary unchanged', () => {
    const scrub = (events: Event[]): Event[] =>
      events
        .filter((e) => e.kind !== 'permission_outcome' && e.kind !== 'tool_result')
        .map((e) => (e.kind === 'permission_request' ? { ...e, data: { ...e.data, resolved: false } } : e));
    const flip = (events: Event[]): Event[] =>
      events.map((e) => {
        if (e.kind === 'permission_outcome') return { ...e, data: { ...e.data, decision: e.data.decision === 'accept' ? ('reject' as const) : ('accept' as const) } };
        if (e.kind === 'tool_result') return { ...e, data: { ...e.data, success: e.data.success === true ? false : true } };
        return e;
      });
    fc.assert(
      fc.property(arbCase, ({ result, events, mode }) => {
        const aligned = align(result, events);
        const pick = (v: View) => ({ a: v.rows.map((r) => r.a), b: v.rows.map((r) => r.b), point: v.point, strip: v.strip, summary: v.summary, flags: v.flags });
        const base = pick(buildView({ session: sessionOf(events), a: candA, b: candB, result: aligned, mode }));
        for (const variant of [scrub(events), flip(events)]) {
          expect(pick(buildView({ session: sessionOf(variant), a: candA, b: candB, result: aligned, mode }))).toEqual(base);
        }
      }),
    );
  });

  it('P-W9 [6.5] no recorded label equals a verdict label', () => {
    fc.assert(
      fc.property(arbCase, ({ result, events, mode }) => {
        const view = buildView({ session: sessionOf(events), a: candA, b: candB, result: align(result, events), mode });
        for (const row of view.rows) {
          expect(verdictLabels).not.toContain(row.recorded.label);
          expect(row.recorded.label.startsWith('recorded: ')).toBe(true);
        }
      }),
    );
  });

  it('[4.14] the sentences and strip names predict nothing about what the agent would have done', () => {
    fc.assert(
      fc.property(arbCase, ({ result, events, mode }) => {
        const view = buildView({ session: sessionOf(events), a: candA, b: candB, result, mode });
        const text = [view.summary.headline, view.summary.detail, ...view.strip.map((c) => c.name)].join('\n');
        expect(text).not.toMatch(/\bwould (have )?(then|next|continue)|agent would|run stops|stopped/i);
      }),
    );
  });

  it('[4.15] an empty session gives zero rows and no point', () => {
    const view = buildView({ session: sessionOf([]), a: candA, b: candB, result: resultOf([]), mode: 'headless' });
    expect(view.rows).toEqual([]);
    expect(view.point).toBeNull();
    expect(view.strip).toEqual([]);
    expect(view.hasRecorded).toBe(false);
    expect(view.summary.headline).toBe('No recorded requests in this session.');
  });

  it('[3.5, 3.7, 3.8] the flags come from the Candidate alone', () => {
    const mixed = parseCandidate('B', 'policies: [x]\nrules:\n  - capability: fs_write\n    effect: ask\n  - capability: fs_write\n    match: ["[bad"]\n    effect: ask\n', null);
    const refused = parseCandidate('B', 'rules:\n  - capability: fs_write\n    effect: nope\n', null);
    const run = (b: typeof mixed) => buildView({ session: sessionOf([]), a: candA, b, result: resultOf([]), mode: 'interactive' }).flags;
    expect(run(mixed).A).toEqual({ invalidRulesPresent: false, unmodelledPresent: false, refused: false, empty: false });
    expect(run(mixed).B).toMatchObject({ invalidRulesPresent: true, unmodelledPresent: true, refused: false, empty: false });
    // One invalid effect makes Kiro refuse the whole file (core design 8.6): the flag says the cells do not describe Kiro.
    expect(run(refused).B).toMatchObject({ refused: true, empty: false });
    expect(run(candB).B.empty).toBe(true);
  });
});
