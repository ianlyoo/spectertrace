import { cleanup, fireEvent, render, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseCandidate } from '../../src/rules/candidate';
import { CopyButton } from '../../src/ui/CopyButton';
import { HeadlessToggle } from '../../src/ui/HeadlessToggle';
import { RuleEditor, countText, lineNumbers } from '../../src/ui/RuleEditor';
import { rule, rules } from '../support/dom';

afterEach(cleanup);

const two = rules(rule('fs_write', 'ask'), rule('fs_read', 'allow', ['docs/**']));

describe('editor panel (design 5.1)', () => {
  it('[3.1] the gutter has one number per line and follows the text', () => {
    expect(lineNumbers('')).toBe('1');
    expect(lineNumbers('a\nb\nc')).toBe('1\n2\n3');
    expect(lineNumbers('a\n')).toBe('1\n2');
    const a = parseCandidate('A', two, null);
    const { container, rerender } = render(<RuleEditor candidate={a} text={two} onText={() => undefined} />);
    const lines = two.split('\n').length;
    expect(container.querySelector('.gutter')?.textContent).toBe(Array.from({ length: lines }, (_, i) => i + 1).join('\n'));
    expect(container.querySelector('.gutter')?.getAttribute('aria-hidden')).toBe('true');
    rerender(<RuleEditor candidate={a} text={`${two}\n\n`} onText={() => undefined} />);
    expect(container.querySelector('.gutter')?.textContent?.split('\n')).toHaveLength(lines + 2);
  });

  it('[3.9] the header shows the badge, the label and the live rule count, or the parse error', () => {
    const ok = parseCandidate('B', two, null);
    expect(countText(ok)).toBe('2 rules');
    expect(countText(parseCandidate('B', rules(rule('fs_write', 'ask')), null))).toBe('1 rule');
    const { container, rerender } = render(<RuleEditor candidate={ok} text={two} onText={() => undefined} />);
    expect(container.querySelector('.letter-badge')?.textContent).toBe('B');
    expect(container.querySelector('.panel-head label')?.textContent).toBe('Rule set B (permissions.yaml)');
    expect(container.querySelector('.rule-count')?.textContent).toBe('2 rules');
    const bad = parseCandidate('B', 'rules: [\n', null);
    rerender(<RuleEditor candidate={bad} text={'rules: [\n'} onText={() => undefined} />);
    expect(container.querySelector('.rule-count')?.textContent).toMatch(/^parse error on line \d+$/);
    expect(container.querySelector('.rule-count')?.getAttribute('data-error')).toBe('true');
  });

  it('[9.1] the copy-out is a closed disclosure "Rules you can copy (N)" in the footer, and holds the copy buttons', () => {
    const a = parseCandidate('A', two, null);
    const { container } = render(<RuleEditor candidate={a} text={two} onText={() => undefined} renderCopy={(entry) => <CopyButton entry={entry} name="A" />} />);
    const disclosure = container.querySelector('.panel-foot details.copy-list') as HTMLDetailsElement;
    expect(disclosure.open).toBe(false);
    const checked = a.entries.filter((e) => e.copy.checked).length;
    expect(disclosure.querySelector('summary')?.textContent).toBe(`Rules you can copy (${checked})`);
    expect(disclosure.querySelectorAll('button').length).toBe(container.querySelectorAll('button[class*="target"]:not(.line-button)').length);
    expect(container.querySelector('.editor-body .copy-out, .panel-head .copy-out')).toBeNull();
  });

  it('[9.1] an editor with no valid rule has no disclosure', () => {
    const { container } = render(<RuleEditor candidate={parseCandidate('A', '', null)} text="" onText={() => undefined} />);
    expect(container.querySelector('details.copy-list')).toBeNull();
  });
});

describe('mode control (design 5.1)', () => {
  it('[6.7, 11.9] keeps the switch role and name; Space toggles it', async () => {
    const onChange = vi.fn();
    const { rerender, container } = render(<HeadlessToggle checked={false} onChange={onChange} />);
    const toggle = screen.getByRole('switch', { name: 'Headless (non-interactive run)' });
    toggle.focus();
    await userEvent.keyboard(' ');
    expect(onChange).toHaveBeenLastCalledWith(true);
    rerender(<HeadlessToggle checked={true} onChange={onChange} />);
    expect((screen.getByRole('switch') as HTMLInputElement).checked).toBe(true);
    expect(container.querySelector('.mode-control')?.getAttribute('data-mode')).toBe('headless');
  });

  it('[6.7] a click on either drawn option sets that mode, whatever the current one', () => {
    const onChange = vi.fn();
    const { container } = render(<HeadlessToggle checked={true} onChange={onChange} />);
    const [interactive, headless] = [...container.querySelectorAll('.segment')];
    expect([interactive?.textContent, headless?.textContent]).toEqual(['Interactive', 'Headless']);
    fireEvent.click(interactive as Element);
    expect(onChange).toHaveBeenLastCalledWith(false);
    fireEvent.click(headless as Element);
    expect(onChange).toHaveBeenLastCalledWith(true);
    expect(headless?.getAttribute('data-active')).toBe('true');
    expect(within(container as HTMLElement).getAllByRole('switch')).toHaveLength(1);
  });
});
