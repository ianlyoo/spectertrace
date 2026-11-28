// Tests for loading (task 13.3). Entry paths, gates, loading state, format selector, drag state.
import { act, fireEvent, screen, waitFor, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import { bundledSamples } from '../src/core';
import { appReducer, initialState } from '../src/app/state';
import { createLoader } from '../src/load/loader';
import { sampleOptions } from '../src/load/options';
import { SAMPLES } from '../src/load/samples';
import { arbSessionText } from './support/generators';
import { readFixture } from './support/fixture';
import { dragEvent, dropFiles, fileOf, renderApp } from './support/render';
import { cleanup } from '@testing-library/preact';

afterEach(cleanup);

const TOUR = readFixture('session-tour.jsonl');
const incident = bundledSamples[0]!;
const fileInput = (): HTMLInputElement => document.querySelector('input[type=file]') as HTMLInputElement;
const heading = () => document.getElementById('summary-heading')!;
const chooseFile = (file: File) => userEvent.upload(fileInput(), file);

describe('loading', () => {
  it('[1.1, 1.4] a picked file loads and its name is the label', async () => {
    renderApp();
    await chooseFile(fileOf('tour.jsonl', TOUR));
    await waitFor(() => expect(heading().textContent).toBe('tour.jsonl'));
    await waitFor(() => expect(document.activeElement).toBe(heading()));
  });

  it('[1.8] three files dropped loads the first and says two were ignored', async () => {
    renderApp();
    act(() => dropFiles([fileOf('a.jsonl', TOUR), fileOf('b.jsonl', TOUR), fileOf('c.jsonl', TOUR)]));
    await waitFor(() => expect(heading().textContent).toBe('a.jsonl'));
    expect(document.querySelector('.notice')!.textContent).toContain('2 other files were ignored');
  });

  it('[1.9] a file that cannot be read names the file and keeps the previous session', async () => {
    renderApp();
    await chooseFile(fileOf('a.jsonl', TOUR));
    await waitFor(() => expect(heading().textContent).toBe('a.jsonl'));
    const bad = fileOf('bad.jsonl', '', undefined, () => Promise.reject(new Error('secret file content')));
    await chooseFile(bad);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('bad.jsonl');
    expect(alert.textContent).not.toContain('secret file content');
    expect(heading().textContent).toBe('a.jsonl');
    await waitFor(() => expect(document.activeElement).toBe(within(alert).getByText(/bad\.jsonl/)));
  });

  it('[1.10, 1.15] over the limit shows both sizes; Cancel keeps the previous session; Load anyway loads', async () => {
    renderApp({ limit: 1000 });
    await chooseFile(fileOf('a.jsonl', TOUR, 10));
    await waitFor(() => expect(heading().textContent).toBe('a.jsonl'));
    await chooseFile(fileOf('big.jsonl', TOUR, 5_000_000));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('5.0 MB');
    expect(alert.textContent).toContain('0.0 MB');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(heading().textContent).toBe('a.jsonl');
    await chooseFile(fileOf('big.jsonl', TOUR, 5_000_000));
    await userEvent.click(await screen.findByRole('button', { name: 'Load anyway' }));
    await waitFor(() => expect(heading().textContent).toBe('big.jsonl'));
  });

  it('[1.11] while a load is pending the loading state shows and the previous session stays visible', async () => {
    let release: () => void = () => {};
    let gate = false;
    renderApp({ nextPaint: () => (gate ? new Promise<void>((r) => (release = r)) : Promise.resolve()) });
    await chooseFile(fileOf('a.jsonl', TOUR));
    await waitFor(() => expect(heading().textContent).toBe('a.jsonl'));
    gate = true;
    await chooseFile(fileOf('b.jsonl', TOUR));
    await waitFor(() => expect(document.querySelector('.loading')!.textContent).toContain('b.jsonl'));
    expect(heading().textContent).toBe('a.jsonl');
    await act(async () => release());
    await waitFor(() => expect(heading().textContent).toBe('b.jsonl'));
    expect(document.querySelector('.loading')).toBeNull();
  });

  it('[1.6] the drop state turns on and off with nested drag events', () => {
    renderApp();
    const overlay = () => screen.queryByTestId('drop-overlay');
    act(() => dragEvent('dragenter'));
    act(() => dragEvent('dragenter', document.body));
    expect(overlay()).not.toBeNull();
    act(() => dragEvent('dragleave', document.body));
    expect(overlay()).not.toBeNull();
    act(() => dragEvent('dragleave'));
    expect(overlay()).toBeNull();
  });

  it('[1.14] unknown content falls back to Session JSONL and offers Try as ACP stream', async () => {
    renderApp();
    await chooseFile(fileOf('odd.txt', 'hello\nworld\n'));
    await waitFor(() => expect(heading().textContent).toBe('odd.txt'));
    await userEvent.click(await screen.findByRole('button', { name: 'Try as ACP stream' }));
    await waitFor(() => expect((screen.getByLabelText('Format') as HTMLSelectElement).value).toBe('acp-stream'));
  });

  it('[1.13] the Format selector rebuilds the open file without reading it again', async () => {
    renderApp();
    let reads = 0;
    const f = fileOf('a.jsonl', TOUR, undefined, () => {
      reads++;
      return Promise.resolve(TOUR);
    });
    await chooseFile(f);
    await waitFor(() => expect(heading().textContent).toBe('a.jsonl'));
    await userEvent.selectOptions(screen.getByLabelText('Format'), 'acp-stream');
    await waitFor(() => expect((screen.getByLabelText('Format') as HTMLSelectElement).value).toBe('acp-stream'));
    expect(reads).toBe(1);
    await userEvent.selectOptions(screen.getByLabelText('Format'), 'auto');
    await waitFor(() => expect((screen.getByLabelText('Format') as HTMLSelectElement).value).toBe('auto'));
  });

  it('[1.3, 3.3] the sample chooser lists Core samples first with name and provenance, then Autopsy samples', async () => {
    renderApp();
    const options = Array.from((screen.getByLabelText('Sample') as HTMLSelectElement).options).slice(1).map((o) => o.textContent);
    expect(options[0]).toBe(`${incident.title} (synthetic)`);
    expect(options.length).toBe(bundledSamples.length + SAMPLES.length);
    await userEvent.selectOptions(screen.getByLabelText('Sample'), incident.id);
    await waitFor(() => expect(heading().textContent).toBe(incident.fileLabel));
  });
});

describe('entry paths and controls', () => {
  it('P-6 [1.2, 1.12, 13.3] picking, dropping and sample choice with equal text and label give equal sessions', async () => {
    const run = async (start: (loader: ReturnType<typeof createLoader>) => Promise<void>) => {
      let state = initialState;
      const loader = createLoader({ dispatch: (a) => (state = appReducer(state, a)), nextPaint: () => Promise.resolve(), samples: () => [{ ...sampleOptions()[0]!, fileLabel: 'x.jsonl', loadText: () => Promise.resolve(text) }] });
      await start(loader);
      const { origin, sample, links, ...rest } = state.session!;
      void origin; void sample; void links;
      return { rest, cursor: state.timeline!.cursor };
    };
    let text = '';
    const results: Awaited<ReturnType<typeof run>>[] = [];
    await fc.assert(
      fc.asyncProperty(arbSessionText, async (t) => {
        text = t;
        const a = await run((l) => l.start({ kind: 'file', file: fileOf('x.jsonl', t) }));
        const b = await run((l) => l.start({ kind: 'file', file: fileOf('x.jsonl', t) }));
        const c = await run((l) => l.start({ kind: 'sample', id: sampleOptions()[0]!.id }));
        results.push(a);
        expect(b).toEqual(a);
        expect(c).toEqual(a);
      }),
      { numRuns: 20 },
    );
    expect(results.length).toBe(20);
  });

  it('P-22 [9.4, 11.4] the file picker, sample chooser and Format selector are present and enabled in every state', async () => {
    const present = () => {
      for (const el of [fileInput(), screen.getByLabelText('Sample'), screen.getByLabelText('Format')] as HTMLInputElement[]) {
        expect(el).toBeTruthy();
        expect(el.disabled).toBe(false);
      }
    };
    let release: () => void = () => {};
    let gate = false;
    renderApp({ limit: 1_000_000, nextPaint: () => (gate ? new Promise<void>((r) => (release = r)) : Promise.resolve()) });
    present();
    await chooseFile(fileOf('a.jsonl', TOUR));
    await waitFor(() => expect(heading().textContent).toBe('a.jsonl'));
    present();
    await chooseFile(fileOf('empty.jsonl', ''));
    await waitFor(() => expect(heading().textContent).toBe('empty.jsonl'));
    present();
    await chooseFile(fileOf('rej.jsonl', 'a\nb\n'));
    await waitFor(() => expect(heading().textContent).toBe('rej.jsonl'));
    present();
    await chooseFile(fileOf('big.jsonl', TOUR, 5_000_000));
    await screen.findByRole('alert');
    present();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    gate = true;
    await chooseFile(fileOf('slow.jsonl', TOUR));
    await waitFor(() => expect(document.querySelector('.loading')).not.toBeNull());
    present();
    await act(async () => release());
    const bad = fileOf('bad.jsonl', '', undefined, () => Promise.reject(new Error('x')));
    gate = false;
    await chooseFile(bad);
    await screen.findByRole('alert');
    present();
    fireEvent.click(document.body);
  });
});
