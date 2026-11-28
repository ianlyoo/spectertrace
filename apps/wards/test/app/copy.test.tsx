import { cleanup, render, screen, waitFor, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../../src/app/App';
import { joinVersions } from '../../src/model/profile';
import { conformanceInfo, formatRules, lookupCheckedShape, parsePermissions } from '../../src/core';
import { installFakeClipboard } from '../support/guards';
import type { FakeClipboard } from '../support/guards';
import { rule, rules, setText } from '../support/dom';

let clipboard: FakeClipboard;
beforeEach(() => {
  clipboard = installFakeClipboard('resolve');
});
afterEach(() => {
  cleanup();
  clipboard.restore();
});

const parseOne = (text: string) => parsePermissions(text, 'A').ruleSet.rules[0]!;
const CHECKED_TEXT = rules(rule('fs_write', 'ask'));
const CANDIDATES: readonly string[] = [
  CHECKED_TEXT,
  rules(rule('fs_write', 'allow', ['**'])),
  rules(rule('fs_read', 'deny', ['src/**'], ['**/*.secret'])),
  rules(rule('fs_write', 'evaluate', ['docs/**'])),
  rules(rule('fs_read', 'ask', ['**'])),
];
const copyButtons = (): HTMLElement[] => screen.queryAllByRole('button', { name: /^Copy rule from line/ });

async function show(text: string): Promise<void> {
  render(<App />);
  setText('A', text);
  await waitFor(() => expect(document.querySelector('.rule-list')).not.toBeNull());
}

describe('copy-out', () => {
  it('[9.2, 9.3] a button and "checked in" appear exactly where Core\'s lookup says checked; any other rule says local simulation only', async () => {
    for (const text of CANDIDATES) {
      cleanup();
      const lookup = lookupCheckedShape(parseOne(text));
      await show(text);
      const entry = document.querySelector('.rule-entry') as HTMLElement;
      if (lookup.checked) {
        expect(entry.textContent).toContain(`checked in ${joinVersions(lookup.versions)}`);
        expect(copyButtons()).toHaveLength(1);
        expect(within(entry).getByText('checked against')).toBeTruthy();
        expect(entry.querySelector('details')?.textContent).toContain(lookup.rows.join(', '));
        expect(entry.textContent).not.toContain('local simulation only');
      } else {
        expect(entry.textContent).toContain('local simulation only');
        expect(entry.textContent).not.toContain('checked in');
        expect(copyButtons()).toHaveLength(0);
      }
    }
  });

  it('[9.2] with no checked shape in the profile there is no button and no label; with some, at least one candidate has them', async () => {
    const checked = CANDIDATES.filter((t) => lookupCheckedShape(parseOne(t)).checked);
    if (conformanceInfo().checkedShapes === 0) {
      expect(checked).toEqual([]);
      await show(CHECKED_TEXT);
      expect(copyButtons()).toHaveLength(0);
      expect(document.body.textContent).not.toContain('checked in');
    } else {
      expect(checked.length).toBeGreaterThan(0);
    }
  });

  it('[9.4, 2.7] nothing is written until the click; the click writes exactly the snippet and confirms in text', async () => {
    await show(CHECKED_TEXT);
    expect(clipboard.written).toEqual([]);
    const snippet = formatRules([parseOne(CHECKED_TEXT)]);
    expect((document.querySelector('.copy-out .snippet') as HTMLElement).textContent).toBe(snippet);
    expect(document.querySelector('.copy-out')?.textContent).toContain('For your own ~/.kiro/settings/permissions.yaml');
    await userEvent.click(copyButtons()[0] as HTMLElement);
    expect(clipboard.written).toEqual([snippet]);
    await waitFor(() => expect(screen.getByText('Copied this rule to the clipboard.')).toBeTruthy());
    expect(document.querySelector('a[download]')).toBeNull();
  });

  it('[9.7] a rejected write, and no clipboard at all, show the snippet in a readonly textarea and say that the copy failed', async () => {
    for (const mode of ['reject', 'absent'] as const) {
      cleanup();
      clipboard.mode = mode;
      await show(CHECKED_TEXT);
      await userEvent.click(copyButtons()[0] as HTMLElement);
      await waitFor(() => expect(screen.getByText('copy failed: select and copy this text')).toBeTruthy());
      const area = document.querySelector('.copy-failed textarea') as HTMLTextAreaElement;
      expect(area.readOnly).toBe(true);
      expect(area.value).toBe(formatRules([parseOne(CHECKED_TEXT)]));
      expect(screen.queryByText('Copied this rule to the clipboard.')).toBeNull();
    }
  });

  it('[9.8] an invalid rule and unmodelled content get no button', async () => {
    render(<App />);
    setText('A', `policies:\n  - name: x\n${rules(rule('web_fetch', 'ask'))}`);
    await waitFor(() => expect(document.querySelector('[data-candidate="A"] .unmodelled')).not.toBeNull());
    expect(copyButtons()).toHaveLength(0);
    setText('A', rules(rule('fs_write', 'maybe')));
    await waitFor(() => expect(document.querySelector('[data-candidate="A"] .parse-errors, [data-candidate="A"] .invalid-rules')).not.toBeNull());
    expect(copyButtons()).toHaveLength(0);
    expect(document.querySelector('[data-candidate="A"] .rule-entry')).toBeNull();
  });

  it('[9.9] the label and the button do not change when the verdicts change', async () => {
    render(<App />);
    setText('A', CHECKED_TEXT);
    await waitFor(() => expect(copyButtons()).toHaveLength(1));
    const before = (document.querySelector('.rule-entry') as HTMLElement).innerHTML;
    await userEvent.click(screen.getByRole('switch', { name: /Headless/ }));
    setText('B', rules(rule('fs_write', 'deny', ['**'])));
    await waitFor(() => expect(document.querySelector('[data-candidate="B"] .rule-list')).not.toBeNull());
    expect((document.querySelector('[data-candidate="A"] .rule-entry') as HTMLElement).innerHTML).toBe(before);
  });
});
