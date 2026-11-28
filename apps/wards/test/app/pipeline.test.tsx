import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/app/App';
import { ACP_CALLS, acpLog } from '../support/logs';
import type { SyntheticCall } from '../support/logs';
import { loaded, rule, rules, setText, tableRows, upload } from '../support/dom';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const rootField = (): HTMLInputElement => screen.getByLabelText('Workspace root of the recorded run') as HTMLInputElement;
const ROOT = '/workspace/project';
// Opens a log. A log with no consent block names no root, so the field gets one unless `root` is null.
const open = async (calls: readonly SyntheticCall[] = ACP_CALLS, name = 'run.jsonl', root: string | null = ROOT): Promise<void> => {
  await upload(new File([acpLog(calls)], name));
  await loaded();
  if (root === null) return;
  fireEvent.input(rootField(), { target: { value: root } });
  await waitFor(() => expect(tableRows().every((r) => r.a !== 'cannot-assess')).toBe(true));
};

describe('results pipeline with real Core', () => {
  it('[4.1] one row per recorded request of the log, in order, and none before a log is loaded', async () => {
    render(<App />);
    expect(screen.queryByRole('table')).toBeNull();
    expect(document.querySelector('.empty-state')).not.toBeNull();
    // The results region holds only the mode control until a log is open.
    expect(document.querySelector('#results table')).toBeNull();
    await open();
    const rows = tableRows();
    expect(rows.map((r) => r.request)).toEqual([`read ${ROOT}/a.txt`, `write to ${ROOT}/a.txt`, `write to ${ROOT}/b.txt`]);
    expect(document.querySelector('#strip')?.hasAttribute('hidden')).toBe(false);
  });

  it('[3.2] an edit recomputes the table after the debounce, and not before', async () => {
    render(<App />);
    await open();
    expect(tableRows().every((r) => !r.isPoint)).toBe(true);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    setText('A', rules(rule('fs_write', 'deny', ['**'])));
    setText('B', rules(rule('fs_write', 'allow', ['**'])));
    await vi.advanceTimersByTimeAsync(149);
    expect(tableRows().every((r) => !r.isPoint)).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    const rows = tableRows();
    expect(rows.map((r) => [r.a, r.b])).toEqual([
      ['allow', 'allow'],
      ['deny', 'allow'],
      ['deny', 'allow'],
    ]);
    expect(rows.map((r) => r.isPoint)).toEqual([false, true, false]);
    expect(rows.map((r) => r.dimmed)).toEqual([false, false, true]);
  });

  it('[3.2, 7.9] a new edit moves the point; the summary and the strip follow', async () => {
    render(<App />);
    await open();
    setText('A', rules(rule('fs_write', 'deny', ['**/b.txt'])));
    setText('B', rules(rule('fs_write', 'allow', ['**'])));
    await waitFor(() => expect(tableRows().findIndex((r) => r.isPoint)).toBe(2));
    expect(document.querySelector('.headline')?.textContent).toContain('They differ at request 3');
    setText('A', rules(rule('fs_write', 'deny', ['**'])));
    await waitFor(() => expect(tableRows().findIndex((r) => r.isPoint)).toBe(1));
    expect(document.querySelector('.headline')?.textContent).toContain('They differ at request 2');
    expect(document.querySelector('.strip-cell.is-point')?.getAttribute('aria-label')).toContain('request 2');
  });

  it('[6.8, 7.3] the Headless toggle recomputes: ask becomes unanswered, and the caption and announcement appear', async () => {
    render(<App />);
    await open();
    setText('A', rules(rule('fs_write', 'ask', ['**'])));
    setText('B', rules(rule('fs_write', 'allow', ['**'])));
    await waitFor(() => expect(tableRows().map((r) => r.isPoint)).toEqual([false, true, false]));
    expect(tableRows().map((r) => r.a)).toEqual(['allow', 'ask', 'ask']);
    expect(screen.queryByText(/cancels it because nobody could answer/)).toBeNull();
    await userEvent.click(screen.getByRole('switch', { name: /Headless/ }));
    await waitFor(() => expect(tableRows().map((r) => r.a)).toEqual(['allow', 'unanswered', 'unanswered']));
    expect(screen.getByText(/cancels it because nobody could answer/)).toBeTruthy();
    expect(document.getElementById('mode-announcement')?.textContent).toBe('Headless is on. The divergence point is request 2: A and B differ here.');
    expect(screen.queryAllByText('ask')).toHaveLength(0);
  });

  it('[4.8] a shell call is Cannot assess with Core\'s reason, and the row still exists', async () => {
    const shell = `${acpLog(ACP_CALLS.slice(0, 1)).split('\n').filter((l) => l !== '' && !l.includes('runFinished')).join('\n')}\n`;
    const text = `${shell}${[
      { type: 'sessionUpdate', data: { sessionId: 's', update: { sessionUpdate: 'tool_call', toolCallId: 'sh-1', title: 'Run Command', kind: 'execute', status: 'in_progress', rawInput: {} } } },
      { type: 'sessionUpdate', data: { sessionId: 's', update: { sessionUpdate: 'tool_call_update', toolCallId: 'sh-1', status: 'completed', title: 'Run Command', rawInput: { command: 'ls -la' } } } },
    ].map((r) => JSON.stringify(r)).join('\n')}\n`;
    render(<App />);
    await upload(new File([text], 'shell.jsonl'));
    await loaded();
    await waitFor(() => expect(tableRows()).toHaveLength(2));
    const rows = tableRows();
    expect(rows).toHaveLength(2);
    expect(rows[1]?.a).toBe('cannot-assess');
    const cell = document.querySelector('#why-1-A') as HTMLElement;
    expect(cell.textContent).toContain('the tool "Run Command" (acp-title) is not in the tool table');
    expect(screen.getAllByText('Cannot assess').length).toBeGreaterThan(0);
  });

  it('[3.6] a pasted file with unmodelled content lists it and marks the cells', async () => {
    render(<App />);
    await open();
    setText('A', `policies:\n  - name: x\n${rules(rule('fs_write', 'deny', ['**']))}`);
    await waitFor(() => expect(screen.getByText('Cannot assess', { selector: 'h4' })).toBeTruthy());
    await waitFor(() => expect(document.querySelector('.verdict .flag')?.textContent).toContain('unmodelled content was not assessed'));
  });

  it('[1.14] a typed root reaches diverge: absolute paths need it, and a blank field passes none', async () => {
    render(<App />);
    await open(ACP_CALLS, 'run.jsonl', null);
    await waitFor(() => expect(tableRows().map((r) => r.a)).toEqual(['cannot-assess', 'cannot-assess', 'cannot-assess']));
    expect(screen.getByText(/Some rows need a workspace root/)).toBeTruthy();
    expect(document.querySelector('#why-0-A')?.textContent).toContain('no workspace root');
    await userEvent.type(rootField(), ROOT);
    await waitFor(() => expect(tableRows()[0]?.a).toBe('allow'));
    expect(screen.queryByText(/Some rows need a workspace root/)).toBeNull();
    await userEvent.clear(rootField());
    await waitFor(() => expect(tableRows()[0]?.a).toBe('cannot-assess'));
  });

  it('[4.1] announces the load with the number of recorded requests', async () => {
    render(<App />);
    await open();
    expect(document.querySelector('.session-line .announce')?.textContent).toBe('Loaded run.jsonl: 3 recorded requests');
  });

  it('[7.8] a strip cell moves focus to its row and changes nothing else', async () => {
    render(<App />);
    await open();
    setText('A', rules(rule('fs_write', 'deny', ['**'])));
    setText('B', rules(rule('fs_write', 'allow', ['**'])));
    await waitFor(() => expect(tableRows().map((r) => [r.a, r.b])).toEqual([['allow', 'allow'], ['deny', 'allow'], ['deny', 'allow']]));
    const before = tableRows();
    await userEvent.click(document.querySelector('.strip-cell.is-point') as HTMLElement);
    expect(document.activeElement).toBe(document.getElementById('row-1'));
    expect(tableRows()).toEqual(before);
  });

  it('[8.3] the header shows the profile line from Core', () => {
    render(<App />);
    expect(document.getElementById('profile-line')?.textContent).toMatch(/Verdicts follow behaviour recorded in Kiro/);
  });

  it('[8.2] a log with no tool calls has no rows and no strip', async () => {
    render(<App />);
    await upload(new File([acpLog([])], 'empty.jsonl'));
    await loaded();
    expect(tableRows()).toEqual([]);
    expect(document.querySelector('#strip')?.hasAttribute('hidden')).toBe(true);
    expect(within(document.getElementById('results') as HTMLElement).getAllByText('No recorded requests in this session.').length).toBeGreaterThan(0);
  });

  it('[8.4] a refused file reads "file refused" in every row of that side and is not a deny', async () => {
    render(<App />);
    await open();
    setText('A', 'rules:\n  - capability: fs_write\n    match: "**"\n    effect: allow\n');
    await waitFor(() => expect(tableRows().map((r) => r.a)).toEqual(['refused-file', 'refused-file', 'refused-file']));
    expect(screen.getAllByText('file refused').length).toBeGreaterThan(0);
  });
});

describe('error boundary', () => {
  it('[11] when the model throws the page keeps the loader and both texts and says so', async () => {
    vi.resetModules();
    vi.doMock('../../src/core', async (original) => ({ ...(await original<typeof import('../../src/core')>()), diverge: () => { throw new Error('boom'); } }));
    const { App: Broken, FAILED_TEXT: failed } = await import('../../src/app/App');
    render(<Broken />);
    await upload(new File([acpLog(ACP_CALLS)], 'run.jsonl'));
    await screen.findByText(failed);
    expect(screen.getByLabelText('Log file')).toBeTruthy();
    fireEvent.input(screen.getByLabelText('Rule set A (permissions.yaml)'), { target: { value: 'kept text' } });
    await waitFor(() => expect((screen.getByLabelText('Rule set A (permissions.yaml)') as HTMLTextAreaElement).value).toBe('kept text'));
    expect(screen.queryByRole('table')).toBeNull();
    vi.doUnmock('../../src/core');
    vi.resetModules();
  });
});
