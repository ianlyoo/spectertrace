// Tests for the drawer (task 15.2): one example per kind, decider fidelity, linked events, stepper, text-only rendering.
import { cleanup, screen, waitFor, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import { lineAt, loadLog } from '../src/core';
import type { EventKind } from '../src/core';
import { describeSource, explainEvent } from '../src/session/describe';
import { buildLabelIndex, shortLabel } from '../src/session/labels';
import { readFixture } from './support/fixture';
import { arbHostile, arbSession, buildOk } from './support/generators';
import { renderAt, renderLoaded } from './support/render';

afterEach(cleanup);

const SESSION = readFixture('session-tour.jsonl');
const ACP = readFixture('acp-tour.jsonl');
const drawer = () => document.querySelector<HTMLElement>('.drawer')!;
const heading = () => document.getElementById('drawer-heading')!;

describe('[3.14] the Session tour agrees with itself', () => {
  it('the read_file call and its result both read read_file in the Drawer, and the call lists the result as read_file', () => {
    const events = loadLog(SESSION, 'session-tour.jsonl').events;
    const result = events.findIndex((e) => e.kind === 'tool_result');
    const call = events.findIndex((e) => e.kind === 'tool_call');
    renderAt(SESSION, 'session-tour.jsonl', result);
    expect(drawer().textContent).toContain('read_file');
    expect(drawer().textContent).not.toContain('run_command');
    cleanup();
    renderAt(SESSION, 'session-tour.jsonl', call);
    expect(drawer().querySelector('.linked')!.textContent).toContain(`#${result} tool result: read_file`);
  });
});

describe('one example per event kind', () => {
  it('[6.1, 6.3, 6.4, 6.12] each event shows its heading, plain-words sentence, source pointer and exact raw line', () => {
    const seen = new Set<EventKind>();
    for (const [text, label] of [
      [SESSION, 'session-tour.jsonl'],
      [ACP, 'acp-tour.jsonl'],
    ] as const) {
      const events = loadLog(text, label).events;
      events.forEach((e, i) => {
        seen.add(e.kind);
        renderAt(text, label, i);
        expect(heading().textContent).toBe(`#${e.order} ${shortLabel(e, buildLabelIndex(events))}`);
        expect(heading().getAttribute('data-event-order')).toBe(String(e.order));
        expect(drawer().textContent).toContain(e.kind === 'unrecognized' ? 'This record is unrecognized' : explainEvent(e));
        expect(drawer().textContent).toContain(describeSource(e.source));
        expect(drawer().querySelector('section.raw pre')!.textContent).toBe(lineAt(text, e.source));
        if (e.kind === 'unrecognized') {
          expect(drawer().textContent).not.toContain('Actor');
          expect(drawer().querySelector('.facts')!.textContent).toContain(e.data.recordType);
        }
        cleanup();
      });
    }
    expect([...seen].sort()).toEqual(['hook_run', 'message', 'permission_outcome', 'permission_request', 'prompt', 'tool_call', 'tool_result', 'turn_boundary', 'unrecognized']);
  });

  it('[6.13, 6.18] right after a load the drawer shows the first event, and an empty log says how to select one', () => {
    renderLoaded(SESSION, 's.jsonl');
    expect(drawer().textContent).not.toContain('No event is selected.');
    expect(heading().getAttribute('data-event-order')).toBe('0');
    cleanup();
    renderLoaded('', 'empty.jsonl');
    expect(drawer().textContent).toContain('No event is selected.');
    expect(heading().getAttribute('data-event-order')).toBeNull();
  });

  it('[6.2] an ACP tool name shows its source as acp-title', () => {
    const events = loadLog(ACP, 'a.jsonl').events;
    const call = events.findIndex((e) => e.kind === 'tool_call');
    renderAt(ACP, 'a.jsonl', call);
    const details = drawer().querySelector<HTMLDetailsElement>('details.event-details')!;
    expect(details.open).toBe(false);
    expect(details.textContent).toContain('acp-title');
    expect(drawer().querySelector('.facts')!.textContent).not.toContain('name source:');
  });

  it('[6.4] the pointer text names the unit for both formats', () => {
    renderAt(SESSION, 'a.jsonl', 1);
    expect(drawer().textContent).toMatch(/a\.jsonl, line 2/);
    cleanup();
    renderAt(ACP, 'b.jsonl', 1);
    expect(drawer().textContent).toMatch(/b\.jsonl, stream index \d+ \(0-based\)/);
  });
});

describe('permissions', () => {
  const sessionEvents = loadLog(SESSION, 's.jsonl').events;
  const acpEvents = loadLog(ACP, 'a.jsonl').events;

  it('[6.9] an unresolved request says no answer was recorded', () => {
    const i = sessionEvents.findIndex((e) => e.kind === 'permission_request' && !e.data.resolved);
    renderAt(SESSION, 's.jsonl', i);
    expect(drawer().textContent).toContain('No answer was recorded.');
  });

  it('[6.11] a user_input request gates nothing and carries no warning styling', () => {
    const i = sessionEvents.findIndex((e) => e.kind === 'permission_request' && e.data.interaction === 'user_input');
    renderAt(SESSION, 's.jsonl', i);
    expect(drawer().textContent).toContain('This request gates no tool call.');
    expect(drawer().querySelector('.warning')).toBeNull();
  });

  it('[6.10] a Core warning for the outcome is shown', () => {
    const i = sessionEvents.findIndex((e) => e.kind === 'permission_outcome' && e.data.requestOrder === null);
    renderAt(SESSION, 's.jsonl', i);
    expect(drawer().querySelector('.warning')!.textContent).toContain('answers nothing');
  });

  it('[6.5, 6.6] an ACP outcome shows decider unknown with its basis and never suggests user or policy', () => {
    const i = acpEvents.findIndex((e) => e.kind === 'permission_outcome');
    renderAt(ACP, 'a.jsonl', i);
    const block = drawer().querySelector<HTMLElement>('.decider')!;
    expect(block.querySelector('strong')!.textContent).toBe('unknown');
    expect(block.textContent).toContain('acp-no-decider-field');
    expect(block.textContent).not.toMatch(/\b(user|policy)\b/i);
  });

  it('a cancelled headless outcome says nobody could answer, not policy or rejected', () => {
    const text = ACP.replace('"outcome":"selected","selectedOption":"accept"', '"outcome":"cancelled"');
    const events = loadLog(text, 'c.jsonl').events;
    const i = events.findIndex((e) => e.kind === 'permission_outcome');
    expect(events[i]!.kind === 'permission_outcome' && events[i]!.data.decision).toBe('cancelled');
    renderAt(text, 'c.jsonl', i);
    const t = drawer().textContent!;
    expect(t).toContain('nobody could answer');
    expect(t).toContain('acp-cancelled-no-responder');
    expect(t).not.toMatch(/polic|reject/i);
  });

  it('P-16 [6.5, 6.6, 13.7] the drawer decider equals the event decider, and an unknown one never reads as user or policy', () => {
    fc.assert(
      fc.property(arbSession, ({ session, text, label, choice }) => {
        const outcomes = session.events.filter((e) => e.kind === 'permission_outcome').slice(0, 3);
        for (const o of outcomes) {
          if (o.kind !== 'permission_outcome') continue;
          renderAt(text, label, o.order, choice);
          const block = drawer().querySelector<HTMLElement>('.decider')!;
          expect(block.querySelector('strong')!.textContent).toBe(o.data.decider);
          if (o.data.decider === 'unknown') expect(block.textContent).not.toMatch(/\b(user|policy)\b/i);
          cleanup();
        }
      }),
      { numRuns: 25 },
    );
  });

  it('[6.7, 6.8] a linked event button moves the cursor and focuses the drawer heading', async () => {
    const i = sessionEvents.findIndex((e) => e.kind === 'permission_request' && e.data.resolved && e.data.gatesOrder !== null);
    renderAt(SESSION, 's.jsonl', i);
    const gate = (sessionEvents[i] as { data: { gatesOrder: number } }).data.gatesOrder;
    await userEvent.click(within(drawer()).getByRole('button', { name: new RegExp(`^#${gate} tool call`) }));
    await waitFor(() => expect(heading().getAttribute('data-event-order')).toBe(String(gate)));
    expect(document.activeElement).toBe(heading());
    expect(document.querySelector('.marker.is-cursor')!.getAttribute('data-event-order')).toBe(String(gate));
  });
});

describe('merged text', () => {
  it('[4.5, 6.15] the stepper walks through every merged event and shows each source record', async () => {
    const { session } = buildOk(ACP, 'a.jsonl');
    const itemIndex = session.items.findIndex((it) => it.eventOrders.length > 1);
    const orders = session.items[itemIndex]!.eventOrders;
    renderAt(ACP, 'a.jsonl', orders[0]!);
    expect(drawer().textContent).toContain(`Part 1 of ${orders.length}`);
    const joined = orders.map((o) => (session.events[o]!.kind === 'message' ? (session.events[o] as { data: { text: string } }).data.text : '')).join('');
    expect(drawer().querySelector('.merged pre')!.textContent).toBe(joined);
    for (let k = 1; k < orders.length; k++) {
      await userEvent.click(screen.getByRole('button', { name: 'Next part' }));
      await waitFor(() => expect(heading().getAttribute('data-event-order')).toBe(String(orders[k])));
      expect(drawer().querySelector('section.raw pre')!.textContent).toBe(lineAt(ACP, session.events[orders[k]!]!.source));
      expect(drawer().textContent).toContain(`Part ${k + 1} of ${orders.length}`);
    }
    expect(document.querySelectorAll('.marker.is-cursor').length).toBe(1);
  });
});

describe('text only', () => {
  it('P-18 [6.14] hostile tool titles and questions in an ACP stream stay text', () => {
    const make = (v: string) => ACP.replace('"title":"Run Command"', () => `"title":${JSON.stringify(v)}`).replace('"question":"ls -la"', () => `"question":${JSON.stringify(v)}`);
    const events = loadLog(ACP, 'a.jsonl').events;
    const targets = events.map((e, i) => [e.kind, i] as const).filter(([k]) => k === 'tool_call' || k === 'permission_request').map(([, i]) => i);
    const shape = (text: string) =>
      targets.map((i) => {
        renderAt(text, 'h.jsonl', i);
        const n = drawer().querySelectorAll('*').length;
        cleanup();
        return n;
      });
    const benign = shape(make('x'));
    fc.assert(
      fc.property(arbHostile, (h) => {
        expect(shape(make(h))).toEqual(benign);
      }),
      // '$&' shrunk from a failure: String.replace read it as a pattern, so the test input was wrong, not the app.
      { numRuns: 30, examples: [['$&'], ['$&<script>alert(1)</script>']] },
    );
  });

  it('P-18 [6.14] hostile strings in any text field create no element and appear as text', () => {
    const line = (content: string) =>
      JSON.stringify({ id: '00000000-0000-4000-a000-000000000001', timestamp: '2026-02-01T09:00:01.000Z', payload: { type: 'user', content, documents: [], images: [] } }) + '\n';
    const count = (text: string) => {
      renderAt(text, 'h.jsonl', 0);
      const n = drawer().querySelectorAll('*').length;
      // The authored icons are the only svg elements; strip them so a svg made from hostile text would still show.
      const html = drawer().innerHTML.replace(/<svg class="icon[^>]*>[\s\S]*?<\/svg>/g, '');
      cleanup();
      return { n, html };
    };
    fc.assert(
      fc.property(arbHostile, (hostile) => {
        const benign = count(line('x'));
        const evil = count(line(hostile));
        expect(evil.n).toBe(benign.n);
        expect(drawer()).toBeDefined();
        expect(evil.html).not.toMatch(/<(script|img|svg|iframe|b|i|a)\b[^>]*>(?![^<]*<\/)/i);
      }),
      { numRuns: 40 },
    );
  });
});
