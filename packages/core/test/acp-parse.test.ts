import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { parseAcpStream, parseSessionJsonl, validateEvents } from '../src/index.js';
import type { AcpParseResult, Event } from '../src/index.js';
import { readText } from './support/files.js';
import { jsonEqual } from './support/jsonEqual.js';
import { arbAcpText } from './support/arbitraries-text.js';
import { recordsAccounted } from './support/accounted.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const fixture = (name: string): string => readText(join(root, 'fixtures/synthetic', name));
const parse = (name: string): AcpParseResult => parseAcpStream(fixture(name), name);

type Request = Event & { kind: 'permission_request' };
type Outcome = Event & { kind: 'permission_outcome' };

describe('parseAcpStream: the approvals fixture is linked', () => {
  const r = parse('acp-approvals.jsonl');
  const request = r.events[3] as Request;
  const outcome = r.events[4] as Outcome;

  it('[1.8, 3.1] the request gates the tool call with its id and is resolved; the outcome answers the request', () => {
    expect(r.warnings).toEqual([]);
    expect(r.events[2]).toMatchObject({ kind: 'tool_call', data: { toolCallId: 'run_command_tool-0003' } });
    expect(request.data).toMatchObject({ gatesOrder: 2, resolved: true });
    expect(outcome.data).toMatchObject({ requestOrder: 3, gatesOrder: 2, decision: 'accept', optionKind: 'allow_once' });
    expect(validateEvents(r.events)).toEqual([]);
  });

  it('[3.11, 1.11] the decider stays unknown, with the basis that says why', () => {
    expect(outcome.data).toMatchObject({ decider: 'unknown', deciderBasis: 'acp-no-decider-field' });
    expect(outcome.actor).toBe('policy');
  });

  it('[3.1] the result carries the run status and no unsupported schema', () => {
    expect(r.runStatus).toBe('finished');
    expect(r.unsupportedSchema).toBeNull();
    expect(r.recordsRead).toBe(12);
  });
});

describe('parseAcpStream: run status through the public function, for each fixture', () => {
  const cases: [string, string, number, number][] = [
    ['acp-run-finished.jsonl', 'finished', 7, 0],
    ['acp-run-error.jsonl', 'error', 3, 0],
    ['acp-incomplete.jsonl', 'incomplete', 4, 1],
    ['acp-other-schema.jsonl', 'incomplete', 0, 4],
    ['acp-diagnostics.jsonl', 'finished', 3, 4],
    ['acp-tools.jsonl', 'finished', 13, 0],
    ['acp-approvals.jsonl', 'finished', 12, 0],
  ];
  for (const [name, status, events, rejected] of cases) {
    it(`[3.1] ${name}: ${status}, ${events} events, ${rejected} rejected`, () => {
      const r = parse(name);
      expect(r.runStatus).toBe(status);
      expect(r.events).toHaveLength(events);
      expect(r.rejected).toHaveLength(rejected);
      expect(recordsAccounted(r)).toBe(r.recordsRead);
      expect(validateEvents(r.events)).toEqual([]);
    });
  }
});

describe('parseAcpStream: linking warnings', () => {
  const wrap = (kiro: unknown): string => JSON.stringify({ type: 'sessionUpdate', data: { update: { sessionUpdate: 'session_info_update', _meta: { kiro } } } });
  it('[2.6] a request whose tool call is not in the stream, and an outcome with no request, are reported at their stream index', () => {
    const text = [
      wrap({ kind: 'pending_interaction', toolCallId: 'gone', interactionType: 'tool_approval', _meta: { kiro: { askId: 'a1', askKind: 'tool_call_approval' } } }),
      wrap({ kind: 'interaction_resolved', toolCallId: 'x', outcome: 'selected', selectedOption: 'accept', _meta: { kiro: { askId: 'zz' } } }),
    ].join('\n') + '\n';
    const r = parseAcpStream(text, 's');
    expect(r.warnings.map((w) => `${w.code}@${w.source.position}`)).toEqual(['request-without-tool-call@0', 'outcome-without-request@1']);
    expect(r.warnings.every((w) => w.source.unit === 'stream-index')).toBe(true);
  });
});

describe('parseAcpStream: properties', () => {
  it('P-3 [1.4, 1.7, 1.8, 1.9, 3.12, 9.4] for any text, no throw, the validator finds nothing (links included), orders 0..n-1', () => {
    fc.assert(
      fc.property(arbAcpText, (text) => {
        const r = parseAcpStream(text, 'g.stream');
        expect(validateEvents(r.events)).toEqual([]);
        expect(r.events.map((e) => e.order)).toEqual(r.events.map((_, i) => i));
        return true;
      }),
    );
  });

  it('P-4 [3.5, 3.9, 9.5] every line is an event or a rejected record, exactly once', () => {
    fc.assert(
      fc.property(arbAcpText, (text) => {
        const r = parseAcpStream(text, 'g.stream');
        const positions = [...r.events.map((e) => e.source.position), ...r.rejected.map((x) => x.source.position)].sort((a, b) => a - b);
        expect(positions).toEqual(positions.map((_, i) => i));
        return recordsAccounted(r) === r.recordsRead;
      }),
    );
  });

  it('P-11 [1.10] every event survives a round trip, and a second read gives the same result', () => {
    fc.assert(
      fc.property(arbAcpText, (text) => {
        const r = parseAcpStream(text, 'g.stream');
        for (const e of r.events) expect(jsonEqual(JSON.parse(JSON.stringify(e)), e)).toBe(true);
        expect(JSON.stringify(parseAcpStream(text, 'g.stream'))).toBe(JSON.stringify(r));
        return true;
      }),
    );
  });

  it('P-S17 [3.11, 1.11] no outcome read from a stream has a decider other than unknown, after linking too', () => {
    fc.assert(
      fc.property(arbAcpText, (text) =>
        parseAcpStream(text, 'g').events.every((e) => e.kind !== 'permission_outcome' || (e.data.decider === 'unknown' && e.data.deciderBasis === 'acp-no-decider-field')),
      ),
    );
  });

  it('P-S18 [1.8] linking an ACP stream follows the same rules as for a session file: the same approval pair links the same way in both', () => {
    const request = { type: 'pending_interaction', toolCallId: 'run_command_t1', modelToolUseId: 't1', interactionType: 'tool_approval', options: [{ optionId: 'accept', name: 'A', kind: 'allow_once' }], _meta: { kiro: { askId: 'a', askKind: 'tool_call_approval' } } };
    const answer = { type: 'interaction_resolved', toolCallId: 'run_command_t1', outcome: 'selected', selectedOption: 'accept', _meta: { kiro: { askId: 'a' } } };
    fc.assert(
      fc.property(fc.boolean(), (callFirst) => {
        const sessionCall = { type: 'tool_call', toolCallId: 't1', toolName: 'execute_bash', args: { command: 'x' } };
        const s = [sessionCall, request, answer];
        const sessionText = (callFirst ? s : [request, sessionCall, answer]).map((p) => JSON.stringify({ payload: p })).join('\n') + '\n';
        const acpInfo = (p: Record<string, unknown>): string => {
          const { type, ...rest } = p;
          return JSON.stringify({ type: 'sessionUpdate', data: { update: { sessionUpdate: 'session_info_update', _meta: { kiro: { ...rest, kind: type } } } } });
        };
        const acpCall = JSON.stringify({ type: 'sessionUpdate', data: { update: { sessionUpdate: 'tool_call', toolCallId: 't1', title: 'Run', rawInput: { command: 'x' } } } });
        const acpText = (callFirst ? [acpCall, acpInfo(request), acpInfo(answer)] : [acpInfo(request), acpCall, acpInfo(answer)]).join('\n') + '\n';
        const gated = (events: Event[]): [number | null, number | null] => {
          const rq = events.find((e): e is Request => e.kind === 'permission_request');
          const oc = events.find((e): e is Outcome => e.kind === 'permission_outcome');
          return [rq?.data.gatesOrder ?? null, oc?.data.requestOrder ?? null];
        };
        return jsonEqual(gated(parseAcpStream(acpText, 'a').events), gated(parseSessionJsonl(sessionText, 's').events));
      }),
    );
  });
});

describe('the basis of every outcome (10.8, 1.11)', () => {
  it('[1.11] every outcome that the ACP adapter produces from generated text has the basis acp-no-decider-field, and validates', () => {
    // The fixture has outcomes, so the property is not empty.
    const fixture = parseAcpStream(readText(join(fileURLToPath(new URL('..', import.meta.url)), 'fixtures', 'synthetic', 'acp-approvals.jsonl')), 'f');
    expect(fixture.events.filter((e) => e.kind === 'permission_outcome').length).toBeGreaterThan(0);
    fc.assert(
      fc.property(arbAcpText, (text) => {
        const r = parseAcpStream(text, 'g');
        for (const e of r.events) if (e.kind === 'permission_outcome') expect(e.data.deciderBasis).toBe('acp-no-decider-field');
        expect(validateEvents(r.events)).toEqual([]);
      }),
    );
  });
});
