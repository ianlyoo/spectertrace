// Tests for derived views over built sessions (task 9.3): P-9, P-12 (placement), P-17, P-19, P-20.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { LoadFormat } from '../src/core';
import { buildSession } from '../src/session/build';
import type { SessionModel } from '../src/session/build';
import { ACTOR_WORD, KIND_WORDS, describeItem, describeMarker, describeSource, markerText } from '../src/session/describe';
import { buildLinks } from '../src/session/links';
import type { Relation } from '../src/session/links';
import { timeText } from '../src/session/time';
import { arbLabel, arbSession } from './support/generators';
import type { ArbSessionValue } from './support/generators';

const NUM_RUNS = { numRuns: 150 };
const physical = (e: { unit: string; position: number }): number => (e.unit === 'line' ? e.position - 1 : e.position);

// Generated sessions plus Autopsy's synthetic fixture files, which have linked requests, outcomes and results.
const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
const manifest = JSON.parse(readFileSync(join(FIXTURES, 'manifest.json'), 'utf8')) as { file: string; format: LoadFormat }[];
const sampleSessions: SessionModel[] = manifest.flatMap((m) => {
  const r = buildSession({ text: readFileSync(join(FIXTURES, m.file), 'utf8'), label: m.file, choice: m.format, sample: null });
  return r.ok ? [r.session] : [];
});
const arbAnySession: fc.Arbitrary<SessionModel> = fc.oneof(
  { weight: 4, arbitrary: arbSession.map((v: ArbSessionValue) => v.session) },
  { weight: 1, arbitrary: fc.constantFrom(...sampleSessions) },
);

describe('derived: items and slots', () => {
  it('[4.1, 4.5, 6.15] P-9 items partition events, merged items carry their count, slots hold one marker per item', () => {
    fc.assert(
      fc.property(arbAnySession, (s) => {
        const orders = s.items.flatMap((i) => [...i.eventOrders]);
        expect(orders).toEqual(s.events.map((_, i) => i));
        s.items.forEach((item, idx) => {
          expect(item.eventOrders.length).toBeGreaterThan(0);
          const merged = (item as { merged?: boolean }).merged;
          expect(merged).toBe(item.kind === 'chunks' && item.eventOrders.length > 1);
          for (const o of item.eventOrders) expect(s.itemOfEvent[o]).toBe(idx);
          expect(s.firstEventOfItem[idx]).toBe(item.eventOrders[0]);
        });
        const markers = s.slots.flatMap((x) => (x.type === 'marker' ? [x.itemIndex] : []));
        expect(markers).toEqual(s.items.map((_, i) => i));
      }),
      NUM_RUNS,
    );
  });

  it('[5.6] P-12 placement: every gap lies after earlier items and before later items', () => {
    fc.assert(
      fc.property(arbAnySession, (s) => {
        const gaps = s.issues.filter((i) => i.type === 'rejected' || i.type === 'blank-lines');
        const slotOf = new Map<string, number>();
        s.slots.forEach((x, idx) => {
          if (x.type === 'gap') slotOf.set(x.issueKey, idx);
        });
        expect(slotOf.size).toBe(gaps.length);
        const markerSlot = s.slots.map((x, idx) => (x.type === 'marker' ? [x.itemIndex, idx] : null)).filter((x): x is number[] => x !== null);
        for (const g of gaps) {
          const at = slotOf.get(g.key);
          expect(at).toBeDefined();
          const p = physical(g.source);
          for (const [itemIndex, slotIndex] of markerSlot) {
            const orders = s.items[itemIndex!]!.eventOrders;
            const first = physical(s.events[orders[0]!]!.source);
            const last = physical(s.events[orders[orders.length - 1]!]!.source);
            if (last < p) expect(slotIndex!).toBeLessThan(at!);
            if (first > p) expect(slotIndex!).toBeGreaterThan(at!);
          }
        }
      }),
      NUM_RUNS,
    );
  });
});

describe('derived: links', () => {
  it('[6.7] P-17 link relations are symmetric, sorted and free of repeats', () => {
    fc.assert(
      fc.property(arbAnySession, (s) => {
        const links = buildLinks(s.events);
        for (const a of s.events) {
          const seenRelations = new Set<Relation>();
          for (const g of links.of(a.order)) {
            expect(seenRelations.has(g.relation)).toBe(false);
            seenRelations.add(g.relation);
            expect(g.orders).toEqual([...new Set(g.orders)].sort((x, y) => x - y));
            expect(g.orders).not.toContain(a.order);
            for (const b of g.orders) {
              // Symmetry holds except between an outcome and a tool result, which are linked only through the request or call.
              const other = s.events[b]!;
              if ([a.kind, other.kind].sort().join() === 'permission_outcome,tool_result') continue;
              const back = links.of(b).flatMap((x) => x.orders);
              expect(back).toContain(a.order);
            }
          }
        }
      }),
      NUM_RUNS,
    );
  });

  // The group names come from src/session/links.ts: a request or outcome lists its call as 'gated-call'; the call lists
  // the request as 'request' and the outcome as 'outcome'; an outcome lists its request as 'request' and the request lists
  // that outcome as 'outcome'.
  const has = (s: SessionModel, of: number, relation: Relation, order: number): boolean =>
    buildLinks(s.events).of(of).some((g) => g.relation === relation && g.orders.includes(order));

  function checkGateLinks(s: SessionModel): { requests: number; outcomes: number; paired: number } {
    const counts = { requests: 0, outcomes: 0, paired: 0 };
    for (const e of s.events) {
      if (e.kind === 'permission_request' && e.data.gatesOrder !== null && s.events[e.data.gatesOrder]?.kind === 'tool_call') {
        counts.requests++;
        expect(has(s, e.order, 'gated-call', e.data.gatesOrder)).toBe(true);
        expect(has(s, e.data.gatesOrder, 'request', e.order)).toBe(true);
      }
      if (e.kind === 'permission_outcome') {
        if (e.data.gatesOrder !== null && s.events[e.data.gatesOrder]?.kind === 'tool_call') {
          counts.outcomes++;
          expect(has(s, e.order, 'gated-call', e.data.gatesOrder)).toBe(true);
          expect(has(s, e.data.gatesOrder, 'outcome', e.order)).toBe(true);
        }
        if (e.data.requestOrder !== null && s.events[e.data.requestOrder]?.kind === 'permission_request') {
          counts.paired++;
          expect(has(s, e.order, 'request', e.data.requestOrder)).toBe(true);
          expect(has(s, e.data.requestOrder, 'outcome', e.order)).toBe(true);
        }
      }
    }
    return counts;
  }

  it('[6.7] P-17 a gated call lists its request as `request` and its outcome as `outcome`, and the other side lists the call as `gated-call`', () => {
    fc.assert(fc.property(arbAnySession, (s) => void checkGateLinks(s)), NUM_RUNS);
  });

  it('[6.7] the synthetic fixtures contain requests with a gated call, outcomes with a gated call, and request/outcome pairs, so P-17 cannot pass vacuously', () => {
    const total = { requests: 0, outcomes: 0, paired: 0 };
    for (const s of sampleSessions) {
      const c = checkGateLinks(s);
      total.requests += c.requests;
      total.outcomes += c.outcomes;
      total.paired += c.paired;
    }
    expect(total.requests).toBeGreaterThan(0);
    expect(total.outcomes).toBeGreaterThan(0);
    expect(total.paired).toBeGreaterThan(0);
  });
});

describe('derived: pointer text', () => {
  it('[1.4, 6.4] P-2 the pointer text holds the label and names the unit of the pointer', () => {
    fc.assert(
      fc.property(arbAnySession, arbLabel, (s, label) => {
        const pointers = [...s.events.map((e) => e.source), ...s.rejected.map((r) => r.source), ...s.issues.map((i) => i.source)];
        for (const p of pointers) {
          const text = describeSource({ ...p, label });
          expect(text.startsWith(`${label}, `)).toBe(true);
          if (p.unit === 'line') expect(text).toBe(`${label}, line ${p.position}`);
          else expect(text).toBe(`${label}, stream index ${p.position} (0-based)`);
        }
      }),
      NUM_RUNS,
    );
  });

  it('[1.4, 6.4] the pointer text built from a real session carries its own label', () => {
    for (const s of sampleSessions) {
      for (const e of s.events) {
        const text = describeSource(e.source);
        expect(text).toContain(s.label);
        expect(text).toContain(e.source.unit === 'line' ? ', line ' : ', stream index ');
      }
    }
  });
});

describe('derived: time and descriptions', () => {
  const ISO_DATE = /\d{4}-\d{2}-\d{2}/;

  it('[4.9] P-19 unknown time never shows a date; known time is ISO-8601 UTC', () => {
    fc.assert(
      fc.property(arbAnySession, (s) => {
        s.events.forEach((e, i) => {
          const text = timeText(e.time);
          const label = describeItem(e, { position: i + 1, total: s.events.length });
          if (e.time.known) expect(text).toBe(new Date(e.time.epochMs).toISOString());
          else {
            expect(text).toBe('time unknown');
            expect(text).not.toMatch(/\d/);
            expect(label).not.toMatch(ISO_DATE);
          }
        });
      }),
      NUM_RUNS,
    );
  });

  it('[4.2, 4.5, 4.7] P-20 the marker description has order, kind, actor, merged count iff merged, and open if unresolved', () => {
    fc.assert(
      fc.property(arbAnySession, (s) => {
        s.items.forEach((item, idx) => {
          const e = s.events[s.firstEventOfItem[idx]!]!;
          const merged = item.eventOrders.length > 1;
          const text = describeItem(e, { position: e.order + 1, total: s.events.length, ...(merged ? { mergedCount: item.eventOrders.length } : {}) });
          expect(text).toContain(`Event ${e.order + 1} of ${s.events.length}`);
          expect(text).toContain(KIND_WORDS[e.kind]);
          expect(text).toContain(ACTOR_WORD[e.actor]);
          if (merged) expect(text).toContain(`merged ${item.eventOrders.length} events`);
          else expect(text).not.toContain('merged');
          if (e.kind === 'permission_request' && !e.data.resolved) expect(text).toContain('no answer recorded');
          else expect(text).not.toContain('no answer recorded');
        });
      }),
      NUM_RUNS,
    );
  });

  it('[4.2, 4.5, 4.7] P-20 the visible marker text has order, kind, actor, `×n` iff merged and `open` iff unresolved', () => {
    fc.assert(
      fc.property(arbAnySession, (s) => {
        s.items.forEach((item, idx) => {
          const e = s.events[s.firstEventOfItem[idx]!]!;
          const n = item.eventOrders.length;
          const text = markerText(e, n);
          const parts = describeMarker(e, n);
          expect(text).toContain(`#${e.order}`);
          expect(text).toContain(parts.kind);
          expect(text).toContain(parts.actorLetter);
          expect(parts.actorWord).toBe(ACTOR_WORD[e.actor]);
          if (n > 1) expect(text).toContain(`×${n}`);
          else expect(text).not.toContain('×');
          const unresolved = e.kind === 'permission_request' && !e.data.resolved;
          expect(/\bopen\b/.test(text)).toBe(unresolved);
        });
      }),
      NUM_RUNS,
    );
  });

  it('[4.2, 4.5, 4.7] the fixtures hold merged items and unresolved requests, so P-20 is not vacuous', () => {
    const items = sampleSessions.flatMap((s) => s.items.map((item, idx) => ({ s, item, e: s.events[s.firstEventOfItem[idx]!]! })));
    expect(items.some((x) => x.item.eventOrders.length > 1)).toBe(true);
    expect(items.some((x) => x.e.kind === 'permission_request' && !x.e.data.resolved)).toBe(true);
  });
});
