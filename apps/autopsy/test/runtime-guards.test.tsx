// Runtime guard test (task 19.1, 13.4): drive the app and assert zero calls to network, storage, cookie or console APIs.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/core')>();
  return {
    ...actual,
    loadLog: (text: string, label: string, format?: Parameters<typeof actual.loadLog>[2]) => {
      if (text.includes('EXPLODE')) throw new SyntaxError('boom');
      return actual.loadLog(text, label, format);
    },
  };
});

import { sampleOptions } from '../src/load/options';
import { readFixture } from './support/fixture';
import { installGuards } from './support/guards';
import type { Guards } from './support/guards';
import { dropFiles, fileOf, renderApp } from './support/render';

let guards: Guards;
beforeEach(() => {
  guards = installGuards();
});
afterEach(() => {
  cleanup();
  guards.restore();
});

const SESSION = readFixture('session-tour.jsonl');
const heading = () => document.getElementById('summary-heading')!;
const input = () => document.querySelector('input[type=file]') as HTMLInputElement;

describe('no network, storage or console use', () => {
  it('[2.2, 2.3, 2.6, 13.4] loading, navigating, rebuilding, failing and gating make no guarded call', async () => {
    renderApp({ limit: 1_000_000 });
    // every sample
    for (const o of sampleOptions()) {
      await userEvent.selectOptions(screen.getByLabelText('Sample'), o.id);
      await waitFor(() => expect(heading().textContent).toBe(o.fileLabel));
    }
    // pick, then drop
    await userEvent.upload(input(), fileOf('picked.jsonl', SESSION));
    await waitFor(() => expect(heading().textContent).toBe('picked.jsonl'));
    act(() => dropFiles([fileOf('dropped.jsonl', SESSION), fileOf('second.jsonl', SESSION)]));
    await waitFor(() => expect(heading().textContent).toBe('dropped.jsonl'));
    // rebuild with each format
    for (const f of ['acp-stream', 'session-jsonl', 'auto']) {
      await userEvent.selectOptions(screen.getByLabelText('Format'), f);
      await waitFor(() => expect((screen.getByLabelText('Format') as HTMLSelectElement).value).toBe(f));
    }
    // keyboard and pointer navigation, jumps, every kind of issue
    const box = screen.getByRole('listbox', { name: 'Timeline' });
    box.focus();
    await userEvent.keyboard('{ArrowRight}{ArrowRight}{End}{Home}{Enter}pPiI');
    fireEvent.pointerDown(box, { clientX: 100, pointerId: 1 });
    fireEvent.pointerMove(box, { clientX: 200, pointerId: 1 });
    fireEvent.pointerUp(box, { clientX: 200, pointerId: 1 });
    fireEvent.pointerMove(box, { clientX: 300, pointerId: 1 });
    for (const row of Array.from(document.querySelectorAll<HTMLElement>('#issues-heading ~ * .roving-row'))) await userEvent.click(row);
    for (const row of Array.from(document.querySelectorAll<HTMLElement>('#trail-heading ~ * .roving-row'))) await userEvent.click(row);
    // read error, oversize prompt, thrown adapter
    await userEvent.upload(input(), fileOf('bad.jsonl', '', undefined, () => Promise.reject(new Error('x'))));
    await screen.findByRole('alert');
    await userEvent.upload(input(), fileOf('big.jsonl', SESSION, 9_000_000));
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await userEvent.upload(input(), fileOf('boom.jsonl', 'EXPLODE'));
    await screen.findByRole('alert');
    expect(guards.calls).toEqual([]);
  });

  it('[2.5] unmounting leaves no markup, and no module under src/load or src/session holds mutable top-level state', () => {
    const { unmount, container } = renderApp();
    unmount();
    expect(container.innerHTML).toBe('');
    for (const dir of ['src/load', 'src/session']) {
      for (const f of readdirSync(join(process.cwd(), dir))) {
        const text = readFileSync(join(process.cwd(), dir, f), 'utf8');
        expect(text, `${dir}/${f}`).not.toMatch(/^(let|var) /m);
      }
    }
  });
});
