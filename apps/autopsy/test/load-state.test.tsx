// Task 36: the first Event on load, focus rings, and the Options popover.
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { bundledSamples } from '../src/core';
import { sampleOptions } from '../src/load/options';
import { PROGRAMMATIC_FOCUS_ONLY, checkFocus, parseRules } from './support/css-checks';
import { renderApp } from './support/render';

afterEach(cleanup);
const incident = bundledSamples.find((b) => b.id === 'incident-gitignore')!;
const heading = () => document.getElementById('summary-heading')!;
const drawerHeading = () => document.getElementById('drawer-heading')!;
const options = () => document.querySelector<HTMLDetailsElement>('details.options')!;
const css = readFileSync(resolve(process.cwd(), 'src/styles/app.css'), 'utf8');

async function open(id: string) {
  await userEvent.selectOptions(screen.getByLabelText('Sample'), id);
  await waitFor(() => expect(heading().textContent).toBe(bundledSamples.find((b) => b.id === id)!.fileLabel));
}

describe('a first Event on load', () => {
  it('[6.18] opening a sample shows its first Event in the Drawer, and a later sample shows its own', async () => {
    renderApp();
    await open(incident.id);
    expect(drawerHeading().getAttribute('data-event-order')).toBe('0');
    expect(document.querySelector('.drawer')!.textContent).not.toContain('No event is selected');
    await userEvent.click(screen.getByRole('button', { name: 'Go to it' }));
    expect(drawerHeading().getAttribute('data-event-order')).toBe('10');
    const other = sampleOptions().find((o) => o.id !== incident.id && o.origin === 'fixture')!;
    await userEvent.selectOptions(screen.getByLabelText('Sample'), other.id);
    await waitFor(() => expect(heading().textContent).toBe(other.fileLabel));
    expect(drawerHeading().getAttribute('data-event-order')).toBe('0');
  });

  it('[6.18] after a sample switch the file name heading has focus', async () => {
    renderApp();
    await open(incident.id);
    await waitFor(() => expect(document.activeElement).toBe(heading()));
  });
});

describe('focus rings', () => {
  it('[11.9] no rule draws an outline on :focus alone, and the file name heading draws none even for :focus-visible', () => {
    for (const r of parseRules(css)) {
      if (/:focus(?![-\w])/.test(r.selector) && /\boutline\s*:\s*(?!none|0)\S/.test(r.body)) throw new Error(`outline on :focus in "${r.selector}"`);
    }
    const rule = parseRules(css).find((r) => r.selector.trim() === PROGRAMMATIC_FOCUS_ONLY);
    expect(rule?.body).toMatch(/outline\s*:\s*none/);
    expect(checkFocus(css)).toEqual([]);
  });

  it('[11.9] the exemption is only the one heading: another outline removal still fails the check', () => {
    expect(checkFocus(`${css}\n.other:focus-visible { outline: none; }`)).not.toEqual([]);
  });

  it('[11.9] the heading is not a tab stop but can take script focus', async () => {
    renderApp();
    expect(heading().getAttribute('tabindex')).toBe('-1');
  });
});

describe('the Options popover', () => {
  async function opened() {
    renderApp();
    await userEvent.click(screen.getByText('Options'));
    expect(options().open).toBe(true);
  }

  it('[11.10] a click outside it closes it, and a click inside does not', async () => {
    await opened();
    await userEvent.click(screen.getByLabelText('Format'));
    expect(options().open).toBe(true);
    fireEvent.pointerDown(document.body);
    expect(options().open).toBe(false);
  });

  it('[11.10] Escape closes it and puts focus back on its button', async () => {
    await opened();
    await userEvent.keyboard('{Escape}');
    expect(options().open).toBe(false);
    expect(document.activeElement).toBe(options().querySelector('summary'));
  });

  it('[11.10] Escape with it closed does nothing to focus', async () => {
    renderApp();
    screen.getByLabelText('Sample').focus();
    await userEvent.keyboard('{Escape}');
    expect(document.activeElement).toBe(screen.getByLabelText('Sample'));
  });

  it('[11.10] choosing a sample closes it', async () => {
    await opened();
    // The select is outside the popover; a keyboard change has no pointer press, so the sample change itself must close it.
    const select = screen.getByLabelText('Sample') as HTMLSelectElement;
    options().open = true;
    fireEvent.change(select, { target: { value: incident.id } });
    await waitFor(() => expect(heading().textContent).toBe(incident.fileLabel));
    await waitFor(() => expect(options().open).toBe(false));
  });
});
