import { cleanup, render, screen, waitFor, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/app/App';
import { bundledSamples } from '../../src/core';
import { ACP_CALLS, acpLog, sessionLog } from '../support/logs';

afterEach(cleanup);

const incident = bundledSamples[0]!;
const pick = (name: string, text: string): File => new File([text], name);
const upload = async (file: File): Promise<void> => userEvent.upload(screen.getByLabelText('Log file'), file);
const sessionLine = (): HTMLElement => document.getElementById('session-line') as HTMLElement;

describe('App loading', () => {
  it('[1.3, 1.5] choosing the sample loads it through the same function as a file, under its file label', async () => {
    render(<App />);
    await userEvent.click(screen.getByRole('button', { name: 'Load the Incident' }));
    await waitFor(() => expect(sessionLine()).not.toBeNull());
    expect(sessionLine().textContent).toContain(incident.fileLabel);
    expect(sessionLine().textContent).toContain('format used ACP stream');
    expect(sessionLine().textContent).toContain('synthetic');
    // The same text under the same name, picked as a file, gives the same line (without the provenance).
    cleanup();
    render(<App />);
    await upload(pick(incident.fileLabel, incident.text));
    await waitFor(() => expect(sessionLine()).not.toBeNull());
    expect(sessionLine().textContent).toContain('rejected records 0 unrecognized events 0');
  });

  it('[1.14] choosing a sample fills the root field from the sample; a picked file empties it', async () => {
    render(<App />);
    // The field belongs to the open log: it appears with the file bar, and a new file empties it.
    expect(screen.queryByLabelText('Workspace root of the recorded run')).toBeNull();
    await upload(pick('a.jsonl', acpLog(ACP_CALLS)));
    await waitFor(() => expect(sessionLine()).not.toBeNull());
    const field = screen.getByLabelText('Workspace root of the recorded run') as HTMLInputElement;
    expect(field.value).toBe('');
    await userEvent.type(field, '/typed');
    await upload(pick('c.jsonl', acpLog(ACP_CALLS)));
    await waitFor(() => expect(sessionLine().textContent).toContain('c.jsonl'));
    expect(field.value).toBe('');
    await userEvent.click(screen.getByRole('button', { name: 'Load the Incident' }));
    await waitFor(() => expect(field.value).toBe(incident.workspaceRoot));
    await upload(pick('b.jsonl', sessionLog()));
    await waitFor(() => expect(sessionLine().textContent).toContain('b.jsonl'));
    expect(field.value).toBe('');
  });

  it('[1.8, 10.1] a load moves focus to the session line', async () => {
    render(<App />);
    await upload(pick('a.jsonl', acpLog(ACP_CALLS)));
    await waitFor(() => expect(document.activeElement).toBe(sessionLine()));
  });

  it('[1.10] a read failure names the file, focuses the notice and keeps the open session', async () => {
    render(<App />);
    await upload(pick('good.jsonl', acpLog(ACP_CALLS)));
    await waitFor(() => expect(sessionLine().textContent).toContain('good.jsonl'));
    const bad = pick('bad.jsonl', 'x');
    vi.spyOn(bad, 'text').mockRejectedValue(new Error('read error'));
    await upload(bad);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('bad.jsonl');
    expect(alert.textContent).toContain('read error');
    await waitFor(() => expect(document.activeElement).toBe(alert));
    expect(sessionLine().textContent).toContain('good.jsonl');
  });

  it('[1.11] a file over the limit asks first; Cancel keeps the old log, Load anyway loads', async () => {
    render(<App />);
    await upload(pick('good.jsonl', acpLog(ACP_CALLS)));
    await waitFor(() => expect(sessionLine().textContent).toContain('good.jsonl'));
    const big = pick('big.jsonl', acpLog(ACP_CALLS));
    Object.defineProperty(big, 'size', { value: 60_000_000 });
    const read = vi.spyOn(big, 'text');
    await upload(big);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('60.0 MB');
    expect(read).not.toHaveBeenCalled();
    await userEvent.click(within(alert).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(sessionLine().textContent).toContain('good.jsonl');
    await upload(big);
    await userEvent.click(within(await screen.findByRole('alert')).getByRole('button', { name: 'Load anyway' }));
    await waitFor(() => expect(sessionLine().textContent).toContain('big.jsonl'));
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('[1.6] text of neither format falls back, shows the rejected count, and Retry reads the same file as an ACP stream', async () => {
    render(<App />);
    await upload(pick('odd.txt', 'hello\nworld\n'));
    await waitFor(() => expect(sessionLine().textContent).toContain('format used Session JSONL'));
    expect(sessionLine().textContent).toContain('2 rejected records');
    await userEvent.click(screen.getByRole('button', { name: /Retry as ACP stream/ }));
    await waitFor(() => expect(sessionLine().textContent).toContain('format used ACP stream'));
    expect((screen.getByLabelText('Format') as HTMLSelectElement).value).toBe('acp-stream');
    expect(screen.queryByRole('button', { name: /Retry as ACP stream/ })).toBeNull();
  });

  it('[1.4] changing the format selector reads the open file again, and keeps the root typed', async () => {
    render(<App />);
    await upload(pick('a.jsonl', acpLog(ACP_CALLS)));
    await waitFor(() => expect(document.activeElement).toBe(sessionLine()));
    const field = screen.getByLabelText('Workspace root of the recorded run') as HTMLInputElement;
    await userEvent.type(field, '/typed');
    await userEvent.selectOptions(screen.getByLabelText('Format'), 'session-jsonl');
    await waitFor(() => expect(sessionLine().textContent).toContain('format used Session JSONL'));
    expect(field.value).toBe('/typed');
  });

  it('[1.8, 1.13] Close returns to the empty state, keeps both rule texts and puts focus on the primary button', async () => {
    render(<App />);
    await userEvent.click(screen.getByRole('button', { name: 'Load the Incident' }));
    await waitFor(() => expect(document.activeElement).toBe(sessionLine()));
    const textA = (screen.getByLabelText('Rule set A (permissions.yaml)') as HTMLTextAreaElement).value;
    expect(textA).not.toBe('');
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(document.getElementById('session-line')).toBeNull();
    expect(document.querySelector('.empty-state')).not.toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
    expect((screen.getByLabelText('Rule set A (permissions.yaml)') as HTMLTextAreaElement).value).toBe(textA);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Load the Incident' }));
    // The same sample opens again, with its rules.
    await userEvent.click(screen.getByRole('button', { name: 'Load the Incident' }));
    await waitFor(() => expect(screen.getAllByRole('row').length).toBeGreaterThan(5));
  });
});
