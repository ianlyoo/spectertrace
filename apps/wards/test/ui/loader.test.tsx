import { fireEvent, render, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Notice as NoticeState } from '../../src/app/state';
import type { LoadedSession } from '../../src/load/session';
import { Loader } from '../../src/ui/Loader';
import type { LoaderProps } from '../../src/ui/Loader';
import { Notice } from '../../src/ui/Notice';

const session = (over: Partial<LoadedSession> = {}): LoadedSession => ({
  label: 'run.jsonl',
  format: 'acp-stream',
  fellBack: false,
  events: [],
  decisions: [],
  counts: { rejected: 2, unrecognized: 3, warnings: 1, recordsRead: 10 },
  runStatus: null,
  unsupportedSchema: null,
  sampleId: null,
  ...over,
});

const props = (over: Partial<LoaderProps> = {}): LoaderProps => ({
  samples: [{ id: 'incident-gitignore', title: 'The Incident', label: 'synthetic' }],
  session: null,
  provenance: null,
  requestCount: null,
  formatOverride: null,
  busy: false,
  workspaceRoot: '',
  rootHint: false,
  onFile: vi.fn(),
  onIgnored: vi.fn(),
  onSample: vi.fn(),
  onFormat: vi.fn(),
  onRetry: vi.fn(),
  onRoot: vi.fn(),
  onClose: vi.fn(),
  ...over,
});

const file = (name: string): File => new File(['{}\n'], name, { type: 'application/json' });
const drop = (target: Element, files: File[]) => fireEvent.drop(target, { dataTransfer: { files } });

describe('Loader', () => {
  it('[1.2] a dropped file calls the same handler as the picker', async () => {
    const p = props();
    render(<Loader {...p} />);
    const a = file('a.jsonl');
    await userEvent.upload(screen.getByLabelText('Log file'), a);
    drop(screen.getByRole('group', { name: 'Drop target' }), [a]);
    expect(p.onFile).toHaveBeenCalledTimes(2);
    expect(p.onFile).toHaveBeenNthCalledWith(1, a);
    expect(p.onFile).toHaveBeenNthCalledWith(2, a);
    expect(p.onIgnored).not.toHaveBeenCalled();
  });

  it('[1.9] three dropped files call the handler with the first and report the other two', () => {
    const p = props();
    render(<Loader {...p} />);
    const files = [file('a.jsonl'), file('b.jsonl'), file('c.jsonl')];
    drop(screen.getByRole('group', { name: 'Drop target' }), files);
    expect(p.onFile).toHaveBeenCalledTimes(1);
    expect(p.onFile).toHaveBeenCalledWith(files[0]);
    expect(p.onIgnored).toHaveBeenCalledWith(['b.jsonl', 'c.jsonl']);
  });

  it('shows a drag state with a nesting counter, and clears it on leave and drop', () => {
    render(<Loader {...props()} />);
    const target = screen.getByRole('group', { name: 'Drop target' });
    fireEvent.dragEnter(target);
    fireEvent.dragEnter(target);
    expect(target.dataset['dragging']).toBe('true');
    fireEvent.dragLeave(target);
    expect(target.dataset['dragging']).toBe('true');
    fireEvent.dragLeave(target);
    expect(target.dataset['dragging']).toBe('false');
    fireEvent.dragEnter(target);
    drop(target, [file('a.jsonl')]);
    expect(target.dataset['dragging']).toBe('false');
  });

  it('[1.3, 10.1] each sample shows its title and its provenance label, and choosing it calls the handler', async () => {
    const p = props();
    render(<Loader {...p} />);
    const item = screen.getByRole('listitem');
    expect(within(item).getByText('synthetic')).toBeTruthy();
    expect(within(item).getByText('The Incident')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Load the Incident' }));
    expect(p.onSample).toHaveBeenCalledWith('incident-gitignore');
  });

  it('[1.13] the empty state is one panel: two sentences, a primary button, a styled file button, no Format and no root field', () => {
    const { container } = render(<Loader {...props()} />);
    const panel = container.querySelector('.empty-state') as HTMLElement;
    expect(panel.getAttribute('role')).toBe('group');
    expect(panel.querySelectorAll('p.empty-lead, p.empty-how')).toHaveLength(2);
    expect(panel.querySelector('button.btn-primary')?.textContent).toBe('Load the Incident');
    const picker = panel.querySelector('label.file-btn') as HTMLElement;
    expect(picker.textContent).toBe('Open a log file');
    expect(picker.querySelector('input[type="file"]')?.getAttribute('aria-label')).toBe('Log file');
    expect(screen.queryByLabelText('Format')).toBeNull();
    expect(screen.queryByLabelText('Workspace root of the recorded run')).toBeNull();
    expect(container.querySelector('.session-line')).toBeNull();
  });

  it('[1.13] an extra sample shows its title once, as the button text, with its label next to it', async () => {
    const title = 'Real session: Kiro writes the approval-log adapter and its hook fires';
    const p = props({ samples: [{ id: 'incident-gitignore', title: 'The Incident', label: 'synthetic' }, { id: 'real-x', title, label: 'sanitized' }] });
    const { container } = render(<Loader {...p} />);
    expect(container.querySelector('.empty-state')?.textContent?.split(title)).toHaveLength(2);
    const items = container.querySelectorAll('.samples li');
    const extra = items[1] as HTMLElement;
    expect(extra.querySelectorAll('.sample-title')).toHaveLength(1);
    expect(within(extra).getByText('sanitized')).toBeTruthy();
    // The Incident keeps its own title line next to its button above.
    expect(items[0]?.textContent).toContain('The Incident');
    await userEvent.click(screen.getByRole('button', { name: `Load ${title}` }));
    expect(p.onSample).toHaveBeenCalledWith('real-x');
  });

  it('[1.13] the drop state names itself in the panel and in the loaded file bar', () => {
    const { container, rerender } = render(<Loader {...props()} />);
    fireEvent.dragEnter(screen.getByRole('group', { name: 'Drop target' }));
    expect(container.querySelector('.empty-state')?.classList.contains('is-dragging')).toBe(true);
    expect(container.querySelector('.empty-how')?.textContent).toBe('Release to load the first file.');
    rerender(<Loader {...props({ session: session() })} />);
    expect(screen.getByRole('group', { name: 'Drop target' }).classList.contains('file-bar-row')).toBe(true);
  });

  it('[1.8, 1.13] Close in the file bar calls its handler, and the file bar has a picker for another log', async () => {
    const p = props({ session: session(), requestCount: 5 });
    const { container } = render(<Loader {...p} />);
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(p.onClose).toHaveBeenCalledTimes(1);
    await userEvent.upload(screen.getByLabelText('Log file'), file('b.jsonl'));
    expect(p.onFile).toHaveBeenCalledTimes(1);
    expect(container.querySelector('.stat b')?.textContent).toBeTruthy();
    expect(container.querySelector('.session-facts')?.textContent).toContain('5 requests');
  });

  it('[1.7] Format and the workspace root live in the "Log settings" disclosure, closed by default', () => {
    const { container } = render(<Loader {...props({ session: session() })} />);
    const details = container.querySelector('details.log-settings') as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(details.querySelector('summary')?.textContent).toBe('Log settings');
    expect(details.contains(screen.getByLabelText('Format'))).toBe(true);
    expect(details.contains(screen.getByLabelText('Workspace root of the recorded run'))).toBe(true);
  });

  it('[10.1] the synthetic label is shown for a sample and not for a picked file', () => {
    const { container, rerender } = render(<Loader {...props({ session: session(), provenance: 'synthetic' })} />);
    expect(container.querySelector('.session-line .provenance')?.textContent).toBe('synthetic');
    rerender(<Loader {...props({ session: session(), provenance: null })} />);
    expect(container.querySelector('.session-line .provenance')).toBeNull();
  });

  it('[1.7] the counts are shown next to the name and are not links', () => {
    const { container } = render(<Loader {...props({ session: session() })} />);
    const line = container.querySelector('.session-line') as HTMLElement;
    expect(line.textContent).toContain('rejected records 2');
    expect(line.textContent).toContain('unrecognized events 3');
    expect(line.textContent).toContain('warnings 1');
    expect(line.textContent).toContain('format used ACP stream');
    expect(line.querySelector('a')).toBeNull();
  });

  it('[1.6] the retry button appears only when the session fell back', async () => {
    const p = props({ session: session() });
    const { rerender } = render(<Loader {...p} />);
    expect(screen.queryByRole('button', { name: /Retry as ACP stream/ })).toBeNull();
    const q = props({ session: session({ fellBack: true }) });
    rerender(<Loader {...q} />);
    await userEvent.click(screen.getByRole('button', { name: /Retry as ACP stream/ }));
    expect(q.onRetry).toHaveBeenCalledTimes(1);
  });

  it('[1.15] the selector offers every format with a plain label, Approval log included', async () => {
    const p = props({ session: session() });
    render(<Loader {...p} />);
    const options = [...screen.getByLabelText('Format').querySelectorAll('option')].map((o) => o.textContent);
    expect(options).toEqual(['Auto', 'Session JSONL', 'ACP stream', 'Approval log']);
    await userEvent.selectOptions(screen.getByLabelText('Format'), 'Approval log');
    expect(p.onFormat).toHaveBeenLastCalledWith('approval-log');
  });

  it('[1.4] the format selector passes the choice, and Auto passes null', async () => {
    const p = props({ session: session() });
    render(<Loader {...p} />);
    await userEvent.selectOptions(screen.getByLabelText('Format'), 'ACP stream');
    expect(p.onFormat).toHaveBeenLastCalledWith('acp-stream');
    await userEvent.selectOptions(screen.getByLabelText('Format'), 'Auto');
    expect(p.onFormat).toHaveBeenLastCalledWith(null);
  });

  it('[1.14] typing in the root field calls the handler with the text; the hint shows without a number', async () => {
    const p = props({ session: session() });
    const { container, rerender } = render(<Loader {...p} />);
    const field = screen.getByLabelText('Workspace root of the recorded run');
    expect(field.getAttribute('placeholder')).toBe('empty: use the root the log shows, if any');
    expect(container.querySelector('.hint')).toBeNull();
    await userEvent.type(field, 'x');
    expect(p.onRoot).toHaveBeenCalledWith('x');
    rerender(<Loader {...props({ session: session(), rootHint: true })} />);
    expect(container.querySelector('.hint')?.textContent).toBe('Some rows need a workspace root to be assessed. Enter the root of the recorded run.');
    expect(container.querySelector('.hint')?.textContent).not.toMatch(/\d/);
  });

  it('keeps the table on screen while busy and says so', () => {
    const { container } = render(<Loader {...props({ busy: true })} />);
    expect(screen.getByRole('status').textContent).toMatch(/Loading/);
    expect(container.querySelector('section')?.getAttribute('aria-busy')).toBe('true');
  });

  it('[1.13] announces the loaded session and the request count', () => {
    const { container } = render(<Loader {...props({ session: session(), requestCount: 5 })} />);
    expect(container.querySelector('.announce')?.textContent).toBe('Loaded run.jsonl: 5 recorded requests');
  });

  it('[11.9] every control is reachable and operable with the keyboard, drop state on and off', async () => {
    const p = props({ session: session({ fellBack: true }) });
    render(<Loader {...p} />);
    const user = userEvent.setup();
    const seen: string[] = [];
    for (let i = 0; i < 9; i += 1) {
      await user.tab();
      const el = document.activeElement as HTMLElement;
      seen.push(`${el.tagName}:${el.getAttribute('type') ?? ''}`);
    }
    // Retry, the picker, the disclosure, the samples, Format, the root field, Close, then out of the loader.
    expect(seen.slice(0, 7)).toEqual(['BUTTON:button', 'INPUT:file', 'SUMMARY:', 'BUTTON:button', 'SELECT:', 'INPUT:text', 'BUTTON:button']);
    // Enter and Space operate the buttons, with the drag state on and off
    fireEvent.dragEnter(screen.getByRole('group', { name: 'Drop target' }));
    screen.getByRole('button', { name: 'Load the Incident' }).focus();
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(p.onSample).toHaveBeenCalledTimes(2);
    fireEvent.dragLeave(screen.getByRole('group', { name: 'Drop target' }));
    screen.getByRole('button', { name: /Retry as ACP stream/ }).focus();
    await user.keyboard('{Enter}');
    expect(p.onRetry).toHaveBeenCalledTimes(1);
  });
});

describe('Notice', () => {
  const handlers = () => ({ onDismiss: vi.fn(), onLoadAnyway: vi.fn(), onCancel: vi.fn() });

  it('renders nothing without a notice', () => {
    const { container } = render(<Notice notice={null} {...handlers()} />);
    expect(container.innerHTML).toBe('');
  });

  it('[1.10] a read failure names the file, in an alert', () => {
    const n: NoticeState = { kind: 'error', file: 'broken.jsonl', message: 'unreadable' };
    render(<Notice notice={n} {...handlers()} />);
    expect(screen.getByRole('alert').textContent).toContain('broken.jsonl');
  });

  it('[1.9] the ignored files are named', () => {
    render(<Notice notice={{ kind: 'ignored', names: ['b.jsonl', 'c.jsonl'] }} {...handlers()} />);
    expect(screen.getByRole('alert').textContent).toContain('b.jsonl, c.jsonl');
  });

  it('[1.11] the size prompt shows both numbers; Load anyway and Cancel call their handlers', async () => {
    const h = handlers();
    render(<Notice notice={{ kind: 'oversize', file: 'big.jsonl', size: 31_250_000, limit: 25_000_000 }} {...h} />);
    const text = screen.getByRole('alert').textContent ?? '';
    expect(text).toContain('31.3 MB');
    expect(text).toContain('25.0 MB');
    await userEvent.click(screen.getByRole('button', { name: 'Load anyway' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(h.onLoadAnyway).toHaveBeenCalledTimes(1);
    expect(h.onCancel).toHaveBeenCalledTimes(1);
  });
});
