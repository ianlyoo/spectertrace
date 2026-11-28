import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/app/App';
import { bundledSamples } from '../../src/core';
import { installGuards, installFakeClipboard, installLayoutStubs } from '../support/guards';
import type { FakeClipboard, Guards, LayoutStubs } from '../support/guards';
import { ACP_CALLS, acpLog, sessionLog } from '../support/logs';
import { loaded, rule, rules, setText, tableRows, upload } from '../support/dom';

let guards: Guards;
let clipboard: FakeClipboard;
let layout: LayoutStubs;
beforeEach(() => {
  layout = installLayoutStubs(1280);
  clipboard = installFakeClipboard('resolve');
  guards = installGuards();
});
afterEach(() => {
  guards.restore();
  clipboard.restore();
  layout.restore();
  cleanup();
});

describe('[2.1, 2.2, 2.3, 2.5, 2.6, 2.7, 13.3] the page touches no network, storage, cookie or console API', () => {
  it('drives every interaction with the guards installed and records no call', async () => {
    render(<App />);
    // pick, then drop, an ACP log and a Session JSONL log
    await upload(new File([acpLog(ACP_CALLS, '/workspace/project')], 'a.jsonl'));
    await loaded();
    fireEvent.drop(screen.getByRole('group', { name: 'Drop target' }), { dataTransfer: { files: [new File([sessionLog()], 'b.jsonl'), new File(['x'], 'c.jsonl')] } });
    await waitFor(() => expect(document.getElementById('session-line')?.textContent).toContain('b.jsonl'));
    // the sample, the format selector, the root field
    await userEvent.click(screen.getByRole('button', { name: bundledSamples[0]!.title }));
    await waitFor(() => expect(tableRows()).toHaveLength(5));
    await userEvent.selectOptions(screen.getByLabelText('Format'), 'acp-stream');
    const root = screen.getByLabelText('Workspace root of the recorded run');
    fireEvent.input(root, { target: { value: '/workspace/other' } });
    fireEvent.input(root, { target: { value: bundledSamples[0]!.workspaceRoot } });
    // both texts, the toggle, the strip, every disclosure
    setText('A', rules(rule('fs_write', 'ask')));
    setText('B', rules(rule('fs_write', 'allow', ['**'])));
    await waitFor(() => expect(tableRows().some((r) => r.isPoint)).toBe(true));
    await userEvent.click(screen.getByRole('switch', { name: /Headless/ }));
    for (const cell of document.querySelectorAll<HTMLElement>('.strip-cell')) await userEvent.click(cell);
    for (const why of screen.getAllByRole('button', { name: 'why' })) await userEvent.click(why);
    for (const summary of document.querySelectorAll<HTMLElement>('summary')) await userEvent.click(summary);
    // a read error and an oversize prompt
    const broken = new File(['x'], 'broken.jsonl');
    vi.spyOn(broken, 'text').mockRejectedValue(new Error('read error'));
    await upload(broken);
    await screen.findByRole('alert');
    const big = new File(['x'], 'big.jsonl');
    Object.defineProperty(big, 'size', { value: 90_000_000 });
    await upload(big);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('90.0 MB'));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    // a copy
    expect(clipboard.written).toEqual([]);
    const copy = screen.queryAllByRole('button', { name: /^Copy rule from line/ });
    expect(copy.length).toBeGreaterThan(0);
    await userEvent.click(copy[0] as HTMLElement);
    expect(clipboard.written).toHaveLength(1);
    expect(guards.calls).toEqual([]);
  });

  it('[2.5] unmounting leaves no text of the log or the rules; a new page starts empty', async () => {
    const { unmount } = render(<App />);
    await upload(new File([acpLog(ACP_CALLS, '/workspace/project')], 'secret-name.jsonl'));
    await loaded();
    setText('A', rules(rule('fs_write', 'ask')));
    await waitFor(() => expect(document.querySelector('.rule-list')).not.toBeNull());
    unmount();
    expect(document.body.textContent).toBe('');
    render(<App />);
    expect((screen.getByLabelText('Rule set A (permissions.yaml)') as HTMLTextAreaElement).value).toBe('');
    expect(document.getElementById('session-line')).toBeNull();
    expect(document.body.textContent).not.toContain('secret-name');
    expect(guards.calls).toEqual([]);
  });
});
