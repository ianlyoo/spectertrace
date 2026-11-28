import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createTimeline } from '../../src/core';
import type { DivergenceRow, Event, Request } from '../../src/core';
import { hasRecorded, recordedOf } from '../../src/model/recorded';
import { requestWords } from '../../src/model/words';
import { arbEventsFor, arbPathText } from '../support/arb';
import type { RowSpec } from '../support/arb';

const specs = (n: number): RowSpec[] => Array.from({ length: n }, (_, i) => ({ toolCallId: i % 3 === 2 ? null : `tool-${i}`, toolName: 'Replace in File', path: `f${i}.md` }));
const callOrders = (events: readonly Event[]): number[] => events.filter((e) => e.kind === 'tool_call').map((e) => e.order);
const rowAt = (eventOrder: number): Pick<DivergenceRow, 'eventOrder'> => ({ eventOrder });

// The wording of design 4.3, written from the Events by hand, as an oracle.
function expected(events: readonly Event[], order: number): string {
  const call = events.find((e) => e.order === order);
  const id = call?.kind === 'tool_call' ? call.data.toolCallId : null;
  const requests = events.filter((e) => e.kind === 'permission_request' && e.data.gatesOrder === order);
  const request = requests[requests.length - 1];
  if (request !== undefined) {
    const outcome = events.find((e) => e.kind === 'permission_outcome' && e.data.requestOrder === request.order);
    if (outcome === undefined || outcome.kind !== 'permission_outcome') return 'recorded: asked, no answer in the log';
    const { decision, decider } = outcome.data;
    if (decision === 'unknown') return 'recorded: asked, no answer in the log';
    const verb = decision === 'accept' ? 'accepted' : decision === 'reject' ? 'rejected' : 'answered';
    return decider === 'unknown' ? `recorded: ${verb}, decider not shown in the log` : `recorded: ${verb} by ${decider}`;
  }
  const results = events.filter((e) => e.kind === 'tool_result' && id !== null && e.data.toolCallId === id);
  const last = results[results.length - 1];
  const success = last?.kind === 'tool_result' ? last.data.success : null;
  if (success === true) return 'recorded: no permission request in the log; the call ran';
  if (success === false) return 'recorded: no permission request in the log; the call failed';
  return 'recorded: no permission request in the log';
}

describe('recorded decisions', () => {
  it('P-W10 [6.2, 6.3, 6.4] the text is the one in design 4.3 for every generated recording', () => {
    fc.assert(
      fc.property(arbEventsFor(specs(6)), (events) => {
        const { trailAll } = createTimeline(events);
        for (const order of callOrders(events)) {
          const view = recordedOf(trailAll, events, rowAt(order));
          expect(view.label).toBe(expected(events, order));
          expect(view.label).not.toMatch(/allowed|rule/i);
          if (view.kind === 'accepted' || view.kind === 'rejected' || view.kind === 'answered') {
            expect(view.label.includes('by user')).toBe(view.decider === 'user');
            expect(view.label.includes('by policy')).toBe(view.decider === 'policy');
            if (view.decider === 'unknown') expect(view.label).toContain('decider not shown in the log');
          }
        }
      }),
      { numRuns: 200 },
    );
  });

  it('[6.2] accepted by user, accepted by policy, decider not shown', () => {
    const base = arbEventsFor(specs(1));
    const find = (decision: 'accept', decider: 'user' | 'policy' | 'unknown'): Event[] | null => {
      let out: Event[] | null = null;
      fc.assert(
        fc.property(base, (events) => {
          const o = events.find((e) => e.kind === 'permission_outcome');
          if (o?.kind === 'permission_outcome' && o.data.decision === decision && o.data.decider === decider) out ??= events;
        }),
        { numRuns: 400 },
      );
      return out;
    };
    for (const [decider, text] of [['user', 'recorded: accepted by user'], ['policy', 'recorded: accepted by policy'], ['unknown', 'recorded: accepted, decider not shown in the log']] as const) {
      const events = find('accept', decider);
      expect(events, decider).not.toBeNull();
      const { trailAll } = createTimeline(events as Event[]);
      expect(recordedOf(trailAll, events as Event[], rowAt(callOrders(events as Event[])[0] as number)).label).toBe(text);
    }
  });

  it('[6.3] a reject, an unresolved request and an unknown outcome read as the design says', () => {
    const seen = new Set<string>();
    fc.assert(
      fc.property(arbEventsFor(specs(3)), (events) => {
        const { trailAll } = createTimeline(events);
        for (const order of callOrders(events)) seen.add(recordedOf(trailAll, events, rowAt(order)).label);
      }),
      { numRuns: 300 },
    );
    expect(seen).toContain('recorded: asked, no answer in the log');
    expect([...seen].some((s) => /^recorded: rejected by (user|policy)$/.test(s))).toBe(true);
    expect(seen).toContain('recorded: rejected, decider not shown in the log');
  });

  it('[6.4] a call with a successful result reads "the call ran"; a failed one "the call failed"; none says only that', () => {
    const seen = new Set<string>();
    fc.assert(
      fc.property(arbEventsFor(specs(3)), (events) => {
        const { trailAll } = createTimeline(events);
        for (const order of callOrders(events)) seen.add(recordedOf(trailAll, events, rowAt(order)).label);
      }),
      { numRuns: 300 },
    );
    expect(seen).toContain('recorded: no permission request in the log; the call ran');
    expect(seen).toContain('recorded: no permission request in the log; the call failed');
    expect(seen).toContain('recorded: no permission request in the log');
  });

  it('[6.1] hasRecorded is true when the log holds a request or a result for some row, and false for bare calls', () => {
    fc.assert(
      fc.property(arbEventsFor(specs(4)), (events) => {
        const rows = callOrders(events).map(rowAt);
        const bare = events.every((e) => e.kind === 'tool_call');
        const linkedResult = events.some((e) => e.kind === 'tool_result' && e.data.toolCallId !== null);
        const anyRequest = events.some((e) => e.kind === 'permission_request');
        expect(hasRecorded(events, rows)).toBe(!bare && (anyRequest || linkedResult));
      }),
    );
    expect(hasRecorded([], [])).toBe(false);
  });
});

const request = (over: Partial<Request>): Request => ({ capability: 'fs_write', path: null, command: null, workspaceRoot: null, origin: { toolName: null, toolCallId: null, eventOrder: null }, ...over });

describe('request words', () => {
  it('P-W13 [4.3, 4.12] a path, a command or a tool name comes back unchanged inside the words, as a string', () => {
    fc.assert(
      fc.property(arbPathText, fc.string({ maxLength: 20 }), (path, command) => {
        const w = requestWords({ request: request({ capability: 'fs_write', path }), notComparableReason: null }, undefined);
        expect(typeof w).toBe('string');
        expect(w).toBe(`write to ${path}`);
        expect(requestWords({ request: request({ capability: 'fs_read', path }), notComparableReason: null }, undefined)).toBe(`read ${path}`);
        expect(requestWords({ request: request({ capability: 'shell', command }), notComparableReason: null }, undefined)).toBe(`run ${command}`);
        expect(requestWords({ request: request({ capability: 'web_fetch', path }), notComparableReason: null }, undefined)).toBe(`web_fetch call on ${path}`);
      }),
    );
  });

  it('[4.3] a row with no Request names the tool and Core\'s reason; the tool name is not altered', () => {
    fc.assert(
      fc.property(arbEventsFor([{ toolCallId: 'tool-1', toolName: '<b>Odd</b> "tool"', path: 'x' }]), fc.string({ maxLength: 20 }), (events, reason) => {
        const call = events.find((e) => e.kind === 'tool_call');
        const w = requestWords({ request: null, notComparableReason: reason }, call);
        expect(w).toBe(`<b>Odd</b> "tool" call (no request could be built: ${reason})`);
      }),
    );
    expect(requestWords({ request: request({ capability: 'shell', command: null }), notComparableReason: null }, undefined)).toBe('run a shell command');
  });

  it('no function of model/ returns markup: the words are strings, not objects', () => {
    expect(typeof requestWords({ request: null, notComparableReason: null }, undefined)).toBe('string');
  });
});
