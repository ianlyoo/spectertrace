// Tests for navigation functions (task 11.2): P-10, P-11, P-12 (traversal half) and unit tests.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { lineAt } from '../src/core';
import type { LoadFormat } from '../src/core';
import { appReducer, initialState } from '../src/app/state';
import type { AppState } from '../src/app/state';
import { selectView } from '../src/app/view';
import { hitTest, moveByMarker, moveToEdge, slotTarget } from '../src/nav/moves';
import { NO_TARGET, jumpStates, nextIssue, nextPermission } from '../src/nav/jumps';
import { arbSession, buildOk } from './support/generators';
import { readFixture } from './support/fixture';

const ONE = readFixture('session-tour.jsonl').split('\n')[0]! + '\n';

function load(text: string, label: string, choice: 'auto' | LoadFormat = 'auto'): AppState {
  const { session, timeline } = buildOk(text, label, choice);
  const s = appReducer(initialState, { type: 'loadStarted', token: 1, label });
  return appReducer(s, { type: 'sessionLoaded', token: 1, session, timeline, choice });
}

describe('marker moves', () => {
  it('P-10 [5.3, 5.4, 6.13] right and left round-trip, repeated right visits every marker once, Home and End', () => {
    fc.assert(
      fc.property(arbSession, ({ session }) => {
        const first = session.firstEventOfItem;
        if (first.length === 0) {
          expect(moveByMarker(session, -1, 1)).toBeNull();
          expect(moveToEdge(session, 'first', -1)).toBeNull();
          return;
        }
        const visited = [first[0]!];
        for (let c = first[0]!, n = moveByMarker(session, c, 1); n !== null; c = n, n = moveByMarker(session, c, 1)) visited.push(n);
        expect(visited).toEqual([...first]);
        for (let i = 0; i < first.length; i++) {
          const right = moveByMarker(session, first[i]!, 1);
          if (right !== null) expect(moveByMarker(session, right, -1)).toBe(first[i]);
        }
        expect(moveByMarker(session, first[0]!, -1)).toBeNull();
        expect(moveByMarker(session, first[first.length - 1]!, 1)).toBeNull();
        expect(moveToEdge(session, 'first', first[first.length - 1]!)).toBe(first.length > 1 ? first[0] : null);
        expect(moveToEdge(session, 'last', first[0]!)).toBe(first.length > 1 ? first[first.length - 1] : null);
      }),
      { numRuns: 60 },
    );
  });

  it('[5.1] a marker slot targets its first event and a gap slot targets nothing', () => {
    const { session } = buildOk(ONE + 'not json\n' + ONE, 'a.jsonl');
    const targets = session.slots.map((_, i) => slotTarget(session, i));
    expect(targets.filter((t) => t === null).length).toBe(session.slots.filter((s) => s.type === 'gap').length);
    expect(slotTarget(session, 99)).toBeNull();
  });

  it('hitTest maps x to a slot and rejects points outside', () => {
    expect(hitTest(100, 0, 100, 44, 5)).toBe(0);
    expect(hitTest(143, 0, 100, 44, 5)).toBe(0);
    expect(hitTest(144, 0, 100, 44, 5)).toBe(1);
    expect(hitTest(100, 88, 100, 44, 5)).toBe(2);
    expect(hitTest(99, 0, 100, 44, 5)).toBeNull();
    expect(hitTest(100 + 44 * 5, 0, 100, 44, 5)).toBeNull();
    expect(hitTest(100, 0, 100, 0, 5)).toBeNull();
    expect(hitTest(Number.NaN, 0, 100, 44, 5)).toBeNull();
  });
});

describe('permission jumps', () => {
  it('P-11 [5.5, 5.7, 6.13] the nearest permission_request in each direction, null when none', () => {
    fc.assert(
      fc.property(arbSession, fc.integer({ min: -1, max: 60 }), ({ session }, c) => {
        const cursor = Math.min(c, session.events.length - 1);
        for (const dir of [1, -1] as const) {
          const t = nextPermission(session, cursor, dir);
          const requests = session.events.filter((e) => e.kind === 'permission_request').map((e) => e.order);
          const expected = dir === 1 ? requests.find((o) => o > cursor) : [...requests].reverse().find((o) => o < cursor);
          expect(t).toBe(expected ?? null);
        }
      }),
      { numRuns: 60 },
    );
  });

  it('[5.7] the jump with no target is disabled with its message, and the others are enabled', () => {
    const s = load(ONE, 'a.jsonl');
    const c = selectView(s).controls;
    expect(c.nextPermission).toEqual({ enabled: false, reason: 'No later permission request' });
    expect(c.previousPermission.reason).toBe(NO_TARGET.previousPermission);
    expect(c.nextIssue.reason).toBe('No later issue');
    expect(c.previousIssue.reason).toBe('No earlier issue');
    const t = load(ONE + 'broken\n', 'a.jsonl');
    expect(selectView(t).controls.nextIssue).toEqual({ enabled: true, reason: null });
    expect(jumpStates({ events: [], issues: [] }, -1, null).nextIssue.enabled).toBe(false);
  });
});

describe('issue lookup from an event', () => {
  it('[5.6] an issue on the next line is after event 0 and before event 1', () => {
    const { session } = buildOk(ONE + 'broken\n' + ONE, 'a.jsonl');
    expect(nextIssue(session, 0, null, 1)?.type).toBe('rejected');
    expect(nextIssue(session, 0, null, -1)).toBeNull();
    expect(nextIssue(session, 1, null, -1)?.type).toBe('rejected');
    expect(nextIssue(session, 1, null, 1)).toBeNull();
  });
});

describe('issue traversal', () => {
  it('P-12 [5.6, 5.7, 8.5, 8.14] next issue from before the first visits each issue once in order, previous in reverse, with the right view', () => {
    fc.assert(
      fc.property(arbSession, ({ session, timeline, text, label, choice }) => {
        const base = load(text, label, choice);
        const keys = session.issues.map((i) => i.key);
        // forward
        const seen: string[] = [];
        let s = base;
        let issue = nextIssue(session, -1, null, 1);
        while (issue !== null && seen.length <= keys.length) {
          seen.push(issue.key);
          s = appReducer(s, { type: 'activateIssue', key: issue.key });
          const t = s.timeline!;
          if (issue.anchorEvent !== null) {
            expect(t.cursor).toBe(issue.anchorEvent);
            expect(t.selected).toBe(t.events[t.cursor]);
          }
          const drawer = selectView(s).drawer;
          if (issue.type === 'unrecognized') {
            expect(s.activeIssue).toBeNull();
            expect(drawer.kind).toBe('event');
          } else {
            expect(s.activeIssue).toBe(issue.key);
            expect(drawer.kind).toBe('issue');
            const found = issue;
            if (found.type === 'rejected') expect(lineAt(text, found.source)?.startsWith(session.rejected.find((r) => r.position === found.position)!.excerpt)).toBe(true);
            if (found.type === 'blank-lines') {
              for (let k = 0; k < found.lineCount; k++) {
                const p = found.source.position + k;
                expect(lineAt(text, { ...found.source, position: p })?.trim()).toBe('');
              }
            }
          }
          issue = nextIssue(session, t.cursor, s.activeIssue, 1);
        }
        expect(seen).toEqual(keys);
        // backward from the last
        const back: string[] = [];
        let prev = nextIssue(session, s.timeline!.cursor, s.activeIssue, -1);
        while (prev !== null && back.length <= keys.length) {
          back.push(prev.key);
          s = appReducer(s, { type: 'activateIssue', key: prev.key });
          prev = nextIssue(session, s.timeline!.cursor, s.activeIssue, -1);
        }
        expect(back).toEqual(keys.slice(0, -1).reverse().slice(0, back.length));
        expect(back.length).toBe(Math.max(0, keys.length - 1));
        expect(timeline.events).toBe(session.events);
      }),
      { numRuns: 60 },
    );
  });
});
