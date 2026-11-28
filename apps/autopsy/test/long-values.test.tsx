// Task 35: long values in the Drawer, and where a jump puts the Marker.
import { cleanup, render, screen } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import { ArgumentsView } from '../src/components/ArgumentsView';
import { LongText, MAX_LINES } from '../src/components/LongText';
import { RAW_CLAMP_CHARS, Raw } from '../src/components/Raw';
import { PLACE_AT, scrollToPlace } from '../src/nav/window';
import { renderAt } from './support/render';

afterEach(cleanup);
const lines = (n: number) => Array.from({ length: n }, (_, i) => `line ${i + 1}`).join('\n');

describe('long text', () => {
  it('[6.17] a 40-line value shows 12 lines and "Show all (40 lines)", then all of them and "Show fewer"', async () => {
    render(<LongText text={lines(40)} />);
    expect(document.querySelector('pre')!.textContent!.split('\n')).toHaveLength(MAX_LINES);
    await userEvent.click(screen.getByRole('button', { name: 'Show all (40 lines)' }));
    expect(document.querySelector('pre')!.textContent!.split('\n')).toHaveLength(40);
    expect(screen.getByRole('button', { name: 'Show fewer' }).getAttribute('aria-expanded')).toBe('true');
    await userEvent.click(screen.getByRole('button', { name: 'Show fewer' }));
    expect(document.querySelector('pre')!.textContent!.split('\n')).toHaveLength(MAX_LINES);
  });

  it('[6.17] a 12-line value has no button, and a 13-line value has one', () => {
    render(<LongText text={lines(12)} />);
    expect(screen.queryByRole('button')).toBeNull();
    cleanup();
    render(<LongText text={lines(13)} />);
    expect(screen.getByRole('button', { name: 'Show all (13 lines)' })).not.toBeNull();
  });

  it('[6.17, 6.14] markup in a value stays text, and line breaks are real, not escaped', () => {
    const hostile = '<img src=x onerror=alert(1)>\nsecond line';
    render(<LongText text={hostile} />);
    expect(document.querySelector('img')).toBeNull();
    expect(document.querySelector('pre')!.textContent).toBe(hostile);
    expect(document.querySelector('pre')!.textContent).not.toContain('\\n');
  });

  it('P-35 [6.17] for any text the block shows at most 12 lines, and every line is one of the text\'s lines in order', () => {
    fc.assert(
      fc.property(fc.string({ unit: fc.constantFrom('a', 'b', '\n', ' ', '"') }), (text) => {
        const { container, unmount } = render(<LongText text={text} />);
        const shown = container.querySelector('pre')!.textContent!;
        const all = text.split('\n');
        expect(shown.split('\n').length).toBeLessThanOrEqual(MAX_LINES);
        expect(shown).toBe(all.slice(0, MAX_LINES).join('\n'));
        expect((container.querySelector('button') !== null)).toBe(all.length > MAX_LINES);
        unmount();
        return true;
      }),
      { numRuns: 60 },
    );
  });
});

describe('arguments', () => {
  it('[6.17] a string with line breaks is a block of real lines; other values are JSON; an empty object is {}', () => {
    render(<ArgumentsView args={{ path: '/p/a.ts', text: lines(30), count: 3, nested: { a: [1, 2] } }} />);
    const blocks = [...document.querySelectorAll('pre')].map((p) => p.textContent!);
    expect(blocks[0]).toBe('/p/a.ts');
    expect(blocks[1]!.split('\n')).toHaveLength(MAX_LINES);
    expect(blocks[2]).toBe('3');
    expect(JSON.parse(blocks[3]!)).toEqual({ a: [1, 2] });
    expect(screen.getByRole('button', { name: 'Show all (30 lines)' })).not.toBeNull();
    cleanup();
    render(<ArgumentsView args={{}} />);
    expect(document.querySelector('pre')!.textContent).toBe('{}');
  });

  it('[6.17] an fs_write with a 200-line file keeps Linked events and the Source record on the page', () => {
    const body = lines(200);
    const record = (n: number, payload: Record<string, unknown>) => JSON.stringify({ id: `i${n}`, timestamp: `2026-01-01T00:00:0${n}.000Z`, payload });
    const text = [
      record(1, { type: 'tool_call', toolCallId: 'c1', toolName: 'fs_write', args: { path: '/workspace/project/a.ts', text: body } }),
      record(2, { type: 'tool_result', toolCallId: 'c1', actionType: 'create', success: true }),
    ].join('\n');
    renderAt(text, 's.jsonl', 0);
    const drawer = document.querySelector('.drawer')!;
    expect(drawer.querySelector('section.linked')).not.toBeNull();
    expect(drawer.querySelector('section.raw')).not.toBeNull();
    const shown = [...drawer.querySelectorAll('.facts pre')].map((p) => p.textContent!).join('\n');
    expect(shown.match(/^line \d+$/gm)).toHaveLength(MAX_LINES);
    expect(screen.getByRole('button', { name: 'Show all (200 lines)' })).not.toBeNull();
  });
});

describe('the source record block', () => {
  const pointer = { label: 's.jsonl', unit: 'line', position: 1 } as const;
  it('[6.17] a record over the limit is clamped with "Show all", a short one is not', async () => {
    const long = JSON.stringify({ payload: { text: 'x'.repeat(RAW_CLAMP_CHARS + 50) } });
    render(<Raw text={long} pointer={pointer} />);
    expect(document.querySelector('pre')!.classList.contains('is-clamped')).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: /^Show all \(/ }));
    expect(document.querySelector('pre')!.classList.contains('is-clamped')).toBe(false);
    expect(document.querySelector('pre')!.textContent).toBe(long);
    expect(screen.getByRole('button', { name: 'Show fewer' })).not.toBeNull();
    cleanup();
    render(<Raw text={JSON.stringify({ a: 1 })} pointer={pointer} />);
    expect(document.querySelector('pre')!.classList.contains('is-clamped')).toBe(false);
    expect(screen.queryByRole('button', { name: /Show all/ })).toBeNull();
  });
});

describe('where a jump puts the Marker', () => {
  const pitch = 144;
  it('[5.13] the middle of the target lands at 40 % of the track', () => {
    const offset = scrollToPlace(0, 1000, pitch, 20, 100);
    expect((20 * pitch + pitch / 2 - offset) / 1000).toBeCloseTo(PLACE_AT, 2);
  });

  it('[5.13] near the start and the end it goes as far as the track allows', () => {
    expect(scrollToPlace(500, 1000, pitch, 1, 100)).toBe(0);
    const end = scrollToPlace(0, 1000, pitch, 99, 100);
    expect(end).toBe(100 * pitch - 1000);
  });

  it('[5.13] a Marker already between 30 % and 50 % stays, and one flush against the right edge moves', () => {
    expect(scrollToPlace(2000, 1000, pitch, Math.floor((2000 + 400) / pitch), 100)).toBe(2000);
    const flush = Math.floor((2000 + 1000 - pitch) / pitch);
    expect(scrollToPlace(2000, 1000, pitch, flush, 100)).not.toBe(2000);
  });

  it('[5.13] a bad size gives the offset back', () => {
    expect(scrollToPlace(7, 0, pitch, 3, 10)).toBe(7);
    expect(scrollToPlace(7, 100, 0, 3, 10)).toBe(7);
    expect(scrollToPlace(7, 100, pitch, 3, 0)).toBe(7);
    expect(scrollToPlace(7, 100, pitch, Number.NaN, 10)).toBe(7);
  });

  it('P-36 [5.13] for any target and track the offset is inside the track, and the target is inside the window when it fits', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 5000 }), fc.integer({ min: 200, max: 3000 }), fc.integer({ min: 1, max: 5000 }), fc.integer({ min: 0, max: 400000 }), (idx, viewport, count, offset) => {
        const index = idx % count;
        const next = scrollToPlace(offset, viewport, pitch, index, count);
        const longest = Math.max(0, count * pitch - viewport);
        if (next !== offset) {
          expect(next).toBeGreaterThanOrEqual(0);
          expect(next).toBeLessThanOrEqual(longest);
          expect(index * pitch).toBeGreaterThanOrEqual(next);
          expect(index * pitch + pitch).toBeLessThanOrEqual(next + viewport);
        }
        return true;
      }),
    );
  });
});
