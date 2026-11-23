import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { link } from '../src/adapters/link.js';
import { validateEvents } from '../src/index.js';
import type { Event, PermissionOutcomeEvent, PermissionRequestEvent } from '../src/index.js';
import { arbEventLog } from './support/arbitraries.js';
import { buildLog, everyKindItems, outcomeEv, promptEv, requestEv, toolCallEv } from './support/builders.js';
import { deepFreeze } from './support/deepFreeze.js';
import { jsonEqual } from './support/jsonEqual.js';

type Request = PermissionRequestEvent;
type Outcome = PermissionOutcomeEvent;

const call = (order: number, id: string | null, phase: 'start' | 'progress' = 'start'): Event => toolCallEv(order, { toolCallId: id, phase });
const req = (order: number, data: Partial<Request['data']> = {}): Request => requestEv(order, { askId: null, toolCallId: null, consentRound: null, ...data });
// A request that gates no tool call (a question), for tests that are only about pairing outcomes with requests.
const ask = (order: number, data: Partial<Request['data']> = {}): Request => req(order, { interaction: 'user_input', ...data });
const out = (order: number, data: Partial<Outcome['data']> = {}): Outcome => outcomeEv(order, { askId: null, toolCallId: null, modelToolUseId: null, consentRound: null, ...data });

const requestAt = (events: Event[], order: number): Request => {
  const e = events.find((x) => x.order === order);
  if (e?.kind !== 'permission_request') throw new Error(`no request at ${order}`);
  return e;
};
const outcomeAt = (events: Event[], order: number): Outcome => {
  const e = events.find((x) => x.order === order);
  if (e?.kind !== 'permission_outcome') throw new Error(`no outcome at ${order}`);
  return e;
};
const summary = (r: { warnings: { code: string; source: { position: number } }[] }): string[] => r.warnings.map((w) => `${w.code}@${w.source.position}`);

describe('link: request to tool call', () => {
  it('[1.8, 2.3] a request gates the tool call with its id, whether the call comes before or after it', () => {
    const before = link([call(0, 't'), req(1, { toolCallId: 't' })]);
    expect(requestAt(before.events, 1).data.gatesOrder).toBe(0);
    const after = link([req(0, { toolCallId: 't' }), call(1, 't')]);
    expect(requestAt(after.events, 0).data.gatesOrder).toBe(1);
    expect(before.warnings).toEqual([]);
    expect(after.warnings).toEqual([]);
  });

  it('[2.3] when the request id has no match, modelToolUseId is tried (a shell approval id has a prefix)', () => {
    const r = link([call(0, 'tool-1'), req(1, { toolCallId: 'run_command_tool-1', modelToolUseId: 'tool-1' })]);
    expect(requestAt(r.events, 1).data.gatesOrder).toBe(0);
    expect(r.warnings).toEqual([]);
  });

  it('[2.3] an exact toolCallId match wins over a modelToolUseId match', () => {
    const r = link([call(0, 'a'), call(1, 'b'), req(2, { toolCallId: 'b', modelToolUseId: 'a' })]);
    expect(requestAt(r.events, 2).data.gatesOrder).toBe(1);
  });

  it('[2.3] among records with one id the first start record wins, and a progress record is used when it is all there is', () => {
    const r = link([call(0, 't', 'progress'), call(1, 't', 'start'), call(2, 't', 'start'), req(3, { toolCallId: 't' })]);
    expect(requestAt(r.events, 3).data.gatesOrder).toBe(1);
    const onlyProgress = link([call(0, 't', 'progress'), req(1, { toolCallId: 't' })]);
    expect(requestAt(onlyProgress.events, 1).data.gatesOrder).toBe(0);
  });

  it('[2.6] a tool approval with no matching tool call gates nothing and gets a warning that names its source', () => {
    for (const keys of [{ toolCallId: 'missing' }, { toolCallId: null, modelToolUseId: null }, { toolCallId: 'x', modelToolUseId: 'y' }]) {
      const r = link([call(0, 't'), req(1, keys)]);
      expect(requestAt(r.events, 1).data.gatesOrder, JSON.stringify(keys)).toBeNull();
      expect(r.warnings).toEqual([{ source: r.events[1]?.source, code: 'request-without-tool-call', message: expect.any(String) }]);
    }
  });

  it('[2.13] questions, turn approvals and other interactions are never linked to a tool call, and give no warning', () => {
    for (const interaction of ['user_input', 'turn_approval', 'other'] as const) {
      const r = link([call(0, 't'), req(1, { interaction, toolCallId: 't' }), req(2, { interaction, toolCallId: 'nothing' })]);
      expect(requestAt(r.events, 1).data.gatesOrder, interaction).toBeNull();
      expect(requestAt(r.events, 2).data.gatesOrder, interaction).toBeNull();
      expect(r.warnings, interaction).toEqual([]);
    }
  });

  it('[2.3] ids named like Object.prototype members are ordinary ids', () => {
    for (const id of ['constructor', '__proto__', 'toString']) {
      const r = link([req(0, { toolCallId: id }), call(1, id)]);
      expect(requestAt(r.events, 0).data.gatesOrder, id).toBe(1);
    }
    const none = link([req(0, { toolCallId: 'constructor' })]);
    expect(requestAt(none.events, 0).data.gatesOrder).toBeNull();
  });
});

describe('link: outcome to request', () => {
  it('[2.4] an outcome answers the request with the same askId, and both are marked', () => {
    const r = link([ask(0, { askId: 'a' }), out(1, { askId: 'a' })]);
    expect(requestAt(r.events, 0).data.resolved).toBe(true);
    expect(outcomeAt(r.events, 1).data.requestOrder).toBe(0);
    expect(r.warnings).toEqual([]);
  });

  it('[2.4] the askId wins even when toolCallIds differ', () => {
    const r = link([req(0, { askId: 'a', toolCallId: 'x' }), out(1, { askId: 'a', toolCallId: 'y' })]);
    expect(outcomeAt(r.events, 1).data.requestOrder).toBe(0);
  });

  it('[2.6] a request with a different askId is not a candidate, even with the same toolCallId and round', () => {
    const r = link([req(0, { askId: 'a', toolCallId: 't', consentRound: 1 }), out(1, { askId: 'b', toolCallId: 't', consentRound: 1 })]);
    expect(outcomeAt(r.events, 1).data.requestOrder).toBeNull();
    expect(requestAt(r.events, 0).data.resolved).toBe(false);
    expect(summary(r)).toContain('outcome-without-request@2');
  });

  it('[2.4] without an askId on the request, toolCallId and round pair them', () => {
    const r = link([req(0, { toolCallId: 't', consentRound: 1 }), out(1, { askId: 'a', toolCallId: 't', consentRound: 1 })]);
    expect(outcomeAt(r.events, 1).data.requestOrder).toBe(0);
  });

  it('[2.4] two rounds of approval for one tool call pair round with round', () => {
    const events = [
      ask(0, { toolCallId: 't', consentRound: 1 }),
      ask(1, { toolCallId: 't', consentRound: 2 }),
      out(2, { toolCallId: 't', consentRound: 2 }),
      out(3, { toolCallId: 't', consentRound: 1 }),
    ];
    const r = link(events);
    expect(outcomeAt(r.events, 2).data.requestOrder).toBe(1);
    expect(outcomeAt(r.events, 3).data.requestOrder).toBe(0);
    expect(r.warnings).toEqual([]);
  });

  it('[2.6] an outcome for round 2 does not pair with the only request, which is round 1', () => {
    const r = link([req(0, { toolCallId: 't', consentRound: 1 }), out(1, { toolCallId: 't', consentRound: 2 })]);
    expect(outcomeAt(r.events, 1).data.requestOrder).toBeNull();
    expect(requestAt(r.events, 0).data.resolved).toBe(false);
  });

  it('[2.4] with no round on one side, toolCallId alone pairs them', () => {
    expect(outcomeAt(link([req(0, { toolCallId: 't', consentRound: 1 }), out(1, { toolCallId: 't' })]).events, 1).data.requestOrder).toBe(0);
    expect(outcomeAt(link([req(0, { toolCallId: 't' }), out(1, { toolCallId: 't', consentRound: 2 })]).events, 1).data.requestOrder).toBe(0);
  });

  it('[2.4] each request pairs with at most one outcome, and the earliest unpaired request is taken', () => {
    const one = link([ask(0, { askId: 'a' }), out(1, { askId: 'a' }), out(2, { askId: 'a' })]);
    expect(outcomeAt(one.events, 1).data.requestOrder).toBe(0);
    expect(outcomeAt(one.events, 2).data.requestOrder).toBeNull();
    expect(summary(one)).toEqual(['outcome-without-request@3']);
    const two = link([ask(0, { askId: 'a' }), ask(1, { askId: 'a' }), out(2, { askId: 'a' }), out(3, { askId: 'a' })]);
    expect(outcomeAt(two.events, 2).data.requestOrder).toBe(0);
    expect(outcomeAt(two.events, 3).data.requestOrder).toBe(1);
  });

  it('[2.6] an outcome that comes before its request, or has no keys, answers nothing', () => {
    const early = link([out(0, { askId: 'a' }), ask(1, { askId: 'a' })]);
    expect(outcomeAt(early.events, 0).data.requestOrder).toBeNull();
    expect(requestAt(early.events, 1).data.resolved).toBe(false);
    const keyless = link([ask(0, { askId: 'a', toolCallId: 't' }), out(1, {})]);
    expect(outcomeAt(keyless.events, 1).data.requestOrder).toBeNull();
    expect(summary(keyless)).toEqual(['outcome-without-request@2']);
  });

  it('[2.5] a request with no outcome stays unresolved, with no warning', () => {
    const r = link([call(0, 't'), req(1, { toolCallId: 't' })]);
    expect(requestAt(r.events, 1).data.resolved).toBe(false);
    expect(r.warnings).toEqual([]);
  });

  it('[2.13] an outcome for a question or a turn approval pairs with its request and gates nothing, without a warning', () => {
    for (const interaction of ['user_input', 'turn_approval'] as const) {
      const r = link([req(0, { interaction, askId: 'a' }), out(1, { askId: 'a' })]);
      expect(outcomeAt(r.events, 1).data).toMatchObject({ requestOrder: 0, gatesOrder: null });
      expect(r.warnings, interaction).toEqual([]);
    }
  });

  it('[1.8] an outcome gates the same tool call as its request', () => {
    const r = link([req(0, { askId: 'a', toolCallId: 't' }), call(1, 't'), out(2, { askId: 'a' })]);
    expect(requestAt(r.events, 0).data.gatesOrder).toBe(1);
    expect(outcomeAt(r.events, 2).data).toMatchObject({ requestOrder: 0, gatesOrder: 1 });
  });

  it('[2.6] an outcome that answers a tool approval whose tool call is missing keeps its request link and warns at its own source', () => {
    const r = link([req(0, { askId: 'a', toolCallId: 'gone' }), out(1, { askId: 'a' })]);
    expect(outcomeAt(r.events, 1).data).toMatchObject({ requestOrder: 0, gatesOrder: null });
    expect(summary(r)).toEqual(['request-without-tool-call@1', 'outcome-without-tool-call@2']);
    expect(r.warnings[1]?.source).toEqual(r.events[1]?.source);
  });

  it('[2.6] stale links on the input are replaced by the ones the keys give', () => {
    const stale = [
      requestEv(0, { askId: null, toolCallId: 'none', resolved: true, gatesOrder: 9 }),
      outcomeEv(1, { askId: null, toolCallId: null, requestOrder: 5, gatesOrder: 3, optionKind: 'allow_once' }),
    ];
    const r = link(stale);
    expect(requestAt(r.events, 0).data).toMatchObject({ resolved: false, gatesOrder: null });
    expect(outcomeAt(r.events, 1).data).toMatchObject({ requestOrder: null, gatesOrder: null, optionKind: null });
  });

  it('[2.4] ids named like Object.prototype members pair like any other id', () => {
    for (const id of ['constructor', '__proto__', 'toString']) {
      const r = link([req(0, { askId: id }), out(1, { askId: id })]);
      expect(outcomeAt(r.events, 1).data.requestOrder, id).toBe(0);
    }
  });
});

describe('link: decision and option kind', () => {
  const options = [
    { optionId: 'accept', name: null, kind: 'allow_once' },
    { optionId: 'always-accept', name: null, kind: 'allow_always' },
    { optionId: 'reject', name: null, kind: 'reject_once' },
    { optionId: 'always-reject', name: null, kind: 'reject_always' },
    { optionId: 'custom-yes', name: null, kind: 'allow_once' },
    { optionId: 'custom-no', name: null, kind: 'reject_once' },
    { optionId: 'odd', name: null, kind: 'something_else' },
    { optionId: 'plain', name: null, kind: null },
  ];
  const decide = (selectedOption: string | null, decision: Outcome['data']['decision'] = 'unknown'): Outcome['data'] => {
    const r = link([req(0, { askId: 'a', options }), out(1, { askId: 'a', selectedOption, decision })]);
    return outcomeAt(r.events, 1).data;
  };

  it('[2.4] the option kind comes from the paired request, and sets accept or reject', () => {
    expect(decide('accept')).toMatchObject({ optionKind: 'allow_once', decision: 'accept' });
    expect(decide('always-accept')).toMatchObject({ optionKind: 'allow_always', decision: 'accept' });
    expect(decide('reject')).toMatchObject({ optionKind: 'reject_once', decision: 'reject' });
    expect(decide('always-reject')).toMatchObject({ optionKind: 'reject_always', decision: 'reject' });
  });

  it('[2.4] the kind decides even when the option id says nothing (and overrides the id-based first guess)', () => {
    expect(decide('custom-yes')).toMatchObject({ optionKind: 'allow_once', decision: 'accept' });
    expect(decide('custom-no')).toMatchObject({ optionKind: 'reject_once', decision: 'reject' });
    expect(decide('accept', 'reject')).toMatchObject({ decision: 'accept' });
  });

  it('[2.4] a kind that is neither allow nor reject, or no kind, leaves the decision as it was', () => {
    expect(decide('odd', 'unknown')).toMatchObject({ optionKind: 'something_else', decision: 'unknown' });
    expect(decide('odd', 'accept')).toMatchObject({ optionKind: 'something_else', decision: 'accept' });
    expect(decide('plain', 'reject')).toMatchObject({ optionKind: null, decision: 'reject' });
  });

  it('[2.4] an option that is not in the request, or no selection, gives no kind and keeps the decision', () => {
    expect(decide('not-listed', 'accept')).toMatchObject({ optionKind: null, decision: 'accept' });
    expect(decide(null, 'unknown')).toMatchObject({ optionKind: null, decision: 'unknown' });
  });

  it('[2.4] an answered question stays answered', () => {
    expect(decide('accept', 'answered')).toMatchObject({ decision: 'answered', optionKind: 'allow_once' });
  });

  it('[2.4] an unmatched outcome has no option kind and keeps its first decision', () => {
    const r = link([out(0, { askId: 'nobody', selectedOption: 'accept', decision: 'accept', optionKind: 'allow_once' })]);
    expect(outcomeAt(r.events, 0).data).toMatchObject({ optionKind: null, decision: 'accept', requestOrder: null });
  });
});

describe('link: it does not change its input', () => {
  it('[1.8] it accepts deep-frozen input, returns new request and outcome objects, and reuses the others', () => {
    const input = deepFreeze(buildLog(everyKindItems()));
    const r = link(input);
    expect(r.events).toHaveLength(input.length);
    r.events.forEach((e, i) => {
      const before = input[i] as Event;
      expect(e.order).toBe(before.order);
      if (e.kind === 'permission_request' || e.kind === 'permission_outcome') expect(e).not.toBe(before);
      else expect(e).toBe(before);
    });
  });

  it('[1.8] a log built with the builders is already linked as the pass would link it', () => {
    const log = buildLog(everyKindItems());
    const r = link(log);
    expect(jsonEqual(JSON.parse(JSON.stringify(r.events)), JSON.parse(JSON.stringify(log)))).toBe(true);
    expect(summary(r)).toEqual(['outcome-without-request@9']);
  });

  it('[1.8] an empty log and a log without permissions pass through', () => {
    expect(link([])).toEqual({ events: [], warnings: [] });
    const p = promptEv(0);
    expect(link([p]).events[0]).toBe(p);
  });
});

// --- properties ---

const kindsOf = (events: Event[]): string[] => events.map((e) => e.kind);
const stripLinks = (events: readonly Event[]): Event[] =>
  events.map((e): Event => {
    if (e.kind === 'permission_request') return { ...e, data: { ...e.data, gatesOrder: null, resolved: false } };
    if (e.kind === 'permission_outcome') return { ...e, data: { ...e.data, requestOrder: null, gatesOrder: null, optionKind: null } };
    return e;
  });

describe('link: properties', () => {
  it('P-L1 [1.8, 1.9] for any log, linking changes nothing in the input, keeps count and order, and gives a log the validator accepts', () => {
    fc.assert(
      fc.property(arbEventLog(), (log) => {
        deepFreeze(log);
        const r = link(log);
        expect(r.events.map((e) => e.order)).toEqual(log.map((e) => e.order));
        expect(kindsOf(r.events)).toEqual(kindsOf(log));
        expect(validateEvents(r.events)).toEqual([]);
        r.events.forEach((e, i) => {
          if (e.kind !== 'permission_request' && e.kind !== 'permission_outcome') expect(e).toBe(log[i]);
        });
        return true;
      }),
    );
  });

  it('P-L2 [1.8] linking is idempotent: linking a linked log changes nothing, warnings included', () => {
    fc.assert(
      fc.property(arbEventLog(), (log) => {
        const once = link(log);
        const twice = link(once.events);
        return jsonEqual(twice.events, once.events) && jsonEqual(twice.warnings, once.warnings);
      }),
    );
  });

  it('P-L3 [2.4, 2.5] each request has at most one outcome and each outcome at most one request, and requests are earlier than their outcomes', () => {
    fc.assert(
      fc.property(arbEventLog(), (log) => {
        const { events } = link(log);
        const answeredBy = new Map<number, number[]>();
        for (const e of events) {
          if (e.kind !== 'permission_outcome' || e.data.requestOrder === null) continue;
          answeredBy.set(e.data.requestOrder, [...(answeredBy.get(e.data.requestOrder) ?? []), e.order]);
          expect(e.data.requestOrder).toBeLessThan(e.order);
          const request = events.find((x) => x.order === e.data.requestOrder);
          expect(request?.kind).toBe('permission_request');
          if (request?.kind === 'permission_request') expect(e.data.gatesOrder).toBe(request.data.gatesOrder);
        }
        for (const [, outcomes] of answeredBy) expect(outcomes).toHaveLength(1);
        for (const e of events) {
          if (e.kind === 'permission_request') expect(e.data.resolved).toBe(answeredBy.has(e.order));
          if (e.kind === 'permission_outcome' && e.data.requestOrder === null) expect([e.data.gatesOrder, e.data.optionKind]).toEqual([null, null]);
        }
        return true;
      }),
    );
  });

  it('P-L4 [2.6] there is one warning for each request or outcome the pass could not link', () => {
    fc.assert(
      fc.property(arbEventLog(), (log) => {
        const { events, warnings } = link(log);
        const count = (code: string): number => warnings.filter((w) => w.code === code).length;
        const requests = events.filter((e): e is Request => e.kind === 'permission_request');
        const outcomes = events.filter((e): e is Outcome => e.kind === 'permission_outcome');
        expect(count('request-without-tool-call')).toBe(requests.filter((r) => r.data.interaction === 'tool_approval' && r.data.gatesOrder === null).length);
        expect(count('outcome-without-request')).toBe(outcomes.filter((o) => o.data.requestOrder === null).length);
        const gateless = (o: Outcome): boolean => {
          const r = events.find((x) => x.order === o.data.requestOrder);
          return r?.kind === 'permission_request' && r.data.interaction === 'tool_approval' && r.data.gatesOrder === null;
        };
        expect(count('outcome-without-tool-call')).toBe(outcomes.filter(gateless).length);
        expect(warnings.length).toBe(count('request-without-tool-call') + count('outcome-without-request') + count('outcome-without-tool-call'));
        return true;
      }),
    );
  });

  it('P-L5 [1.8] the result depends on the recorded keys only: stripping every link first gives the same result', () => {
    fc.assert(
      fc.property(arbEventLog(), (log) => {
        const a = link(log);
        const b = link(stripLinks(log));
        return jsonEqual(a.events, b.events) && jsonEqual(a.warnings, b.warnings);
      }),
    );
  });

  it('P-L6 [2.3] moving a tool call before or after the request that gates it does not change which call is gated', () => {
    fc.assert(
      fc.property(fc.constantFrom('t1', 'run_command_t1'), fc.boolean(), fc.nat({ max: 3 }), (requestId, callFirst, padding) => {
        const pad = Array.from({ length: padding }, (_, i) => promptEv(i));
        const callEv = toolCallEv(0, { toolCallId: 't1' });
        const requestEvent = requestEv(0, { toolCallId: requestId, modelToolUseId: requestId === 't1' ? null : 't1', askId: 'a' });
        const pair = callFirst ? [callEv, requestEvent] : [requestEvent, callEv];
        const events = [...pad, ...pair].map((e, i) => ({ ...e, order: i, source: { ...e.source, position: i + 1 } }) as Event);
        const { events: linked } = link(events);
        const request = linked.find((e): e is Request => e.kind === 'permission_request') as Request;
        const gated = linked.find((e) => e.order === request.data.gatesOrder);
        return gated?.kind === 'tool_call' && gated.data.toolCallId === 't1';
      }),
    );
  });
});
