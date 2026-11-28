import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { bundledSamples } from '../../src/core';
import { startLoad } from '../../src/load/start';
import type { LoadOutcome } from '../../src/load/start';
import { ACP_CALLS, acpLog, sessionLog } from '../support/logs';

const file = (text: string, name: string): File => new File([text], name);
const gate = { allowLarge: false };
const loaded = (o: LoadOutcome) => {
  expect(o.status).toBe('loaded');
  return (o as Extract<LoadOutcome, { status: 'loaded' }>).session;
};

describe('startLoad', () => {
  it('P-W11 [1.4, 1.12] equal text and label give equal sessions, whether a file or a sample carries them', async () => {
    const incident = bundledSamples[0]!;
    const fromSample = loaded(await startLoad(incident, null, gate));
    const fromFile = loaded(await startLoad(file(incident.text, incident.fileLabel), null, gate));
    expect(fromFile).toEqual({ ...fromSample, sampleId: null });
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(acpLog(ACP_CALLS), sessionLog(), 'not a log\n', ''), fc.constantFrom('a.jsonl', 'b.log'), async (text, name) => {
        const a = loaded(await startLoad(file(text, name), null, gate));
        const b = loaded(await startLoad(file(text, name), null, gate));
        expect(a).toEqual(b);
      }),
      { numRuns: 12 },
    );
  });

  it('[1.4] the format override reaches loadLog unchanged', async () => {
    const text = acpLog(ACP_CALLS);
    const auto = loaded(await startLoad(file(text, 'run.jsonl'), null, gate));
    expect(auto.format).toBe('acp-stream');
    expect(auto.fellBack).toBe(false);
    const forced = loaded(await startLoad(file(text, 'run.jsonl'), 'session-jsonl', gate));
    expect(forced.format).toBe('session-jsonl');
    expect(forced.fellBack).toBe(false);
    expect(forced.counts.rejected).toBeGreaterThan(0);
  });

  it('[1.5] the label is the file name, or the sample\'s file label', async () => {
    expect(loaded(await startLoad(file(sessionLog(), 'my-run.jsonl'), null, gate)).label).toBe('my-run.jsonl');
    const incident = bundledSamples[0]!;
    const s = loaded(await startLoad(incident, null, gate));
    expect(s.label).toBe(incident.fileLabel);
    expect(s.sampleId).toBe(incident.id);
    expect(s.events.every((e) => e.source.label === incident.fileLabel)).toBe(true);
  });

  it('[1.6] text of neither format loads as Session JSONL with fellBack and a rejected count', async () => {
    const s = loaded(await startLoad(file('hello\nworld\n', 'notes.txt'), null, gate));
    expect(s.format).toBe('session-jsonl');
    expect(s.fellBack).toBe(true);
    expect(s.counts.rejected).toBe(2);
    expect(s.events).toEqual([]);
  });

  it('[1.7] a session keeps the decisions of the run, the counts and no text', async () => {
    const s = loaded(await startLoad(file(sessionLog(), 's.jsonl'), null, gate));
    expect(s.decisions.length).toBeGreaterThan(0);
    expect(s.counts.recordsRead).toBe(3);
    expect(JSON.stringify(Object.keys(s))).not.toContain('text');
  });

  it('[1.10] a file whose text() rejects is named, and nothing else is returned', async () => {
    const broken = file('x', 'broken.jsonl');
    vi.spyOn(broken, 'text').mockRejectedValue(new Error('disk gone'));
    expect(await startLoad(broken, null, gate)).toEqual({ status: 'failed', file: 'broken.jsonl', message: 'disk gone' });
    const odd = file('x', 'odd.jsonl');
    vi.spyOn(odd, 'text').mockRejectedValue('not an error');
    expect(await startLoad(odd, null, gate)).toMatchObject({ status: 'failed', file: 'odd.jsonl', message: 'the file could not be read' });
  });

  it('[1.11] a file over the limit is not read until the gate is lifted', async () => {
    const big = file('x'.repeat(50), 'big.jsonl');
    const read = vi.spyOn(big, 'text');
    expect(await startLoad(big, null, { allowLarge: false, limit: 10 })).toEqual({ status: 'oversize', file: 'big.jsonl', size: 50, limit: 10 });
    expect(read).not.toHaveBeenCalled();
    expect(loaded(await startLoad(big, null, { allowLarge: true, limit: 10 })).label).toBe('big.jsonl');
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('[1.12] truncated and garbage text never throws and returns a session', async () => {
    const full = acpLog(ACP_CALLS);
    await fc.assert(
      fc.asyncProperty(fc.oneof(fc.string({ maxLength: 300 }), fc.integer({ min: 0, max: full.length }).map((n) => full.slice(0, n))), fc.constantFrom(null, 'acp-stream' as const, 'session-jsonl' as const), async (text, override) => {
        const outcome = await startLoad(file(text, 'x.jsonl'), override, gate);
        expect(outcome.status).toBe('loaded');
      }),
      { numRuns: 60 },
    );
  });
});
