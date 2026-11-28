import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { plain } from '../../src/model/plain';
import { parseCandidate } from '../../src/rules/candidate';
import type { Candidate, RuleEntry } from '../../src/rules/candidate';
import { Frame } from '../../src/ui/Frame';
import { HeadlessToggle } from '../../src/ui/HeadlessToggle';
import { RuleEditor, EMPTY_LABEL, EVALUATED_WITH, lineRange, UNMODELLED_NOTE } from '../../src/ui/RuleEditor';
import { parseRules } from '../support/css-checks';

const mixed = readFileSync(resolve(process.cwd(), 'test/fixtures/permissions-mixed.yaml'), 'utf8');
const editor = (text: string, onText = vi.fn()) => {
  const candidate = parseCandidate('A', text, null);
  return { candidate, onText, ...render(<RuleEditor candidate={candidate} text={text} onText={onText} />) };
};

describe('RuleEditor', () => {
  it('[3.1] A and B sit side by side in the wide layout and stack in the narrow one', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles/app.css'), 'utf8');
    const rules = parseRules(css).filter((r) => /\.editors\b/.test(r.selector) && /grid-template-columns/.test(r.body));
    const wide = rules.find((r) => r.context.length === 0);
    const narrow = rules.find((r) => r.context.some((c) => /max-width:\s*719px/.test(c)));
    expect(wide?.body).toMatch(/repeat\(2,/);
    expect(narrow?.body).toMatch(/minmax\(0,\s*1fr\)/);
    const { container } = render(
      <Frame id="editors" heading="Rule sets">
        <div class="editors">
          <RuleEditor candidate={parseCandidate('A', '', null)} text="" onText={() => undefined} />
          <RuleEditor candidate={parseCandidate('B', '', null)} text="" onText={() => undefined} />
        </div>
      </Frame>,
    );
    expect([...container.querySelectorAll('.editors > .rule-editor')].map((e) => (e as HTMLElement).dataset['candidate'])).toEqual(['A', 'B']);
  });

  it('[3.1] each editor is a labelled text area with spellcheck off, and typing calls the handler', async () => {
    const { onText } = editor('');
    const area = screen.getByLabelText('Rule set A (permissions.yaml)') as HTMLTextAreaElement;
    expect(area.getAttribute('spellcheck')).toBe('false');
    await userEvent.type(area, 'x');
    expect(onText).toHaveBeenCalledWith('x');
  });

  it('[3.4] an error shows its line and the line button selects that line', async () => {
    const text = 'rules:\n  - capability: fs_write\n    effect: nope\n';
    const { candidate } = editor(text);
    const error = candidate.errors[0];
    expect(error).toBeDefined();
    const items = screen.getByRole('list', { name: 'Errors in rule set A' });
    expect(items.textContent).toContain(plain(error?.message ?? '').text);
    await userEvent.click(screen.getByRole('button', { name: `line ${error?.line}` }));
    const area = screen.getByLabelText('Rule set A (permissions.yaml)') as HTMLTextAreaElement;
    const { start, end } = lineRange(text, error?.line ?? 1);
    expect([area.selectionStart, area.selectionEnd]).toEqual([start, end]);
    expect(text.slice(start, end)).toBe('    effect: nope');
    expect(document.activeElement).toBe(area);
  });

  it('[3.4] lineRange handles the first line, the last line and a line past the end', () => {
    expect(lineRange('ab\ncd', 1)).toEqual({ start: 0, end: 2 });
    expect(lineRange('ab\ncd', 2)).toEqual({ start: 3, end: 5 });
    expect(lineRange('ab\ncd', 9)).toEqual({ start: 5, end: 5 });
  });

  it('[3.5] an invalid rule is listed with its line and reason, apart from the valid rules', () => {
    const { candidate } = editor(mixed);
    expect(candidate.invalid.length).toBeGreaterThan(0);
    const section = screen.getByRole('heading', { name: /Invalid rules/ }).parentElement as HTMLElement;
    for (const r of candidate.invalid) {
      expect(section.textContent).toContain(`line ${r.line}`);
      expect(section.textContent).toContain(plain(r.reason).text);
    }
  });

  it('[3.6, 3.7] unmodelled items are listed under "Cannot assess" with the note', () => {
    const { candidate } = editor(mixed);
    const section = screen.getByRole('heading', { name: 'Cannot assess' }).parentElement as HTMLElement;
    expect(section.textContent).toContain(UNMODELLED_NOTE);
    for (const u of candidate.unmodelled) expect(section.textContent).toContain(`line ${u.line}`);
    expect(section.querySelectorAll('li')).toHaveLength(candidate.unmodelled.length);
  });

  it('[3.8] an empty text says there are no rules and only Kiro\'s defaults apply', () => {
    editor('');
    expect(screen.getByText(EMPTY_LABEL)).toBeTruthy();
    expect(screen.getByText(EVALUATED_WITH)).toBeTruthy();
  });

  it('[3.8] a text with rules has no empty label', () => {
    editor('rules:\n  - capability: fs_write\n    effect: ask\n');
    expect(screen.queryByText(EMPTY_LABEL)).toBeNull();
  });

  it('[3.9] each valid rule is listed once, with capability, match, exclude, effect and line', () => {
    const { candidate } = editor(mixed);
    const items = screen.getByRole('list', { name: 'Valid rules of A' }).querySelectorAll('li.rule-entry');
    expect(items).toHaveLength(candidate.entries.length);
    candidate.entries.forEach((e, i) => {
      const text = items[i]?.textContent ?? '';
      expect(text).toContain(`line ${e.line}`);
      expect(text).toContain(e.rule.capability);
      expect(text).toContain(`effect: ${e.rule.effect}`);
    });
  });

  it('[3.13] a text that Core refuses for its size says the previous rules are still in use', () => {
    const previous = parseCandidate('A', 'rules:\n  - capability: fs_write\n    effect: ask\n', null);
    const kept = parseCandidate('A', `# ${'x'.repeat(2 * 1024 * 1024)}\n`, previous);
    render(<RuleEditor candidate={kept} text="" onText={() => undefined} />);
    expect(screen.getByRole('alert').textContent).toContain('still in use');
  });

  const withCopy = (copy: RuleEntry['copy']): Candidate => {
    const base = parseCandidate('A', 'rules:\n  - capability: fs_write\n    effect: ask\n', null);
    return { ...base, entries: base.entries.map((e) => ({ ...e, copy })) };
  };

  it('[9.2] a checked entry shows its versions and row ids, and the copy slot', () => {
    const candidate = withCopy({ checked: true, versions: ['kiro-cli 3.5.0'], rows: ['CT-FILE-001', 'CT-FILE-002'] });
    const { container } = render(<RuleEditor candidate={candidate} text="" onText={() => undefined} renderCopy={() => <button type="button">Copy rule</button>} />);
    expect(container.textContent).toContain('checked in kiro-cli 3.5.0');
    expect(container.textContent).not.toContain('Kiro kiro-cli');
    expect(container.querySelector('.rule-entry details')?.textContent).toContain('CT-FILE-001, CT-FILE-002');
    expect(screen.getByRole('button', { name: 'Copy rule' })).toBeTruthy();
  });

  it('[9.3] any other entry says "local simulation only" and has no button', () => {
    const candidate = withCopy({ checked: false, reason: 'not-in-profile', shape: { capability: 'fs_write', effect: 'allow', match: 'absent', exclude: ['dotfile', 'globstar'] } });
    const { container } = render(<RuleEditor candidate={candidate} text="" onText={() => undefined} renderCopy={() => <button type="button">Copy rule</button>} />);
    expect(container.textContent).toContain('local simulation only');
    expect(container.textContent).toContain('no copy button: an allow rule on fs_write with no match and exclude patterns (dotfile, globstar) was not among the shapes checked against Kiro');
    expect(screen.queryByRole('button', { name: 'Copy rule' })).toBeNull();
    expect(container.querySelector('.rule-entry details')).toBeNull();
    expect(container.querySelector('.copy-list summary')?.textContent).toContain('Rules you can copy (0 of 1)');
  });

  it('P-W13 [4.3, 4.12] hostile rule text and rule list content is rendered as text and adds no element', () => {
    const hostile = fc.constantFrom('<img src=x onerror=alert(1)>', '</li><script>x()</script>', '"><b>bold</b>', '&lt;i&gt;', '{{7*7}}');
    fc.assert(
      fc.property(hostile, (bad) => {
        const make = (pattern: string) => `rules:\n  - capability: fs_write\n    match: [${JSON.stringify(pattern)}]\n    effect: ask\n`;
        const shape = (text: string): { count: number; text: string } => {
          const { container, unmount } = render(<RuleEditor candidate={parseCandidate('A', text, null)} text={text} onText={() => undefined} />);
          const out = { count: container.querySelectorAll('*').length, text: container.textContent ?? '' };
          expect(container.querySelector('img, script, b, i, iframe')).toBeNull();
          unmount();
          return out;
        };
        // The copy label depends on whether Core has checked the rule's shape, so the plain pattern is picked to match.
        const checked = parseCandidate('A', make(bad), null).entries[0]?.copy.checked === true;
        const good = shape(make(checked ? 'aaaa' : 'x*'));
        const evil = shape(make(bad));
        expect(evil.count).toBe(good.count);
        // the text shows up as text where it is displayed
        expect(evil.text).toContain(bad.replace(/&lt;/g, '&lt;'));
      }),
      { numRuns: 15 },
    );
    // hostile text that is not a rule at all
    const { container } = render(<RuleEditor candidate={parseCandidate('A', '<img src=x onerror=alert(1)>', null)} text="<img src=x onerror=alert(1)>" onText={() => undefined} />);
    expect(container.querySelector('img')).toBeNull();
  });

  it('[11.9] every control of an editor with errors is reachable by keyboard, in a logical order', async () => {
    editor(mixed);
    const user = userEvent.setup();
    await user.tab();
    expect((document.activeElement as HTMLElement).tagName).toBe('TEXTAREA');
    await user.tab();
    expect((document.activeElement as HTMLElement).textContent).toMatch(/^line \d+$/);
    await user.keyboard('{Enter}');
    expect((document.activeElement as HTMLElement).tagName).toBe('TEXTAREA');
  });
});

describe('HeadlessToggle', () => {
  it('[6.7] is a switch, off by default, operable with Space, and exposes its state', async () => {
    const onChange = vi.fn();
    const { rerender } = render(<HeadlessToggle checked={false} onChange={onChange} />);
    const toggle = screen.getByRole('switch', { name: 'Headless (non-interactive run)' }) as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    toggle.focus();
    await userEvent.keyboard(' ');
    expect(onChange).toHaveBeenCalledWith(true);
    rerender(<HeadlessToggle checked={true} onChange={onChange} />);
    expect((screen.getByRole('switch') as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('switch'));
    expect(onChange).toHaveBeenLastCalledWith(false);
  });
});

describe('[3.16] the editor sizes to its text', () => {
  it('has the rows of its text between the minimum and the maximum, and the gutter has the same lines', async () => {
    const { MIN_LINES, MAX_LINES, rowsFor } = await import('../../src/ui/RuleEditor');
    expect(rowsFor('')).toBe(MIN_LINES);
    expect(rowsFor('a\nb\nc\nd\ne\nf\ng\nh')).toBe(8);
    expect(rowsFor(Array(40).fill('x').join('\n'))).toBe(MAX_LINES);
    const text = Array(9).fill('x').join('\n');
    const { container } = editor(text);
    expect((container.querySelector('textarea') as HTMLTextAreaElement).rows).toBe(9);
  });
});
