import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { appReducer, initialState } from '../../src/app/state';
import type { Action, AppState } from '../../src/app/state';
import type { LoadedSession } from '../../src/load/session';
import { deepFreeze } from '../support/guards';

const session = (label: string, sampleId: string | null = null): LoadedSession => ({
  label,
  format: 'acp-stream',
  fellBack: false,
  events: [],
  decisions: [],
  counts: { rejected: 0, unrecognized: 0, warnings: 0, recordsRead: 0 },
  runStatus: null,
  unsupportedSchema: null,
  sampleId,
});

const fold = (actions: readonly Action[], from: AppState = initialState): AppState => actions.reduce(appReducer, from);
const loaded = (token = 1): AppState => fold([{ type: 'loadRequested', token }, { type: 'sessionLoaded', token, session: session('first.jsonl') }, { type: 'setText', name: 'A', text: 'a text' }, { type: 'setText', name: 'B', text: 'b text' }, { type: 'setWorkspaceRoot', text: '/workspace/typed' }]);

describe('app state', () => {
  it('[1.6] a reload replaces the session only; texts, root and sample stay; a stale token is ignored', () => {
    const before = fold([{ type: 'loadRequested', token: 2 }, { type: 'chooseSample', token: 2, session: session('s', 'incident'), workspaceRoot: '/r', rules: { a: 'x', b: 'y' } }]);
    const next = fold([{ type: 'loadRequested', token: 3 }, { type: 'sessionReloaded', token: 3, session: session('s2', 'incident') }], before);
    expect(next.session?.label).toBe('s2');
    expect([next.textA, next.textB, next.workspaceRoot, next.sampleId]).toEqual(['x', 'y', '/r', 'incident']);
    expect(appReducer(next, { type: 'sessionReloaded', token: 2, session: session('late') })).toBe(next);
  });

  it('[1.9, 1.10, 1.11] a failure, an oversize file and a stale token leave session, texts and root unchanged', () => {
    const before = loaded();
    const requested = appReducer(before, { type: 'loadRequested', token: 2 });
    for (const action of [
      { type: 'loadFailed', token: 2, file: 'x.jsonl', message: 'unreadable' },
      { type: 'oversize', token: 2, file: 'big.jsonl', size: 30_000_000, limit: 25_000_000 },
    ] as const) {
      const after = appReducer(requested, action);
      expect(after.session).toBe(before.session);
      expect(after.textA).toBe('a text');
      expect(after.textB).toBe('b text');
      expect(after.workspaceRoot).toBe('/workspace/typed');
      expect(after.notice).not.toBeNull();
      expect(after.busy).toBe(false);
    }
    // a stale token: the same state object comes back
    for (const action of [
      { type: 'sessionLoaded', token: 1, session: session('late.jsonl') },
      { type: 'loadFailed', token: 1, file: 'late', message: 'm' },
      { type: 'oversize', token: 1, file: 'late', size: 1, limit: 0 },
      { type: 'chooseSample', token: 1, session: session('s', 'incident'), workspaceRoot: '/r', rules: { a: 'x', b: 'y' } },
    ] as const) {
      expect(appReducer(requested, action)).toBe(requested);
    }
  });

  it('[1.8] a new session leaves both texts', () => {
    const before = loaded();
    const after = fold([{ type: 'loadRequested', token: 2 }, { type: 'sessionLoaded', token: 2, session: session('second.jsonl') }], before);
    expect(after.session?.label).toBe('second.jsonl');
    expect(after.textA).toBe('a text');
    expect(after.textB).toBe('b text');
  });

  it('[1.14] a picked file empties the root field; a sample fills it from its manifest value', () => {
    const before = loaded();
    expect(before.workspaceRoot).toBe('/workspace/typed');
    const picked = fold([{ type: 'loadRequested', token: 2 }, { type: 'sessionLoaded', token: 2, session: session('p.jsonl') }], before);
    expect(picked.workspaceRoot).toBe('');
    const sample = fold([{ type: 'loadRequested', token: 3 }, { type: 'chooseSample', token: 3, session: session('s.jsonl', 'some-sample'), workspaceRoot: '/workspace/project', rules: null }], picked);
    expect(sample.workspaceRoot).toBe('/workspace/project');
    expect(sample.sampleId).toBe('some-sample');
    expect(sample.textA).toBe('a text');
    expect(fold([{ type: 'loadRequested', token: 4 }, { type: 'sessionLoaded', token: 4, session: session('again.jsonl') }], sample).sampleId).toBeNull();
  });

  it('[3.11] only chooseSample with rules and resetIncidentRules replace text; setText never touches the session', () => {
    const before = loaded();
    const incident = fold([{ type: 'loadRequested', token: 2 }, { type: 'chooseSample', token: 2, session: session('i.jsonl', 'incident-gitignore'), workspaceRoot: '/workspace/project', rules: { a: 'A rules', b: 'B rules' } }], before);
    expect([incident.textA, incident.textB]).toEqual(['A rules', 'B rules']);
    const edited = fold([{ type: 'setText', name: 'A', text: 'edited' }], incident);
    expect(edited.session).toBe(incident.session);
    expect(edited.textA).toBe('edited');
    expect(fold([{ type: 'resetIncidentRules', rules: { a: 'A rules', b: 'B rules' } }], edited).textA).toBe('A rules');
    for (const action of [{ type: 'setHeadless', value: true }, { type: 'setWorkspaceRoot', text: 'x' }, { type: 'dismissNotice' }, { type: 'setFormat', format: 'acp-stream' }, { type: 'ignoredFiles', names: ['a'] }] as const) {
      const after = appReducer(edited, action);
      expect([after.textA, after.textB]).toEqual([edited.textA, edited.textB]);
    }
  });

  it('[1.11] cancelling the size prompt keeps the session and removes only that notice', () => {
    const before = loaded();
    const asked = fold([{ type: 'loadRequested', token: 2 }, { type: 'oversize', token: 2, file: 'big', size: 3, limit: 2 }], before);
    expect(asked.notice).toEqual({ kind: 'oversize', file: 'big', size: 3, limit: 2 });
    const cancelled = appReducer(asked, { type: 'cancelOversize' });
    expect(cancelled.notice).toBeNull();
    expect(cancelled.session).toBe(before.session);
    expect(appReducer(fold([{ type: 'ignoredFiles', names: ['x'] }], before), { type: 'cancelOversize' }).notice).toEqual({ kind: 'ignored', names: ['x'] });
  });

  it('[1.13] closing the session returns to the empty state and keeps both rule texts', () => {
    const before = fold([{ type: 'setFormat', format: 'acp-stream' }], loaded());
    const after = appReducer(before, { type: 'closeSession' });
    expect([after.session, after.sampleId, after.workspaceRoot, after.formatOverride, after.notice, after.busy]).toEqual([null, null, '', null, null, false]);
    expect([after.textA, after.textB, after.headless]).toEqual(['a text', 'b text', false]);
    // a load that was still running is stale afterwards only because the app bumps its token; the reducer keeps the token
    expect(after.loadToken).toBe(before.loadToken);
  });

  it('[1.9] the ignored files are named', () => {
    expect(fold([{ type: 'ignoredFiles', names: ['b.jsonl', 'c.jsonl'] }]).notice).toEqual({ kind: 'ignored', names: ['b.jsonl', 'c.jsonl'] });
  });

  const arbAction: fc.Arbitrary<Action> = fc.oneof(
    fc.record({ type: fc.constant('setText' as const), name: fc.constantFrom('A' as const, 'B' as const), text: fc.string({ maxLength: 8 }) }),
    fc.record({ type: fc.constant('setHeadless' as const), value: fc.boolean() }),
    fc.record({ type: fc.constant('setWorkspaceRoot' as const), text: fc.string({ maxLength: 8 }) }),
    fc.record({ type: fc.constant('loadRequested' as const), token: fc.integer({ min: 1, max: 4 }) }),
    fc.record({ type: fc.constant('loadFailed' as const), token: fc.integer({ min: 1, max: 4 }), file: fc.string({ maxLength: 5 }), message: fc.string({ maxLength: 5 }) }),
    fc.record({ type: fc.constant('sessionLoaded' as const), token: fc.integer({ min: 1, max: 4 }), session: fc.string({ maxLength: 5 }).map((l) => session(l)) }),
    fc.constant({ type: 'dismissNotice' as const }),
  );

  it('P-W5 [3.2] folding the same actions twice gives equal states, on frozen inputs; setHeadless twice returns the first state', () => {
    fc.assert(
      fc.property(fc.array(arbAction, { maxLength: 12 }), (actions) => {
        deepFreeze(actions);
        expect(fold(actions)).toEqual(fold(actions));
      }),
    );
    const on = appReducer(initialState, { type: 'setHeadless', value: true });
    expect(appReducer(on, { type: 'setHeadless', value: true })).toBe(on);
    expect(appReducer(on, { type: 'setHeadless', value: false })).toEqual(initialState);
  });
});

describe('[14.9] Golf state', () => {
  const attempt = { text: 'x', strokes: 1, solution: true, interrupted: 0, stopped: 2 };

  it('texts, kept attempts and best belong to one run, and the comparison is untouched', () => {
    let s = appReducer(initialState, { type: 'golfText', hole: 'h1', text: 'one' });
    s = appReducer(s, { type: 'golfText', hole: 'h2', text: 'two' });
    s = appReducer(s, { type: 'golfKeep', hole: 'h1', attempt });
    s = appReducer(s, { type: 'golfKeep', hole: 'h1', attempt });
    s = appReducer(s, { type: 'golfSolved', hole: 'h1', strokes: 3 });
    s = appReducer(s, { type: 'golfSolved', hole: 'h1', strokes: 5 });
    s = appReducer(s, { type: 'golfSolved', hole: 'h1', strokes: 2 });
    expect(s.golf.holes['h1']?.text).toBe('one');
    expect(s.golf.holes['h2']?.text).toBe('two');
    expect(s.golf.holes['h1']?.kept.map((a) => a.kept)).toEqual([0, 1]);
    expect(s.golf.holes['h2']?.kept).toEqual([]);
    expect(s.golf.holes['h1']?.best).toBe(2);
    expect(s.golf.holes['h2']?.best).toBeNull();
    expect({ ...s, golf: initialState.golf }).toEqual(initialState);
  });

  it('an action that changes nothing returns the same state', () => {
    const s = appReducer(initialState, { type: 'golfText', hole: 'h1', text: 'one' });
    expect(appReducer(s, { type: 'golfText', hole: 'h1', text: 'one' })).toBe(s);
    expect(appReducer(s, { type: 'golfChoose', hole: '' })).toBe(s);
    expect(appReducer(s, { type: 'golfMode', headless: false })).toBe(s);
  });
});
