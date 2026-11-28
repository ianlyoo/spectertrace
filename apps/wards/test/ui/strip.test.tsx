import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Point } from '../../src/model/point';
import type { StripRow } from '../../src/model/strip';
import { Strip } from '../../src/ui/Strip';
import { installLayoutStubs } from '../support/guards';
import type { LayoutStubs } from '../support/guards';

const same: StripRow = { comparable: true, differs: false };
const differs: StripRow = { comparable: true, differs: true };
const not: StripRow = { comparable: false, differs: false };
const ROWS: StripRow[] = [same, same, differs, same, not, same];
const POINT: Point = { index: 2, reason: 'differ' };

let stubs: LayoutStubs | undefined;
afterEach(() => stubs?.restore());

describe('Strip', () => {
  it('[7.8] Enter on a cell calls the handler with the row index and changes nothing else', async () => {
    const onActivate = vi.fn();
    const { container } = render(<Strip rows={ROWS} point={POINT} onActivate={onActivate} capacity={10} />);
    // Focus moves the roving tabindex, which is the one change that focusing a cell makes.
    const state = (): string => container.innerHTML.replace(/ tabindex="-?\d"/g, '');
    const before = state();
    screen.getByRole('button', { name: /request 3 of 6/ }).focus();
    await userEvent.keyboard('{Enter}');
    expect(onActivate).toHaveBeenCalledWith(2);
    await userEvent.keyboard(' ');
    expect(onActivate).toHaveBeenCalledTimes(2);
    expect(state()).toBe(before);
  });

  it('[7.8] there is no draggable, no selected state and no pointer-move handling', () => {
    const { container } = render(<Strip rows={ROWS} point={POINT} onActivate={() => undefined} capacity={10} />);
    expect(container.querySelector('[draggable], [aria-selected], [aria-pressed], [aria-checked]')).toBeNull();
    const source = require_text('src/ui/Strip.tsx');
    expect(source).not.toMatch(/onPointerMove|onMouseMove|onDrag|onTouchMove|draggable|aria-selected/);
  });

  it('[7.10] the arrow keys move focus, and the roving tabindex keeps one stop', async () => {
    render(<Strip rows={ROWS} point={POINT} onActivate={() => undefined} capacity={10} />);
    const buttons = screen.getAllByRole('button');
    expect(buttons.map((b) => b.tabIndex)).toEqual([0, -1, -1, -1, -1, -1]);
    const user = userEvent.setup();
    await user.tab();
    expect(document.activeElement).toBe(buttons[0]);
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(document.activeElement).toBe(buttons[2]);
    expect(buttons.map((b) => b.tabIndex)).toEqual([-1, -1, 0, -1, -1, -1]);
    await user.keyboard('{ArrowLeft}');
    expect(document.activeElement).toBe(buttons[1]);
    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(document.activeElement).toBe(buttons[0]);
    await user.keyboard('{End}');
    for (let i = 0; i < 12; i += 1) await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(buttons[5]);
  });

  it('[7.10] the names include the position and the label; a capacity below N groups the cells', () => {
    const { rerender } = render(<Strip rows={ROWS} point={null} onActivate={() => undefined} capacity={10} />);
    expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'request 1 of 6: same',
      'request 2 of 6: same',
      'request 3 of 6: differs',
      'request 4 of 6: same',
      'request 5 of 6: not comparable',
      'request 6 of 6: same',
    ]);
    rerender(<Strip rows={ROWS} point={null} onActivate={() => undefined} capacity={2} />);
    expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['request 1 to 3 of 6: differs', 'request 4 to 6 of 6: not comparable']);
  });

  it('[7.10] a group leads to the first row with its own label', async () => {
    const onActivate = vi.fn();
    render(<Strip rows={ROWS} point={null} onActivate={onActivate} capacity={2} />);
    await userEvent.click(screen.getByRole('button', { name: /request 4 to 6/ }));
    expect(onActivate).toHaveBeenLastCalledWith(4);
    await userEvent.click(screen.getByRole('button', { name: /request 1 to 3/ }));
    expect(onActivate).toHaveBeenLastCalledWith(2);
  });

  it('[7.10] the capacity comes from the container width: 14 px for each cell', () => {
    stubs = installLayoutStubs(42);
    render(<Strip rows={ROWS} point={null} onActivate={() => undefined} />);
    expect(screen.getAllByRole('button')).toHaveLength(3);
    stubs.restore();
    stubs = installLayoutStubs(0);
    const { container } = render(<Strip rows={ROWS} point={null} onActivate={() => undefined} />);
    // an unknown width gives one cell per row
    expect(container.querySelectorAll('button')).toHaveLength(6);
  });

  it('[7.2] the point cell is marked with its reason, as text', () => {
    const { container } = render(<Strip rows={ROWS} point={POINT} onActivate={() => undefined} capacity={10} />);
    const cell = container.querySelector('.is-point') as HTMLElement;
    expect(cell.getAttribute('aria-label')).toBe('request 3 of 6: differs; A and B differ here');
    expect(container.querySelector('.strip-note')?.textContent).toBe('Divergence point, request 3: A and B differ here');
    const { container: other } = render(<Strip rows={ROWS} point={{ index: 4, reason: 'unanswered' }} onActivate={() => undefined} capacity={10} />);
    expect(other.querySelector('.strip-note')?.textContent).toContain('the call does not run here, because nobody could answer');
  });

  it('[7.4] the cells after the point show the fixed label only', () => {
    const { container } = render(<Strip rows={ROWS} point={POINT} onActivate={() => undefined} capacity={10} />);
    const dimmed = [...container.querySelectorAll('.is-dimmed')];
    expect(dimmed).toHaveLength(3);
    for (const d of dimmed) {
      expect(d.getAttribute('aria-label')).toMatch(/: outcome unknown from here$/);
      expect((d as HTMLElement).dataset['label']).toBe('outcome unknown from here');
    }
  });

  it('[11.9] Tab order puts the strip last, with one stop', async () => {
    render(
      <>
        <button type="button">first</button>
        <Strip rows={ROWS} point={POINT} onActivate={() => undefined} capacity={10} />
      </>,
    );
    const user = userEvent.setup();
    const seen: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      await user.tab();
      seen.push((document.activeElement as HTMLElement).getAttribute('aria-label') ?? (document.activeElement as HTMLElement).textContent ?? '');
    }
    expect(seen[0]).toBe('first');
    expect(seen[1]).toBe('request 1 of 6: same');
    // the next Tab leaves the strip, and the page: the strip is the last stop
    expect(document.activeElement).toBe(document.body);
    expect(seen).toHaveLength(3);
  });
});

describe('Strip cells (design 5.1)', () => {
  const toned = (a: 'allow' | 'ask' | 'deny', b: 'allow' | 'ask' | 'deny', over: Partial<StripRow> = {}) => ({ comparable: true, differs: a !== b, ...over, a: { tone: a }, b: { tone: b } });
  const ROWS_T = [toned('allow', 'allow'), toned('ask', 'allow'), toned('deny', 'allow'), toned('allow', 'deny')];

  it('[7.1, 11.15] each cell is split in two halves with the tones of A and of B, and no text glyph', () => {
    const { container } = render(<Strip rows={ROWS_T} point={{ index: 1, reason: 'differ' }} onActivate={() => undefined} capacity={10} />);
    const halves = [...container.querySelectorAll('.strip-cell')].map((c) => [...c.querySelectorAll('.half')].map((h) => h.className.replace('half half-', '')));
    expect(halves).toEqual([['allow', 'allow'], ['ask', 'allow'], ['unknown', 'unknown'], ['unknown', 'unknown']]);
    for (const c of container.querySelectorAll('.strip-cell')) expect(c.textContent).not.toMatch(/[=\u2260\u25B2\u2026?]/);
  });

  it('[7.2] the point cell has the accent class and a drawn caret; no other cell has one', () => {
    const { container } = render(<Strip rows={ROWS_T} point={{ index: 1, reason: 'differ' }} onActivate={() => undefined} capacity={10} />);
    const carets = [...container.querySelectorAll('.strip-caret')];
    expect(carets).toHaveLength(1);
    expect(carets[0]?.closest('.strip-cell')?.classList.contains('is-point')).toBe(true);
  });

  it('[7.1] a cell shows its request number when there is room, and not when the cells are narrow', () => {
    stubs = installLayoutStubs(400);
    const { container } = render(<Strip rows={ROWS_T} point={null} onActivate={() => undefined} />);
    expect([...container.querySelectorAll('.strip-num')].map((n) => n.textContent)).toEqual(['1', '2', '3', '4']);
    stubs.restore();
    stubs = installLayoutStubs(60);
    const { container: tight } = render(<Strip rows={ROWS_T} point={null} onActivate={() => undefined} />);
    expect(tight.querySelectorAll('.strip-num')).toHaveLength(0);
  });

  it('[7.10] a group takes the halves of the row it leads to', () => {
    const { container } = render(<Strip rows={ROWS_T} point={null} onActivate={() => undefined} capacity={2} />);
    const cells = [...container.querySelectorAll('.strip-cell')];
    expect(cells).toHaveLength(2);
    expect([...cells[0]!.querySelectorAll('.half')].map((h) => h.className)).toEqual(['half half-ask', 'half half-allow']);
  });
});

function require_text(file: string): string {
  return readFileSync(resolve(process.cwd(), file), 'utf8');
}
