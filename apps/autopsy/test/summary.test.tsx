// Tests for the summary, empty states and error boundary (task 17.2).
import { cleanup, screen, waitFor } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from '../src/components/ErrorBoundary';
import { render } from '@testing-library/preact';
import { bundledSamples } from '../src/core';
import { SAMPLES } from '../src/load/samples';
import { optionText, sampleOptions } from '../src/load/options';
import { readFixture } from './support/fixture';
import { fileOf, renderApp, renderLoaded } from './support/render';

afterEach(cleanup);

const summary = () => document.getElementById('summary')!;
const heading = () => document.getElementById('summary-heading')!;
const SESSION = readFixture('session-tour.jsonl');
const ALLOWED = ['synthetic', 'sanitized from a real Kiro session'];
const fileInput = (): HTMLInputElement => document.querySelector('input[type=file]') as HTMLInputElement;

describe('provenance', () => {
  it('P-21 [3.3, 3.4, 3.5] the chooser row and header show exactly one allowed label for samples and none for picked files', async () => {
    const options = sampleOptions();
    expect(options.length).toBe(bundledSamples.length + SAMPLES.length);
    for (const o of options) {
      expect(ALLOWED).toContain(o.provenance);
      expect(optionText(o)).toBe(`${o.name} (${o.provenance})`);
    }
    for (const o of options) {
      renderApp();
      await userEvent.selectOptions(screen.getByLabelText('Sample'), o.id);
      await waitFor(() => expect(heading().textContent).toBe(o.fileLabel));
      const badges = summary().querySelectorAll('.provenance');
      expect(badges.length).toBe(1);
      expect(badges[0]!.textContent).toBe(o.provenance);
      cleanup();
    }
    renderApp();
    await userEvent.upload(fileInput(), fileOf('mine.jsonl', SESSION));
    await waitFor(() => expect(heading().textContent).toBe('mine.jsonl'));
    expect(summary().querySelector('.provenance')).toBeNull();
    expect(summary().textContent).not.toMatch(/synthetic|sanitized/);
    renderLoaded(SESSION);
    expect(document.querySelectorAll('.provenance').length).toBe(0);
  });
});

describe('summary', () => {
  it('[8.1, 8.7] the five counts are shown, zeros included, with the format and its basis', () => {
    renderLoaded(SESSION.split('\n')[0]! + '\n', 'one.jsonl');
    expect(summary().textContent).toContain('1 events, 0 rejected, 0 unrecognized, 0 warnings, 0 blank lines');
    expect(summary().textContent).toContain('Format: Session JSONL (detected)');
  });

  it('[8.9] an incomplete run and a recorded error are shown', async () => {
    for (const [file, expected] of [
      ['acp-incomplete.jsonl', 'Run status: incomplete'],
      ['acp-run-error.jsonl', 'Run status: error. Recorded error: '],
    ] as const) {
      renderLoaded(readFixture(file), file);
      expect(summary().textContent).toContain(expected);
      cleanup();
    }
    renderLoaded(readFixture('acp-tour.jsonl'), 'ok.jsonl');
    expect(summary().textContent).not.toContain('Run status');
  });

  it('[8.10] an unsupported schema shows the value found and says no events were produced', () => {
    renderLoaded(readFixture('acp-unsupported-schema.jsonl'), 'u.jsonl');
    expect(summary().textContent).toContain('Unsupported ACP payload schema: found ');
    expect(summary().textContent).toContain('No events were produced for that run.');
  });

  it('[8.13] a session log with no hook runs shows the quiet note; an ACP stream with hooks does not', () => {
    renderLoaded(SESSION, 's.jsonl');
    expect(summary().textContent).toContain('may not record hook runs');
    cleanup();
    renderLoaded(readFixture('acp-tour.jsonl'), 'a.jsonl');
    expect(summary().textContent).not.toContain('may not record hook runs');
  });

  it('[1.14] a fallback read names the assumption', () => {
    renderLoaded('hello\nworld\n', 'odd.txt');
    expect(summary().textContent).toContain('Session JSONL (assumed, content not recognized)');
  });
});

describe('empty states', () => {
  const timeline = () => document.querySelector<HTMLElement>('.timeline-region')!;
  it('[9.2] an empty file and a whitespace-only file say so and list nothing as events', () => {
    renderLoaded('', 'e.jsonl');
    expect(timeline().textContent).toContain('The file is empty');
    expect(document.querySelector('.marker')).toBeNull();
    cleanup();
    renderLoaded('\n  \n\n', 'w.jsonl');
    expect(timeline().textContent).toContain('only blank lines');
    expect(summary().textContent).toContain('0 events');
  });

  it('[9.1] zero events with counts says so', () => {
    renderLoaded('{"hello":"world"}\n', 'z.jsonl');
    expect(timeline().textContent).toMatch(/no events|No line could be read/);
  });

  it('[9.3] an all-rejected file offers a retry with the other format', async () => {
    renderApp();
    await userEvent.upload(fileInput(), fileOf('r.jsonl', 'a\nb\nc\n'));
    await waitFor(() => expect(heading().textContent).toBe('r.jsonl'));
    expect(timeline().textContent).toContain('No line could be read as an event in the Session JSONL format');
    await userEvent.click(screen.getByRole('button', { name: 'Try as ACP stream' }));
    await waitFor(() => expect((screen.getByLabelText('Format') as HTMLSelectElement).value).toBe('acp-stream'));
  });
});

describe('error boundary', () => {
  it('[9.4] a throwing view shows fixed text and the load controls stay', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const Boom = () => {
      throw new Error('secret exception text');
    };
    render(
      <div>
        <button type="button">Load</button>
        <ErrorBoundary resetKey={1}>
          <Boom />
        </ErrorBoundary>
      </div>,
    );
    quiet.mockRestore();
    expect(screen.getByRole('alert').textContent).toContain('could not be displayed');
    expect(document.body.textContent).not.toContain('secret exception text');
    expect(screen.getByRole('button', { name: 'Load' })).toBeTruthy();
  });
});
