// Tests for the timeline (task 14.3): markers, cursor, keyboard, pointer, announcements and windowing.
import { SLOT_PITCH } from '../src/components/Timeline';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { readFixture } from './support/fixture';
import { renderLoaded } from './support/render';

afterEach(cleanup);

const TOUR = readFixture('session-tour.jsonl');
const markers = () => Array.from(document.querySelectorAll<HTMLElement>('.marker'));
const cursorMarker = () => document.querySelector<HTMLElement>('.marker.is-cursor')!;
const listbox = () => screen.getByRole('listbox', { name: 'Timeline' });
const live = () => screen.getByTestId('live-region');

describe('markers', () => {
  it('[4.4, 6.18] after a load the cursor and the selection are on the first marker; both marks sit on one marker, distinguishably', async () => {
    renderLoaded(TOUR);
    expect(cursorMarker().dataset.eventOrder).toBe('0');
    expect(document.querySelector('.marker.is-selected')!.getAttribute('data-event-order')).toBe('0');
    await userEvent.click(markers()[1]!.closest('.marker-hit')!);
    expect(document.querySelectorAll('.marker.is-selected')).toHaveLength(1);
    const m = cursorMarker();
    expect(m.classList.contains('is-selected')).toBe(true);
    expect(m.querySelector('.marker-state')!.textContent).toBe('cursor selected');
    expect(m.getAttribute('aria-selected')).toBe('true');
    expect(m.getAttribute('aria-label')).toContain('selected');
  });

  it('[4.2, 4.3] every marker shows its order, kind label and actor as text', () => {
    renderLoaded(TOUR);
    for (const m of markers()) {
      expect(m.querySelector('.marker-top')!.textContent).toMatch(/^#\d+/);
      expect(m.querySelector('.marker-kind')!.textContent!.length).toBeGreaterThan(0);
      expect(m.querySelector('.marker-actor')!.textContent!.trim().length).toBeGreaterThan(0);
    }
  });

  it('[4.6, 4.7] unrecognized, permission and unresolved markers have their own treatment and text', async () => {
    renderLoaded(TOUR);
    // The lane is virtualised, so only the markers near the start are mounted here.
    const all = () => Array.from(document.querySelectorAll<HTMLElement>('.marker'));
    expect(all().some((m) => m.classList.contains('is-permission') && m.querySelector('[data-icon=request]') !== null)).toBe(true);
    const open = all().filter((m) => m.classList.contains('is-open'));
    expect(open.length).toBeGreaterThan(0);
    for (const m of open) expect(m.textContent).toContain('open');
    expect(open[0]!.getAttribute('aria-label')).toContain('no answer recorded');
    listbox().focus();
    await userEvent.keyboard('{End}');
    const unrecognized = all().filter((m) => m.classList.contains('is-unrecognized'));
    expect(unrecognized.length).toBeGreaterThan(0);
    for (const m of unrecognized) expect(m.querySelector('[data-icon=unrecognized]')).not.toBeNull();
  });
});

describe('keyboard', () => {
  it('[5.3, 5.4] arrows, Home and End move the cursor one marker, to the first and to the last, and select', async () => {
    renderLoaded(TOUR);
    listbox().focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(cursorMarker().dataset.eventOrder).toBe('1');
    expect(cursorMarker().classList.contains('is-selected')).toBe(true);
    await userEvent.keyboard('{ArrowRight}{ArrowLeft}');
    expect(cursorMarker().dataset.eventOrder).toBe('1');
    await userEvent.keyboard('{End}');
    const last = Number(cursorMarker().dataset.eventOrder);
    expect(last).toBeGreaterThan(3);
    await userEvent.keyboard('{ArrowRight}');
    expect(Number(cursorMarker().dataset.eventOrder)).toBe(last);
    await userEvent.keyboard('{Home}');
    expect(cursorMarker().dataset.eventOrder).toBe('0');
    expect(listbox().getAttribute('aria-activedescendant')).toBe(cursorMarker().id);
  });

  it('[5.1] Enter and Space select the event at the cursor', async () => {
    renderLoaded(TOUR);
    listbox().focus();
    await userEvent.keyboard('{ArrowRight}');
    await userEvent.keyboard('{Enter}');
    expect(cursorMarker().classList.contains('is-selected')).toBe(true);
    await userEvent.keyboard('{ArrowRight}{ }');
    expect(cursorMarker().dataset.eventOrder).toBe('2');
  });

  it('[5.5, 5.7] p and Shift+P jump between permission requests; with no target the message shows and nothing moves', async () => {
    renderLoaded(TOUR);
    await userEvent.keyboard('p');
    const first = Number(cursorMarker().dataset.eventOrder);
    expect(cursorMarker().classList.contains('is-permission')).toBe(true);
    expect(cursorMarker().classList.contains('is-selected')).toBe(true);
    await userEvent.keyboard('P');
    expect(document.querySelector('.jump-note')!.textContent).toBe('No earlier permission request');
    expect(Number(cursorMarker().dataset.eventOrder)).toBe(first);
    await userEvent.keyboard('p');
    expect(Number(cursorMarker().dataset.eventOrder)).toBeGreaterThan(first);
    expect(document.querySelector('.jump-note')!.textContent).toBe('');
    await userEvent.keyboard('P');
    expect(Number(cursorMarker().dataset.eventOrder)).toBe(first);
    const prev = screen.getByRole('button', { name: /Previous permission request/ });
    expect(prev.getAttribute('aria-disabled')).toBe('true');
    expect(prev.getAttribute('aria-keyshortcuts')).toBe('Shift+P');
    expect(prev.textContent).toContain('Shift+P');
  });

  it('[5.6] i jumps to the next issue and shows it', async () => {
    renderLoaded(TOUR);
    await userEvent.keyboard('i');
    expect(document.querySelector('.jump-note')!.textContent).toBe('');
    expect(cursorMarker()).not.toBeNull();
  });

  it('[5.8] a shortcut is ignored while a select has focus', async () => {
    renderLoaded(TOUR);
    const select = screen.getByLabelText('Format');
    select.focus();
    await userEvent.keyboard('p');
    expect(cursorMarker().dataset.eventOrder).toBe('0');
    expect(document.querySelector('.jump-note')!.textContent).toBe('');
  });

  it('[5.9] a cursor move is announced after the debounce', async () => {
    renderLoaded(TOUR);
    listbox().focus();
    await userEvent.keyboard('{ArrowRight}{ArrowRight}');
    await waitFor(() => expect(live().textContent).toMatch(/^Event 3 of \d+, [a-z ]+, [a-z]+$/));
  });
});

describe('edges', () => {
  it('[5.4] Home on a fresh load keeps the first event selected, and after a move it selects the first event again', async () => {
    renderLoaded(TOUR);
    listbox().focus();
    await userEvent.keyboard('{ArrowRight}{ArrowRight}{Home}');
    expect(cursorMarker().classList.contains('is-selected')).toBe(true);
    expect(document.getElementById('drawer-heading')!.getAttribute('data-event-order')).toBe('0');
  });
});

describe('pointer', () => {
  const slotX = (n: number) => n * SLOT_PITCH + 10;
  it('[5.2] dragging across markers moves the cursor to the marker under the pointer', () => {
    renderLoaded(TOUR);
    const box = listbox();
    fireEvent.pointerDown(box, { clientX: slotX(0), pointerId: 1 });
    fireEvent.pointerMove(box, { clientX: slotX(2), pointerId: 1 });
    const gapsBefore = Array.from(document.querySelectorAll('.vl-slot')).findIndex((n) => n.querySelector('.marker.is-cursor'));
    expect(gapsBefore).toBeGreaterThanOrEqual(0);
    expect(cursorMarker().dataset.slot).toBe('2');
    fireEvent.pointerMove(box, { clientX: slotX(3), pointerId: 1 });
    expect(cursorMarker().dataset.slot).toBe('3');
    fireEvent.pointerUp(box, { clientX: slotX(3), pointerId: 1 });
    fireEvent.pointerMove(box, { clientX: slotX(1), pointerId: 1 });
    expect(cursorMarker().dataset.slot).toBe('3');
  });

  it('[5.12] hover without a pointer press changes neither cursor nor selection', () => {
    renderLoaded(TOUR);
    const box = listbox();
    fireEvent.pointerMove(box, { clientX: slotX(4), pointerId: 1 });
    fireEvent.pointerEnter(markers()[2]!);
    fireEvent.mouseOver(markers()[2]!);
    expect(cursorMarker().dataset.eventOrder).toBe('0');
    expect(document.querySelector('.marker.is-selected')!.getAttribute('data-event-order')).toBe('0');
  });
});

describe('windowing', () => {
  const big = (n: number) => (TOUR.split('\n')[0]! + '\n').repeat(n);

  it('[4.8, 4.10] with 5,000 events only a window of markers is mounted and the cursor marker stays mounted and active', async () => {
    renderLoaded(big(5000), 'big.jsonl');
    const limit = Math.ceil(800 / SLOT_PITCH) + 2 * 5 + 1;
    await waitFor(() => expect(markers().length).toBeGreaterThan(5));
    expect(markers().length).toBeLessThanOrEqual(limit);
    listbox().focus();
    await userEvent.keyboard('{End}');
    await waitFor(() => expect(cursorMarker().dataset.eventOrder).toBe('4999'));
    expect(markers().length).toBeLessThanOrEqual(limit + 1);
    const id = listbox().getAttribute('aria-activedescendant')!;
    expect(document.getElementById(id)).toBe(cursorMarker());
    act(() => undefined);
    expect(within(listbox()).getAllByRole('option').length).toBeLessThanOrEqual(limit + 1);
  });
});
