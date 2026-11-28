import { expect } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';

export interface TableRow {
  readonly index: number;
  readonly request: string;
  readonly a: string;
  readonly b: string;
  readonly isPoint: boolean;
  readonly dimmed: boolean;
  readonly recorded: string | null;
}

// What the results table shows, row by row, read from the DOM.
export function tableRows(): TableRow[] {
  return [...document.querySelectorAll<HTMLElement>('tr.result-row')].map((tr) => ({
    index: Number(tr.dataset['rowIndex']),
    request: tr.querySelector('.request-words')?.textContent ?? '',
    a: tr.querySelectorAll('[data-word]')[0]?.getAttribute('data-word') ?? '',
    b: tr.querySelectorAll('[data-word]')[1]?.getAttribute('data-word') ?? '',
    isPoint: tr.dataset['point'] === 'true',
    dimmed: tr.dataset['dimmed'] === 'true',
    recorded: tr.querySelector('.recorded')?.textContent ?? null,
  }));
}

export const upload = async (file: File): Promise<void> => userEvent.upload(screen.getByLabelText('Log file'), file);
export const sessionLine = (): HTMLElement => document.getElementById('session-line') as HTMLElement;

// Waits until a load has finished and the loader holds focus (a later focus move would take it from a test that types).
export async function loaded(): Promise<void> {
  await waitFor(() => expect(document.activeElement).toBe(sessionLine()));
}

export function setText(name: 'A' | 'B', text: string): void {
  fireEvent.input(screen.getByLabelText(`Rule set ${name} (permissions.yaml)`), { target: { value: text } });
}

export const rule = (capability: string, effect: string, match?: readonly string[], exclude?: readonly string[]): string =>
  `  - capability: ${capability}\n${match === undefined ? '' : `    match: [${match.map((m) => JSON.stringify(m)).join(', ')}]\n`}${exclude === undefined ? '' : `    exclude: [${exclude.map((m) => JSON.stringify(m)).join(', ')}]\n`}    effect: ${effect}\n`;
export const rules = (...items: string[]): string => `rules:\n${items.join('')}`;

// The accessible name of a control, by the parts of the algorithm that this page uses: aria-labelledby, aria-label, a
// label element (wrapping or `for`), the text content of a button, summary or link, then the title.
export function accessibleName(el: Element): string {
  const text = (node: Element | null): string => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const labelledby = el.getAttribute('aria-labelledby');
  if (labelledby !== null) return labelledby.split(/\s+/).map((id) => text(document.getElementById(id))).join(' ').trim();
  const label = el.getAttribute('aria-label');
  if (label !== null && label.trim() !== '') return label.trim();
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
    const labels = [...(el.labels ?? [])].map((l) => text(l)).join(' ').trim();
    if (labels !== '') return labels;
  } else {
    const content = text(el);
    if (content !== '') return content;
  }
  return (el.getAttribute('title') ?? '').trim();
}

// The verdict chips: each one is the disclosure button for its explanation (4.7).
export const whyButtons = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('button.verdict[aria-controls^="why-"]')];
