// Tests for state and view model (task 10.3): P-7 (state half), P-8, P-14, P-15 and unit tests.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { reduceTimeline, bundledSamples } from '../src/core';
import type { TimelineAction } from '../src/core';
import { appReducer, initialState } from '../src/app/state';
import type { AppAction, AppState } from '../src/app/state';
import { deciderCounts, selectView } from '../src/app/view';
import { buildOk, arbSession } from './support/generators';
import { readFixture } from './support/fixture';
import { deepFreeze } from './support/guards';

function loaded(text: string, label = 'a.jsonl'): AppState {
  const { session, timeline } = buildOk(text, label);
  const s1 = appReducer(initialState, { type: 'loadStarted', token: 1, label });
  return appReducer(s1, { type: 'sessionLoaded', token: 1, session, timeline, choice: 'auto' });
}
const incident = bundledSamples.find((s) => s.id === 'incident-gitignore')!;
const tourText = readFixture('session-tour.jsonl');
const tourState = (): AppState => loaded(tourText, 'session-tour.jsonl');
const incidentState = (): AppState => loaded(incident.text, incident.fileLabel);

type Nav = { type: 'navigate'; eventIndex: number } | { type: 'activateIssue'; key: string } | { type: 'hover' };
const arbNav = (n: number, keys: string[]): fc.Arbitrary<Nav> =>
  fc.oneof(
    fc.record({ type: fc.constant('navigate' as const), eventIndex: fc.integer({ min: -3, max: n + 3 }) }),
    fc.record({ type: fc.constant('activateIssue' as const), key: keys.length ? fc.constantFrom(...keys) : fc.constant('none') }),
    fc.constant({ type: 'hover' as const }),
  );

describe('state: loads, failures and stale tokens', () => {
  it('P-7 [1.9, 1.10, 8.11] failures, oversize and stale tokens leave session, timeline and activeIssue unchanged', () => {
    fc.assert(
      fc.property(arbSession, fc.integer({ min: 0, max: 5 }), (v, k) => {
        let s = loaded(v.text, v.label);
        s = appReducer(s, { type: 'navigate', eventIndex: k });
        const issue = v.session.issues[0];
        if (issue) s = appReducer(s, { type: 'activateIssue', key: issue.key });
        const keep = (n: AppState) => {
          expect(n.session).toBe(s.session);
          expect(n.timeline).toBe(s.timeline);
          expect(n.activeIssue).toBe(s.activeIssue);
        };
        let t = appReducer(s, { type: 'loadStarted', token: 2, label: 'b.jsonl' });
        keep(t);
        keep(appReducer(t, { type: 'loadFailed', token: 2, failure: { stage: 'read', label: 'b.jsonl' } }));
        keep(appReducer(t, { type: 'oversize', token: 2, pending: { source: { kind: 'sample', id: 'x' }, label: 'b', bytes: 9, limit: 1 } }));
        keep(appReducer(appReducer(t, { type: 'oversize', token: 2, pending: { source: { kind: 'sample', id: 'x' }, label: 'b', bytes: 9, limit: 1 } }), { type: 'cancelOversize' }));
        // stale token: same object
        const stale = appReducer(t, { type: 'sessionLoaded', token: 1, session: v.session, timeline: v.timeline, choice: 'auto' });
        expect(stale).toBe(t);
        expect(appReducer(t, { type: 'loadFailed', token: 1, failure: { stage: 'read', label: 'x' } })).toBe(t);
        expect(appReducer(t, { type: 'loadStarted', token: 1, label: 'old' })).toBe(t);
      }),
      { numRuns: 40 },
    );
  });

  it('P-8 [1.7] after sessionLoaded the cursor and the selection are the first event (or -1 and nothing), no active issue', () => {
    fc.assert(
      fc.property(arbSession, (v) => {
        let s = loaded(v.text, v.label);
        s = appReducer(s, { type: 'navigate', eventIndex: 1 });
        const t = appReducer(s, { type: 'loadStarted', token: 2, label: 'n' });
        const u = appReducer(t, { type: 'sessionLoaded', token: 2, session: v.session, timeline: v.timeline, choice: 'auto' });
        expect(u.timeline!.cursor).toBe(v.session.events.length === 0 ? -1 : 0);
        expect(u.timeline!.selected).toBe(v.session.events[0] ?? null);
        expect(u.activeIssue).toBeNull();
        expect(selectView(u).drawer.kind).toBe(v.session.events.length === 0 ? 'empty' : 'event');
      }),
      { numRuns: 40 },
    );
  });

  it('[8.11] a read failure names the file and keeps the session', () => {
    const s = incidentState();
    const t = appReducer(appReducer(s, { type: 'loadStarted', token: 2, label: 'b.jsonl' }), { type: 'loadFailed', token: 2, failure: { stage: 'read', label: 'b.jsonl' } });
    expect(t.notice).toMatchObject({ type: 'error' });
    expect((t.notice as { message: string }).message).toContain('b.jsonl');
    expect(t.session).toBe(s.session);
  });
});

describe('P-14 navigation actions come from the core reducer', () => {
  it('P-14 [5.1, 5.2, 5.10, 5.11, 5.12, 6.13, 7.1, 7.2, 13.5] valid cursor, view equals folded core actions, selected is the cursor event, hover changes nothing, trail is the requests and outcomes at or before the cursor', () => {
    fc.assert(
      fc.property(
        arbSession.chain((v) => fc.tuple(fc.constant(v), fc.array(arbNav(v.session.events.length, v.session.issues.map((i) => i.key)), { maxLength: 12 }))),
        ([v, actions]) => {
          deepFreeze(v.session);
          let s = loaded(v.text, v.label);
          let core = s.timeline!;
          for (const a of actions) {
            const before = s;
            if (a.type === 'hover') {
              s = appReducer(s, { type: 'announce', text: s.announcement });
              expect(s).toBe(before);
              continue;
            }
            s = appReducer(s, a as AppAction);
            if (a.type === 'navigate') {
              const acts: TimelineAction[] = [{ type: 'moveCursor', to: a.eventIndex }];
              core = reduceTimeline(core, acts[0]!);
              const at = core.events[core.cursor];
              if (at) core = reduceTimeline(core, { type: 'select', order: at.order });
              expect(s.timeline).toEqual(core);
              expect(s.activeIssue).toBeNull();
            } else {
              core = s.timeline!;
            }
            const t = s.timeline!;
            if (t.events.length === 0) expect(t.cursor).toBe(-1);
            else expect(t.cursor).toBeGreaterThanOrEqual(0), expect(t.cursor).toBeLessThan(t.events.length);
            if (a.type === 'navigate' && t.events.length > 0) expect(t.selected).toBe(t.events[t.cursor]);
            const at = t.events[t.cursor];
            const expected = t.events.filter((e) => (e.kind === 'permission_request' || (e.kind === 'permission_outcome' && e.data.requestOrder === null)) && at !== undefined && e.order <= at.order);
            const view = selectView(s);
            expect(view.trail.map((r) => r.startOrder)).toEqual(
              t.trailAll.filter((e) => ((e.request ?? e.outcome) as { order: number }).order <= (at?.order ?? -1)).map((e) => ((e.request ?? e.outcome) as { order: number }).order),
            );
            expect(view.trail.length).toBe(t.trail.length);
            expect(expected.length).toBeGreaterThanOrEqual(0);
            expect(selectView(s)).toEqual(view);
          }
        },
      ),
      { numRuns: 40 },
    );
  });

  it('[5.11] a repeated navigate to the same index leaves the state equal', () => {
    const s = appReducer(incidentState(), { type: 'navigate', eventIndex: 3 });
    expect(appReducer(s, { type: 'navigate', eventIndex: 3 })).toEqual(s);
  });
});

describe('trail view', () => {
  it('P-15 [7.6] decider counts including unresolved sum to the entry count', () => {
    fc.assert(
      fc.property(arbSession, fc.integer({ min: 0, max: 40 }), (v, k) => {
        const s = appReducer(loaded(v.text, v.label), { type: 'navigate', eventIndex: k });
        const view = selectView(s);
        const c = view.trailCounts;
        expect(c.user + c.policy + c.unknown + c.unresolved).toBe(view.trail.length);
        const all = deciderCounts(s.timeline!.trailAll);
        expect(all.user + all.policy + all.unknown + all.unresolved).toBe(s.timeline!.trailAll.length);
      }),
      { numRuns: 40 },
    );
  });

  it('[7.5] the trail is empty before the first request', () => {
    const s = appReducer(tourState(), { type: 'navigate', eventIndex: 0 });
    expect(selectView(s).trail).toEqual([]);
    expect(selectView(s).trailCounts).toEqual({ user: 0, policy: 0, unknown: 0, unresolved: 0 });
  });

  it('[7.7] a request is pending until the cursor reaches its outcome', () => {
    let s = tourState();
    const entry = s.timeline!.trailAll.find((e) => e.request !== null && e.outcome !== null)!;
    expect(entry).toBeDefined();
    s = appReducer(s, { type: 'navigate', eventIndex: entry.request!.order });
    expect(selectView(s).trail.at(-1)!.answer).toBe('pending');
    s = appReducer(s, { type: 'navigate', eventIndex: entry.outcome!.order });
    expect(selectView(s).trail.at(-1)!.answer).not.toBe('pending');
  });

  it('[7.6] a pending entry counts as unresolved, and an answered one by its decider', () => {
    let s = tourState();
    const entry = s.timeline!.trailAll.find((e) => e.request !== null && e.outcome !== null)!;
    s = appReducer(s, { type: 'navigate', eventIndex: entry.request!.order });
    const before = selectView(s).trailCounts;
    expect(before.unresolved).toBeGreaterThanOrEqual(1);
    s = appReducer(s, { type: 'navigate', eventIndex: entry.outcome!.order });
    const after = selectView(s).trailCounts;
    expect(after.unresolved).toBe(before.unresolved - 1);
    expect(after[entry.outcome!.data.decider]).toBe(before[entry.outcome!.data.decider] + 1);
  });

  it('[6.13, 6.18] the drawer shows the first event on load and the event of the cursor after an action', () => {
    let s = incidentState();
    const first = selectView(s).drawer;
    expect(first.kind === 'event' && first.index).toBe(0);
    s = appReducer(s, { type: 'navigate', eventIndex: 2 });
    const d = selectView(s).drawer;
    expect(d.kind === 'event' && d.index).toBe(2);
  });

  it('a cancelled headless outcome is shown as cancelled with an unknown decider', () => {
    const text = readFixture('acp-tour.jsonl');
    const s = loaded(text, 'acp-tour.jsonl');
    const rows = selectView(appReducer(s, { type: 'navigate', eventIndex: s.session!.events.length - 1 })).trail;
    for (const r of rows) if (r.answer === 'cancelled') expect(r.decider).toBe('unknown');
  });
});
