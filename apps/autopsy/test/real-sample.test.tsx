// The real sample (replay-core task 49): lazy text through Core's `loadSampleText` (autopsy 3.11).
import { cleanup, screen, waitFor } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { bundledSamples } from '../src/core';
import type { AppAction } from '../src/app/state';
import { createLoader } from '../src/load/loader';
import { sampleOptions } from '../src/load/options';
import { ICON_PATHS } from '../src/components/Icon';
import { renderApp } from './support/render';

afterEach(cleanup);

const REAL_ID = 'real-t45-approval-log';
const heading = () => document.getElementById('summary-heading')!;
const core = bundledSamples.find((s) => s.id === REAL_ID)!;

describe('lazy Core sample', () => {
  it('[3.11] the option loads the real text, not the empty text of the Core item', async () => {
    expect(core.lazy).toBe(true);
    expect(core.text).toBe('');
    const option = sampleOptions().find((o) => o.id === REAL_ID)!;
    expect((await option.loadText()).length).toBeGreaterThan(1000);
  });

  it('[3.11] choosing it shows the loading state, then a session with no rejected record and one hook run', async () => {
    let release: () => void = () => {};
    const real = sampleOptions().find((o) => o.id === REAL_ID)!;
    const slow = { ...real, loadText: () => new Promise<string>((r) => (release = () => void real.loadText().then(r))) };
    renderApp({ samples: () => [slow] });
    await userEvent.selectOptions(screen.getByLabelText('Sample'), REAL_ID);
    await waitFor(() => expect(document.querySelector('.loading')!.textContent).toContain(core.fileLabel));
    release();
    await waitFor(() => expect(heading().textContent).toBe(core.fileLabel));
    expect(document.querySelector('.loading')).toBeNull();
    expect(document.querySelector('.counts')!.textContent).toContain('0 rejected');
    expect(document.querySelector('.note')).toBeNull();
  });

  it('[3.11] the loaded session has zero rejected records and one hook_run Event', async () => {
    const actions: AppAction[] = [];
    await createLoader({ dispatch: (a) => actions.push(a), nextPaint: () => Promise.resolve() }).start({ kind: 'sample', id: REAL_ID });
    const loaded = actions.find((a) => a.type === 'sessionLoaded');
    if (loaded === undefined || loaded.type !== 'sessionLoaded') throw new Error('not loaded');
    expect(loaded.session.rejected.length).toBe(0);
    expect(loaded.session.events.filter((e) => e.kind === 'hook_run').length).toBe(1);
  });

  it('[3.11] when the import fails, the read error state names the file and no session opens', async () => {
    const real = sampleOptions().find((o) => o.id === REAL_ID)!;
    const broken = { ...real, loadText: () => Promise.reject(new Error('chunk failed to load')) };
    renderApp({ samples: () => [broken] });
    await userEvent.selectOptions(screen.getByLabelText('Sample'), REAL_ID);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(core.fileLabel);
    expect(alert.textContent).not.toContain('chunk failed');
    expect(document.querySelector('.marker')).toBeNull();
  });
});

describe('the real sample as the second sample', () => {
  it('[3.12] it comes right after the Incident in the select and in the empty state, labelled "real, sanitized"', async () => {
    const options = sampleOptions();
    expect(options[0]!.id).toBe('incident-gitignore');
    expect(options[1]!.id).toBe(REAL_ID);
    expect(options[1]!.provenance).toBe('real, sanitized');
    expect(options[0]!.provenance).toBe('synthetic');
    renderApp();
    const texts = Array.from((screen.getByLabelText('Sample') as HTMLSelectElement).options).map((o) => o.textContent);
    expect(texts[2]).toBe(`${options[1]!.name} (real, sanitized)`);
    const first = screen.getByTestId('welcome').querySelector('.welcome-others li')!;
    expect(first.textContent).toBe(`${options[1]!.name} (real, sanitized)`);
  });

  it('[3.4, 10.12] the header says "real, sanitized", the callout says what happened, and the hook chip follows the result', async () => {
    renderApp();
    await userEvent.selectOptions(screen.getByLabelText('Sample'), REAL_ID);
    await waitFor(() => expect(heading().textContent).toBe(core.fileLabel));
    expect(document.querySelector('.provenance')!.textContent).toBe('real, sanitized');
    expect(document.querySelector('.moment-text')!.textContent).toBe(
      "The moment: Kiro writes approval-log.ts, and this repository's hook fires 48 ms later",
    );
    await userEvent.click(screen.getByRole('button', { name: 'Go to it' }));
    const cursor = document.querySelector('.marker.is-cursor')!;
    expect(cursor.querySelector('.marker-moment')).not.toBeNull();
    expect(cursor.querySelector('.marker-kind')!.textContent).toBe('write approval-log.ts');
    const markers = Array.from(document.querySelectorAll('.marker'));
    // The tool result (#43) sits between the call (#42) and the hook run (#44).
    expect(markers[markers.indexOf(cursor) + 1]!.classList.contains('tone-result')).toBe(true);
    const next = markers[markers.indexOf(cursor) + 2]!;
    expect(next.classList.contains('tone-hook')).toBe(true);
    expect(next.querySelector('.marker-kind')!.textContent).toBe('New adapter');
    expect(next.querySelector('svg path')!.getAttribute('d')).toBe(ICON_PATHS.hook[0]);
    await userEvent.click(next);
    const fields = new Map(Array.from(document.querySelectorAll('dt')).map((dt) => [dt.textContent, dt.nextElementSibling!.textContent]));
    expect(fields.get('Hook name')).toBe('New adapter: contract test, fixture, registration');
    expect(fields.get('Action type')).toBe('askAgent');
    expect(fields.get('Status')).toBe('completed');
  });
});
