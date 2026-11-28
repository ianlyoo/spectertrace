import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { parseSessionJsonl, validateEvents } from '../src/index.js';
import type { Event, ParseResult } from '../src/index.js';
import { readText } from './support/files.js';
import { jsonEqual } from './support/jsonEqual.js';
import {
  APPROVAL_EXPECTED_DECISION,
  APPROVAL_EXPECTED_KIND,
  arbApprovalSession,
  arbSessionText,
} from './support/arbitraries-text.js';
import { recordsAccounted } from './support/accounted.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const fixture = (name: string): string => readText(join(root, 'fixtures/synthetic', name));
const approvals = parseSessionJsonl(fixture('session-approvals.jsonl'), 'session-approvals.jsonl');
const basic = parseSessionJsonl(fixture('session-basic.jsonl'), 'session-basic.jsonl');

type Request = Event & { kind: 'permission_request' };
type Outcome = Event & { kind: 'permission_outcome' };
const requestAt = (r: ParseResult, i: number): Request => {
  const e = r.events[i];
  if (e?.kind !== 'permission_request') throw new Error(`event ${i} is not a request`);
  return e;
};
const outcomeAt = (r: ParseResult, i: number): Outcome => {
  const e = r.events[i];
  if (e?.kind !== 'permission_outcome') throw new Error(`event ${i} is not an outcome`);
  return e;
};
const warningList = (r: ParseResult): string[] => r.warnings.map((w) => `${w.code}@${w.source.position}`);

describe('parseSessionJsonl: the basic fixture is linked', () => {
  it('[2.3, 2.4] the shell approval is linked to its tool call through modelToolUseId, and its outcome to the request', () => {
    expect(basic.warnings).toEqual([]);
    expect(requestAt(basic, 9).data).toMatchObject({ toolCallId: 'run_command_tool-0002', modelToolUseId: 'tool-0002', gatesOrder: 8, resolved: true });
    expect(basic.events[8]).toMatchObject({ kind: 'tool_call', data: { toolCallId: 'tool-0002' } });
    expect(outcomeAt(basic, 10).data).toMatchObject({
      requestOrder: 9,
      gatesOrder: 8,
      decision: 'accept',
      optionKind: 'allow_once',
      decider: 'user',
      deciderBasis: 'ide-option-selected',
      appliesTo: 'invocation',
      askId: 'ask-0001',
      toolCallId: 'run_command_tool-0002',
      modelToolUseId: 'tool-0002',
      consentRound: 1,
    });
    expect(validateEvents(basic.events)).toEqual([]);
  });

  it('[2.2] events other than requests and outcomes are the same as before linking', () => {
    expect(basic.events.map((e) => e.kind)).toEqual([
      'turn_boundary', 'prompt', 'turn_boundary', 'usage', 'usage', 'message', 'tool_call', 'tool_result', 'tool_call',
      'permission_request', 'permission_outcome', 'tool_result', 'message', 'unrecognized', 'unrecognized', 'usage', 'turn_boundary',
    ]);
  });
});

describe('parseSessionJsonl: the approvals fixture, case by case', () => {
  it('[2.1] reads all 19 records, rejects none, and passes the validator', () => {
    expect(approvals.recordsRead).toBe(19);
    expect(approvals.rejected).toEqual([]);
    expect(approvals.events.map((e) => e.order)).toEqual(approvals.events.map((_, i) => i));
    expect(validateEvents(approvals.events)).toEqual([]);
  });

  it('[2.3, 1.8] A: the request comes before its tool call, and gates it', () => {
    expect(requestAt(approvals, 0).data).toMatchObject({ interaction: 'tool_approval', toolCallId: 'tool-A', gatesOrder: 1, resolved: true });
    expect(approvals.events[1]).toMatchObject({ kind: 'tool_call', data: { toolCallId: 'tool-A' } });
    expect(outcomeAt(approvals, 2).data).toMatchObject({ requestOrder: 0, gatesOrder: 1, decision: 'accept', optionKind: 'allow_once', decider: 'user' });
  });

  it('[2.3, 1.8] B: the request comes after its tool call; always-accept is an accept with the kind allow_always', () => {
    expect(requestAt(approvals, 5).data).toMatchObject({ gatesOrder: 4, resolved: true });
    expect(outcomeAt(approvals, 6).data).toMatchObject({ requestOrder: 5, gatesOrder: 4, selectedOption: 'always-accept', decision: 'accept', optionKind: 'allow_always' });
  });

  it('[2.3, 2.4] C: a run_command_ prefixed id is linked through modelToolUseId, and a reject is a reject', () => {
    expect(requestAt(approvals, 8).data).toMatchObject({
      toolCallId: 'run_command_tool-C',
      modelToolUseId: 'tool-C',
      gatesOrder: 7,
      resolved: true,
      tool: { name: 'run_command', nameSource: 'ide-tool-id' },
      args: { command: 'rm -rf build' },
    });
    expect(outcomeAt(approvals, 9).data).toMatchObject({ requestOrder: 8, gatesOrder: 7, decision: 'reject', optionKind: 'reject_once' });
  });

  it('[2.5] D: a request nobody answered is kept and marked unresolved, without a warning', () => {
    expect(requestAt(approvals, 11).data).toMatchObject({ gatesOrder: 10, resolved: false });
    expect(warningList(approvals).filter((w) => w.endsWith('@12'))).toEqual([]);
  });

  it('[2.6] E: an outcome with no request is kept with empty links, and a warning names its line', () => {
    expect(outcomeAt(approvals, 12).data).toMatchObject({ requestOrder: null, gatesOrder: null, optionKind: null, decision: 'accept', decider: 'user', askId: 'ask-E' });
    expect(approvals.warnings.find((w) => w.code === 'outcome-without-request')?.source).toEqual({ label: 'session-approvals.jsonl', unit: 'line', position: 13 });
  });

  it('[2.13] F: a question is a request with no gated tool call and no warning; its answer is paired', () => {
    expect(requestAt(approvals, 13).data).toMatchObject({
      interaction: 'user_input',
      gatesOrder: null,
      resolved: true,
      options: [{ optionId: 'Build a Feature', name: 'Build a Feature', kind: null }, { optionId: 'Fix a Bug', name: 'Fix a Bug', kind: null }],
    });
    expect(outcomeAt(approvals, 14).data).toMatchObject({ requestOrder: 13, gatesOrder: null, decision: 'answered', selectedOption: 'Build a Feature', optionKind: null, decider: 'user' });
  });

  it('[2.13] G: a turn approval is not a tool approval, though the file calls it one; it gates nothing and gives no warning', () => {
    expect(requestAt(approvals, 15).data).toMatchObject({ interaction: 'turn_approval', toolCallId: 'turn_approval_G', gatesOrder: null, resolved: true });
    expect(outcomeAt(approvals, 16).data).toMatchObject({ requestOrder: 15, gatesOrder: null, decision: 'accept', optionKind: 'allow_once' });
  });

  it('[2.6] H: a tool approval whose tool call is missing keeps both events and warns at both lines', () => {
    expect(requestAt(approvals, 17).data).toMatchObject({ interaction: 'tool_approval', gatesOrder: null, resolved: true });
    expect(outcomeAt(approvals, 18).data).toMatchObject({ requestOrder: 17, gatesOrder: null });
  });

  it('[2.6] exactly the expected warnings are reported, in file order, each naming its source', () => {
    expect(warningList(approvals)).toEqual(['outcome-without-request@13', 'request-without-tool-call@18', 'outcome-without-tool-call@19']);
    for (const w of approvals.warnings) {
      expect(w.source).toMatchObject({ label: 'session-approvals.jsonl', unit: 'line' });
      expect(w.message.length).toBeGreaterThan(10);
    }
  });
});

describe('parseSessionJsonl: result shape', () => {
  it('[2.1] it returns events, rejected records, warnings and the count of records read', () => {
    const r = parseSessionJsonl('\nnot json\n{"payload":{"type":"user","content":"hi"}}\n', 'f');
    expect(Object.keys(r).sort()).toEqual(['events', 'recordsRead', 'rejected', 'warnings']);
    expect(r.recordsRead).toBe(3);
    expect(r.events).toHaveLength(1);
    expect(r.rejected.map((x) => x.reason)).toEqual(['blank-line', 'invalid-json']);
  });

  it('[2.9] it does not throw for empty text, text without records, or hostile text', () => {
    expect(parseSessionJsonl('', 'f')).toEqual({ events: [], rejected: [], warnings: [], recordsRead: 0 });
    for (const text of ['\u0000', '{', '[]', '\uFEFF', '\n\n\n', '{"payload":{"type":"constructor"}}', '{"__proto__":{"payload":1}}']) {
      expect(() => parseSessionJsonl(text, 'f')).not.toThrow();
    }
  });

  it('[2.1] warnings from mapping and from linking are merged in file order', () => {
    const text = [
      JSON.stringify({ timestamp: 'bad time', payload: { type: 'pending_interaction', interactionType: 'tool_approval', toolCallId: 'nope', _meta: { kiro: { askId: 'a' } } } }),
      JSON.stringify({ payload: { type: 'assistant', content: 'x' } }),
    ].join('\n');
    expect(warningList(parseSessionJsonl(text, 'f'))).toEqual(['bad-timestamp@1', 'request-without-tool-call@1', 'unknown-operation-type@2']);
  });
});

describe('parseSessionJsonl: properties', () => {
  it('P-3 [1.4, 1.7, 1.8, 1.9, 2.9, 9.4] for any text, no throw, the validator finds nothing (links included), and orders run 0..n-1', () => {
    fc.assert(
      fc.property(arbSessionText, (text) => {
        const r = parseSessionJsonl(text, 'g.jsonl');
        expect(validateEvents(r.events)).toEqual([]);
        expect(r.events.map((e) => e.order)).toEqual(r.events.map((_, i) => i));
        return true;
      }),
    );
  });

  it('P-4 [2.7, 2.8, 9.5] every line is an event or a rejected record, exactly once', () => {
    fc.assert(
      fc.property(arbSessionText, (text) => {
        const r = parseSessionJsonl(text, 'g.jsonl');
        expect(recordsAccounted(r)).toBe(r.recordsRead);
        const folded = r.events.flatMap((e) => (e.kind === 'tool_call' ? e.data.updates.map((u) => u.source.position) : []));
        const positions = [...r.events.map((e) => e.source.position), ...folded, ...r.rejected.map((x) => x.source.position)].sort((a, b) => a - b);
        expect(positions).toEqual(positions.map((_, i) => i + 1));
        return true;
      }),
    );
  });

  it('P-11 [1.10] every event survives a serialize and parse round trip, and the whole result is the same on a second read', () => {
    fc.assert(
      fc.property(arbSessionText, (text) => {
        const r = parseSessionJsonl(text, 'g.jsonl');
        for (const e of r.events) expect(jsonEqual(JSON.parse(JSON.stringify(e)), e)).toBe(true);
        expect(JSON.stringify(parseSessionJsonl(text, 'g.jsonl'))).toBe(JSON.stringify(r));
        return true;
      }),
    );
  });

  it('P-S8 [1.11, 2.14] the decider is the user only when the record shows an option selected or a question answered, and otherwise unknown', () => {
    fc.assert(
      fc.property(arbSessionText, (text) => {
        const r = parseSessionJsonl(text, 'g.jsonl');
        for (const e of r.events) {
          if (e.kind !== 'permission_outcome') continue;
          const payload = (e.raw['payload'] ?? {}) as Record<string, unknown>;
          const shown = payload['outcome'] === 'answered' || (payload['outcome'] === 'selected' && typeof payload['selectedOption'] === 'string');
          expect(e.data.decider).toBe(shown ? 'user' : 'unknown');
          expect(e.data.deciderBasis).toBe(shown ? 'ide-option-selected' : 'no-selection-recorded');
          expect(e.actor).toBe(shown ? 'user' : 'policy');
          expect(e.data.deciderBasis.length).toBeGreaterThan(0);
        }
        return true;
      }),
    );
  });

  it('P-S9 [2.3, 2.4, 2.5, 2.6, 2.13] approvals written in any interleaving, with the request before or after its tool call, are linked as constructed', () => {
    fc.assert(
      fc.property(arbApprovalSession, ({ text, units }) => {
        const r = parseSessionJsonl(text, 'a.jsonl');
        expect(r.rejected).toEqual([]);
        expect(validateEvents(r.events)).toEqual([]);
        const expectedWarnings: string[] = [];
        for (const u of units) {
          const request = requestAt(r, u.requestLine);
          const hasCall = u.style === 'exact' || u.style === 'prefixed';
          expect(request.data.interaction).toBe(u.style === 'question' ? 'user_input' : u.style === 'turn' ? 'turn_approval' : 'tool_approval');
          expect(request.data.gatesOrder).toBe(hasCall ? u.toolLine : null);
          expect(request.data.resolved).toBe(u.answered);
          if (hasCall) expect(r.events[request.data.gatesOrder as number]?.kind).toBe('tool_call');
          if (u.style === 'missing-call') expectedWarnings.push(`request-without-tool-call@${u.requestLine + 1}`);
          if (!u.answered || u.outcomeLine === null) continue;
          const outcome = outcomeAt(r, u.outcomeLine);
          expect(outcome.data.requestOrder).toBe(u.requestLine);
          expect(outcome.data.gatesOrder).toBe(hasCall ? u.toolLine : null);
          if (u.style === 'question') {
            expect(outcome.data).toMatchObject({ decision: 'answered', optionKind: null });
          } else {
            expect(outcome.data.decision).toBe(APPROVAL_EXPECTED_DECISION[u.option]);
            expect(outcome.data.optionKind).toBe(APPROVAL_EXPECTED_KIND[u.option]);
          }
          if (u.style === 'missing-call') expectedWarnings.push(`outcome-without-tool-call@${u.outcomeLine + 1}`);
        }
        expect(warningList(r).sort()).toEqual(expectedWarnings.sort());
        return true;
      }),
    );
  });

  it('P-S10 [2.3] whatever the interleaving, a request gates the tool call of its own unit, and only that one', () => {
    fc.assert(
      fc.property(arbApprovalSession, ({ text, units }) => {
        const r = parseSessionJsonl(text, 'a.jsonl');
        const gatedCallIds = units.map((u) => {
          const request = requestAt(r, u.requestLine);
          const target = request.data.gatesOrder === null ? null : r.events[request.data.gatesOrder];
          return target?.kind === 'tool_call' ? target.data.toolCallId : null;
        });
        units.forEach((u, n) => {
          const hasCall = u.style === 'exact' || u.style === 'prefixed';
          expect(gatedCallIds[n]).toBe(hasCall ? `tool-${n}` : null);
        });
        return true;
      }),
    );
  });
});

describe('arbSessionText coverage after linking', () => {
  // Random text rarely lines up a request, its outcome, its tool call and a matching option. That whole chain is
  // covered exactly by the approval session generator (P-S9), so this checks only what random text reaches.
  it('[9.4] a fixed-seed sample reaches paired and unpaired requests and outcomes, gated requests, and every link warning', () => {
    const results = fc.sample(arbSessionText, { numRuns: 3000, seed: 20260104 }).map((text) => parseSessionJsonl(text, 'g.jsonl'));
    const events = results.flatMap((r) => r.events);
    const has = (pred: (e: Event) => boolean): boolean => events.some(pred);
    expect(has((e) => e.kind === 'permission_request' && e.data.resolved)).toBe(true);
    expect(has((e) => e.kind === 'permission_request' && !e.data.resolved)).toBe(true);
    expect(has((e) => e.kind === 'permission_request' && e.data.gatesOrder !== null)).toBe(true);
    expect(has((e) => e.kind === 'permission_outcome' && e.data.requestOrder !== null)).toBe(true);
    expect(has((e) => e.kind === 'permission_outcome' && e.data.requestOrder === null)).toBe(true);
    const codes = new Set(results.flatMap((r) => r.warnings.map((w) => w.code)));
    for (const code of ['request-without-tool-call', 'outcome-without-request', 'outcome-without-tool-call']) expect(codes.has(code as never), code).toBe(true);
  });
});

describe('approval session generator', () => {
  it('[9.4] a fixed-seed sample has every style, both orders, answered and unanswered units, and every option', () => {
    const sample = fc.sample(arbApprovalSession, { numRuns: 300, seed: 20260103 }).flatMap((s) => s.units);
    for (const style of ['exact', 'prefixed', 'missing-call', 'question', 'turn']) expect(sample.some((u) => u.style === style), style).toBe(true);
    expect(sample.some((u) => u.requestFirst && u.toolLine !== null && u.requestLine < u.toolLine)).toBe(true);
    expect(sample.some((u) => !u.requestFirst && u.toolLine !== null && u.requestLine > u.toolLine)).toBe(true);
    expect(sample.some((u) => u.answered)).toBe(true);
    expect(sample.some((u) => !u.answered)).toBe(true);
    for (const option of ['accept', 'always-accept', 'reject', 'always-reject']) expect(sample.some((u) => u.option === option), option).toBe(true);
    // The chain that random text rarely reaches: an answered tool approval whose tool call is present.
    expect(sample.some((u) => u.answered && (u.style === 'exact' || u.style === 'prefixed'))).toBe(true);
  });
});

describe('the basis of every outcome (10.8, 1.11)', () => {
  it('[1.11] every outcome that the session adapter produces from generated text has a basis in the union, and validates', async () => {
    const { DECIDER_BASES } = await import('../src/contract/event.js');
    fc.assert(
      fc.property(arbSessionText, (text) => {
        const r = parseSessionJsonl(text, 'g.jsonl');
        for (const e of r.events) {
          if (e.kind !== 'permission_outcome') continue;
          expect(DECIDER_BASES).toContain(e.data.deciderBasis);
          expect(e.data.deciderBasis === 'ide-option-selected').toBe(e.data.decider === 'user');
        }
        expect(validateEvents(r.events)).toEqual([]);
      }),
    );
  });
});
