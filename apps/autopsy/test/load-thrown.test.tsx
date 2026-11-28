// [8.11] App level: a thrown adapter shows an error that names the file and keeps the previous session.
import { cleanup, screen, waitFor } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/core')>();
  return {
    ...actual,
    loadLog: (text: string, label: string, format?: Parameters<typeof actual.loadLog>[2]) => {
      if (text.includes('EXPLODE')) throw new SyntaxError('Unexpected token in "secret-looking content"');
      return actual.loadLog(text, label, format);
    },
  };
});

import { fileOf, renderApp } from './support/render';
import { readFixture } from './support/fixture';

afterEach(cleanup);

describe('thrown adapter', () => {
  it('[8.11] shows an error naming the file, never the exception text, and keeps the previous session', async () => {
    renderApp();
    const input = document.querySelector('input[type=file]') as HTMLInputElement;
    await userEvent.upload(input, fileOf('ok.jsonl', readFixture('session-tour.jsonl')));
    await waitFor(() => expect(document.getElementById('summary-heading')!.textContent).toBe('ok.jsonl'));
    await userEvent.upload(input, fileOf('boom.jsonl', 'EXPLODE'));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('boom.jsonl');
    expect(alert.textContent).not.toContain('secret-looking');
    expect(document.getElementById('summary-heading')!.textContent).toBe('ok.jsonl');
  });
});
