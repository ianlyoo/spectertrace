import { describe, expect, it } from 'vitest';
import { DECIDER_EXPLANATION, describeDecider } from '../src/session/deciders';
import {
  ACTOR_LETTER,
  ACTOR_WORD,
  KIND_LABEL,
  KIND_SHAPE,
  KIND_WORDS,
  describeItem,
  describeMarker,
  describeSource,
  markerText,
  describeNameSource,
  describeToolName,
  explainEvent,
  kindLabelOf,
} from '../src/session/describe';
import { buildLinks } from '../src/session/links';
import type { DeciderBasis, Event, EventKind } from '../src/core';

const KINDS: EventKind[] = [
  'prompt', 'message', 'tool_call', 'tool_result', 'permission_request', 'permission_outcome',
  'hook_run', 'usage', 'turn_boundary', 'unrecognized',
];
const BASES: DeciderBasis[] = ['ide-option-selected', 'no-selection-recorded', 'acp-no-decider-field', 'acp-cancelled-no-responder', 'approval-no-answer', 'approval-reviewer-recorded'];

const base = (order: number) => ({
  order,
  time: { known: false },
  source: { label: 'f.jsonl', unit: 'line', position: order + 1 },
  origin: 'session-jsonl',
  raw: {},
});
const tool = (name: string, nameSource = 'ide-tool-name') => ({ name, nameSource });

function sample(kind: EventKind, order = 0): Event {
  const b = base(order);
  const data: Record<EventKind, object> = {
    prompt: { text: 'hi' },
    message: { text: 'x', channel: 'say', partial: false, turnId: null },
    tool_call: { toolCallId: 'c1', tool: tool('read_file'), args: null, phase: 'start', status: null, toolKind: null, updates: [] },
    tool_result: { toolCallId: 'c1', tool: tool('read_file'), args: null, success: true, status: null },
    permission_request: {
      interaction: 'tool_approval', askId: null, toolCallId: 'c1', modelToolUseId: null, consentRound: null, question: null,
      tool: tool('read_file'), args: null, options: [], gatesOrder: null, resolved: false, trigger: null,
    },
    permission_outcome: {
      decision: 'accept', selectedOption: null, optionKind: null, appliesTo: null, decider: 'user',
      deciderBasis: 'ide-option-selected', requestOrder: null, gatesOrder: null, askId: null, toolCallId: null,
      modelToolUseId: null, consentRound: null,
    },
    hook_run: { hookName: 'lint', status: null, actionType: null, hookId: null, operationId: null },
    usage: { category: 'turn', values: {} },
    turn_boundary: { boundary: 'turn_start', stopReason: null, status: null, error: null, executionId: null, turnId: null },
    unrecognized: { recordType: 'sub_agent_start' },
  };
  const actor = kind === 'unrecognized' ? 'unknown' : 'agent';
  return { ...b, kind, actor, data: data[kind] } as unknown as Event;
}

describe('describe tables', () => {
  it('[4.3] tables are total and non-empty, shapes are distinct', () => {
    for (const table of [KIND_LABEL, KIND_SHAPE, KIND_WORDS]) {
      expect(Object.keys(table).sort()).toEqual([...KINDS].sort());
      for (const k of KINDS) expect(table[k].length).toBeGreaterThan(0);
    }
    expect(new Set(Object.values(KIND_SHAPE)).size).toBe(KINDS.length);
    expect(new Set(Object.values(KIND_LABEL)).size).toBe(KINDS.length);
    for (const a of ['user', 'agent', 'hook', 'policy', 'unknown'] as const) {
      expect(ACTOR_LETTER[a].length).toBe(1);
      expect(ACTOR_WORD[a].length).toBeGreaterThan(0);
    }
  });

  it('[4.2] a reasoning message is labelled think', () => {
    const m = sample('message') as Event & { data: { channel: string } };
    expect(kindLabelOf(m)).toBe('say');
    expect(kindLabelOf({ ...m, data: { ...m.data, channel: 'reasoning' } } as unknown as Event)).toBe('think');
  });

  it('[6.1] explainEvent gives a sentence for every kind', () => {
    for (const k of KINDS) expect(explainEvent(sample(k)).length).toBeGreaterThan(10);
    expect(explainEvent(sample('tool_call'))).toBe('The agent called read_file.');
  });

  it('[6.2, 6.19] the name is the name alone, and the name source has its own text', () => {
    expect(describeToolName(tool('Read file', 'acp-title') as never)).toBe('Read file');
    expect(describeNameSource(tool('Read file', 'acp-title') as never)).toBe('acp-title');
    expect(describeNameSource(null)).toContain('no tool name');
    expect(describeToolName(null)).toContain('no tool name');
  });

  it('[4.2] describeItem names position, kind, actor and extras', () => {
    expect(describeItem(sample('tool_call', 11), { position: 12, total: 340 })).toBe(
      'Event 12 of 340, tool call by agent, read_file',
    );
    const s = describeItem(sample('permission_request'), { position: 1, total: 2, mergedCount: 3, issueCount: 2 });
    expect(s).toContain('no answer recorded');
    expect(s).toContain('merged 3 events');
    expect(s).toContain('followed by 2 issue entries');
  });
});

describe('cancelled outcome (headless, nobody could answer)', () => {
  const cancelled = (): Event => {
    const e = sample('permission_outcome', 4) as Event & { data: Record<string, unknown> };
    return { ...e, actor: 'policy', data: { ...e.data, decision: 'cancelled', decider: 'unknown', deciderBasis: 'acp-cancelled-no-responder' } } as Event;
  };
  it('says nobody could answer and never names policy or rejection', () => {
    const e = cancelled();
    const texts = [explainEvent(e), describeItem(e, { position: 5, total: 9 }), markerText(e, 1), DECIDER_EXPLANATION['acp-cancelled-no-responder'], describeDecider('unknown', 'acp-cancelled-no-responder')];
    expect(texts[0]).toContain('nobody could answer');
    expect(DECIDER_EXPLANATION['acp-cancelled-no-responder']).toContain('Nobody could answer');
    for (const t of texts) expect(t).not.toMatch(/polic|reject/i);
  });
});

describe('shared pointer and marker text', () => {
  it('[6.4] describeSource names the unit', () => {
    expect(describeSource({ label: 'file.jsonl', unit: 'line', position: 12 })).toBe('file.jsonl, line 12');
    expect(describeSource({ label: 'file.jsonl', unit: 'stream-index', position: 11 })).toBe('file.jsonl, stream index 11 (0-based)');
  });
  it('[4.2, 4.5, 4.7] markerText has order, kind, actor, ×n iff merged and open iff unresolved', () => {
    expect(markerText(sample('tool_call', 12), 1)).toBe('#12 call A');
    expect(markerText(sample('message', 3), 17)).toBe('#3 ×17 say A');
    expect(markerText(sample('permission_request', 5), 1)).toBe('#5 ask A open');
    const m = describeMarker(sample('unrecognized', 2), 1);
    expect(m).toMatchObject({ merged: null, open: false, actorLetter: '?', actorWord: 'unknown' });
  });
});
describe('deciders', () => {
  it('[6.5] every basis has a non-empty sentence', () => {
    expect(Object.keys(DECIDER_EXPLANATION).sort()).toEqual([...BASES].sort());
    for (const b of BASES) expect(DECIDER_EXPLANATION[b].trim().length).toBeGreaterThan(10);
  });

  it('[6.6] an unknown decider never suggests user or policy', () => {
    for (const b of BASES.filter((x) => x !== 'ide-option-selected')) {
      const text = describeDecider('unknown', b);
      expect(text.startsWith('unknown')).toBe(true);
      expect(text).not.toMatch(/\b(user|policy)\b/i);
    }
  });
});

describe('links', () => {
  // 0 call, 1 request gating 0, 2 outcome of 1 gating 0, 3 result of c1, 4 unrelated call, 5 result of c1 again
  function session(): Event[] {
    const call = sample('tool_call', 0);
    const req = sample('permission_request', 1) as Event & { data: Record<string, unknown> };
    const out = sample('permission_outcome', 2) as Event & { data: Record<string, unknown> };
    const res = sample('tool_result', 3);
    const other = { ...sample('tool_call', 4), data: { ...(sample('tool_call').data as object), toolCallId: 'c2' } } as Event;
    const res2 = sample('tool_result', 5);
    return [
      call,
      { ...req, data: { ...req.data, gatesOrder: 0 } } as Event,
      { ...out, data: { ...out.data, requestOrder: 1, gatesOrder: 0 } } as Event,
      res,
      other,
      res2,
    ];
  }

  it('[6.7] lists relations as the design says', () => {
    const links = buildLinks(session());
    expect(links.of(1)).toEqual([
      { relation: 'gated-call', orders: [0] },
      { relation: 'outcome', orders: [2] },
      { relation: 'result', orders: [3, 5] },
    ]);
    expect(links.of(2)).toEqual([
      { relation: 'gated-call', orders: [0] },
      { relation: 'request', orders: [1] },
    ]);
    expect(links.of(0)).toEqual([
      { relation: 'request', orders: [1] },
      { relation: 'outcome', orders: [2] },
      { relation: 'result', orders: [3, 5] },
    ]);
    expect(links.of(4)).toEqual([]);
    expect(links.of(99)).toEqual([]);
  });

  it('[6.7] links are symmetric (except outcome to result) and sorted by order', () => {
    const events = session();
    const links = buildLinks(events);
    for (const e of events) {
      for (const g of links.of(e.order)) {
        expect([...g.orders]).toEqual([...g.orders].sort((a, b) => a - b));
        for (const o of g.orders) {
          const target = events[o]!;
          const pair = new Set([e.kind, target.kind]);
          if (pair.has('permission_outcome') && pair.has('tool_result')) continue;
          expect(links.of(o).some((x) => x.orders.includes(e.order))).toBe(true);
        }
      }
    }
  });
});
