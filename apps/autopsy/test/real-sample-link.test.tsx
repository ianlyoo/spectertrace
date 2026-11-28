// The deep link to the real sample's Moment (autopsy 10.12, 12.7).
import { cleanup, render, waitFor } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../src/app/App';
import { bundledSamples } from '../src/core';
import { createLoader } from '../src/load/loader';

afterEach(cleanup);

const core = bundledSamples.find((s) => s.id === 'real-t45-approval-log')!;

describe('deep link to the real sample', () => {
  it('[10.12] ?sample=<id>&event=<fs_write call id> opens it with the cursor on the moment', async () => {
    render(<App search={`?sample=${core.id}&event=${core.moment.toolCallId}`} makeLoader={(dispatch) => createLoader({ dispatch, nextPaint: () => Promise.resolve() })} />);
    await waitFor(() => expect(document.getElementById('summary-heading')!.textContent).toBe(core.fileLabel));
    await waitFor(() => expect(document.querySelector('.marker.is-cursor .marker-moment')).not.toBeNull());
    expect(document.querySelector('.marker.is-cursor .marker-kind')!.textContent).toBe('write approval-log.ts');
    expect(document.getElementById('drawer-heading')!.textContent).toContain('write approval-log.ts');
  });
});
