import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { createTimeline, parseAcpStream, validateEvents } from '../src/index.js';
import type { Event } from '../src/index.js';
import { arbAcpText } from './support/arbitraries-text.js';
import { RECORDED_PROFILE } from '../src/permissions/recorded.js';
import { citationProblems } from './support/replay.js';
import { cite, loadTable } from './support/conformance.js';
import type { EffectRow } from './support/conformance.js';

// The cancelled request of a headless run, and the explicit deny (P6, task 39).
const table = loadTable();
const wrap = (kiro: unknown): string => JSON.stringify({ type: 'sessionUpdate', data: { update: { sessionUpdate: 'session_info_update', _meta: { kiro } } } });
const META = { kiro: { askId: 'ask-1', askKind: 'tool_call_approval', requester: { sessionId: 's' } } };
// The shape of the recorded records (CT-HEADLESS-001), with synthetic ids.
const stream = (outcome: object): string =>
  [
    JSON.stringify({ type: 'sessionUpdate', data: { update: { sessionUpdate: 'tool_call', toolCallId: 't1', title: 'Replace in File', status: 'pending', rawInput: { path: 'README.md' } } } }),
    wrap({ kind: 'pending_interaction', toolCallId: 't1', interactionType: 'tool_approval', consentRound: 1, options: [{ optionId: 'accept', name: 'Accept', kind: 'allow_once' }], _meta: META }),
    wrap({ kind: 'interaction_resolved', toolCallId: 't1', consentRound: 1, _meta: META, ...outcome }),
  ].join('\n') + '\n';
const outcomeOf = (events: readonly Event[]) => events.find((e): e is Event & { kind: 'permission_outcome' } => e.kind === 'permission_outcome');

describe('a cancelled request in an ACP stream', () => {
  const r = parseAcpStream(stream({ outcome: 'cancelled' }), 's');
  const o = outcomeOf(r.events);

  it(`${cite('CT-HEADLESS-001', 'CT-HEADLESS-007')} [3.16] the decision is cancelled, the decider unknown and the basis says that nobody could answer`, () => {
    expect(o?.data).toMatchObject({ decision: 'cancelled', decider: 'unknown', deciderBasis: 'acp-cancelled-no-responder', selectedOption: null, optionKind: null, requestOrder: 1, gatesOrder: 0 });
    expect(validateEvents(r.events)).toEqual([]);
  });

  it(`${cite('CT-NOMATCH-002', 'CT-NOMATCH-006')} [3.16] the same for the requests that no rule decided: the rows say cancelled`, () => {
    for (const id of ['CT-NOMATCH-002', 'CT-NOMATCH-003', 'CT-NOMATCH-004', 'CT-NOMATCH-006']) {
      expect((table.rows.find((x) => x.id === id) as EffectRow).observed.resolution, id).toBe('cancelled');
    }
  });

  it('[3.16] the trail shows the decision cancelled with the decider unknown, never policy or user', () => {
    const entry = createTimeline(r.events).trailAll[0];
    expect(entry).toMatchObject({ decision: 'cancelled', decider: 'unknown' });
  });

  it('[3.16] a selected option is not a cancellation, and the validator accepts only the codes of the union', () => {
    const sel = outcomeOf(parseAcpStream(stream({ outcome: 'selected', selectedOption: 'accept' }), 's').events);
    expect(sel?.data).toMatchObject({ decision: 'accept', deciderBasis: 'acp-no-decider-field' });
    const bad = structuredClone(r.events) as unknown as { data: Record<string, unknown> }[];
    (bad[2] as { data: Record<string, unknown> }).data['deciderBasis'] = 'acp-cancelled';
    expect(validateEvents(bad as unknown as Event[]).map((v) => v.field)).toEqual(['data.deciderBasis']);
  });
});

describe('the explicit deny', () => {
  it('[3.11] the profile cites the rows of the cancelled request and the explicit deny', () => {
    expect(citationProblems(RECORDED_PROFILE, table)).toEqual([]);
    expect(RECORDED_PROFILE.headlessDeny).toMatchObject({ rows: expect.arrayContaining(['CT-PRECEDENCE-003', 'CT-HEADLESS-001']) });
  });

  it(`${cite('CT-PRECEDENCE-003', 'CT-SCOPE-002')} [3.11] has no permission events in the record, so no outcome has the decider policy`, () => {
    for (const id of ['CT-PRECEDENCE-003', 'CT-SCOPE-002']) {
      const row = table.rows.find((x) => x.id === id) as EffectRow;
      expect(row.observed, id).toMatchObject({ effect: 'deny', permissionRequest: null, resolution: 'none', callOutcome: 'did-not-run-denied' });
    }
  });

  it('[3.11] for any text, no outcome an adapter produces has the decider policy, and the cancelled basis goes only with the decision cancelled', () => {
    fc.assert(
      fc.property(arbAcpText, (text) => {
        for (const e of parseAcpStream(text, 's').events) {
          if (e.kind !== 'permission_outcome') continue;
          expect(e.data.decider).not.toBe('policy');
          expect(e.data.deciderBasis === 'acp-cancelled-no-responder').toBe(e.data.decision === 'cancelled');
        }
      }),
    );
  });
});
