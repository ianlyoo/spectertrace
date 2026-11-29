// r3.1 (1.16): every Bundled sample, lazy or not, loads through Wards' own load path and is read in its own format.
import { describe, expect, it } from 'vitest';
import { bundledSamples } from '../../src/core';
import type { Event } from '../../src/core';
import { startLoad } from '../../src/load/start';

describe('every bundled sample', () => {
  for (const sample of bundledSamples) {
    it(`[1.16] ${sample.id} loads in its manifest format with no fallback, and has recorded requests`, async () => {
      const outcome = await startLoad(sample, null, { allowLarge: false });
      expect(outcome.status).toBe('loaded');
      if (outcome.status !== 'loaded') return;
      const { session } = outcome;
      expect(session.format).toBe(sample.format);
      expect(session.fellBack).toBe(false); // the page's "matched neither format" notice shows exactly when this is true
      expect(session.events.length).toBeGreaterThan(0);
      // A Recorded request is one recorded tool call.
      const calls = session.events.filter((e: Event) => e.kind === 'tool_call').length;
      expect(calls).toBeGreaterThan(0);
    });
  }
});
