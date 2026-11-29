// Every sample the chooser lists (Core's and Autopsy's own) loads through the app's loader and is read in its own format.
import { describe, expect, it } from 'vitest';
import type { AppAction } from '../src/app/state';
import { createLoader } from '../src/load/loader';
import { sampleOptions } from '../src/load/options';

describe('every listed sample', () => {
  for (const option of sampleOptions()) {
    it(`${option.id} loads in its declared format, detected, with events`, async () => {
      const actions: AppAction[] = [];
      await createLoader({ dispatch: (a) => actions.push(a), nextPaint: () => Promise.resolve() }).start({ kind: 'sample', id: option.id });
      const loaded = actions.find((a) => a.type === 'sessionLoaded');
      if (loaded === undefined || loaded.type !== 'sessionLoaded') throw new Error(`${option.id} did not load: ${JSON.stringify(actions.map((a) => a.type))}`);
      expect(loaded.session.format).toBe(option.format);
      expect(loaded.session.formatBasis).not.toBe('fallback'); // no "matched neither format" notice
      // A sample that exists to show an unsupported schema has no events by design.
      if (loaded.session.unsupportedSchema === null) expect(loaded.session.events.length).toBeGreaterThan(0);
    });
  }
});
