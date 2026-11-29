import { cleanup, screen, waitFor, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { bundledSamples } from '../src/core';
import { INCIDENT_SAMPLE_ID, REPO_URL, WARDS_HREF } from '../src/app/constants';
import { optionText, sampleOptions } from '../src/load/options';
import { readFixture } from './support/fixture';
import { dragEvent, fileOf, renderApp } from './support/render';
import { act } from '@testing-library/preact';

afterEach(cleanup);
const heading = () => document.getElementById('summary-heading')!;
const sampleSelect = () => screen.getByLabelText('Sample') as HTMLSelectElement;
const fileInput = () => document.querySelector('input[type=file]') as HTMLInputElement;

describe('top bar', () => {
  it('[10.11] the Sample select shows the loaded sample, and is empty for a file', async () => {
    renderApp();
    expect(sampleSelect().value).toBe('');
    const o = sampleOptions().find((s) => s.id !== INCIDENT_SAMPLE_ID)!;
    await userEvent.selectOptions(sampleSelect(), o.id);
    await waitFor(() => expect(heading().textContent).toBe(o.fileLabel));
    expect(sampleSelect().value).toBe(o.id);
    expect(sampleSelect().selectedOptions[0]!.textContent).toBe(optionText(o));
    await userEvent.upload(fileInput(), fileOf('mine.jsonl', readFixture('session-tour.jsonl')));
    await waitFor(() => expect(heading().textContent).toBe('mine.jsonl'));
    expect(sampleSelect().value).toBe('');
  });

  it('[10.7] provenance, format and counts sit in the header', async () => {
    renderApp();
    await userEvent.selectOptions(sampleSelect(), INCIDENT_SAMPLE_ID);
    await waitFor(() => expect(heading().textContent).toBe('incident-gitignore.jsonl'));
    const header = document.querySelector('header')!;
    expect(header.querySelector('.provenance')!.textContent).toBe('synthetic');
    expect(header.querySelector('.format')!.textContent).toMatch(/^Format: /);
    expect(header.querySelector('.counts')!.textContent).toMatch(/16 events/);
  });

  it('[10.10] the file input is a hidden-by-CSS control inside a button-like label, and keeps a name', () => {
    renderApp();
    const input = fileInput();
    expect(input.classList.contains('file-input')).toBe(true);
    expect(input.closest('label')!.classList.contains('btn')).toBe(true);
    expect(input.getAttribute('aria-label')).toBe('Open a log file');
  });

  it('[11.3] links go to Wards (relative) and to the source; every control has a name', () => {
    renderApp();
    const header = document.querySelector('header')!;
    expect(within(header).getByRole('link', { name: 'Wards' }).getAttribute('href')).toBe(WARDS_HREF);
    expect(WARDS_HREF.startsWith('../')).toBe(true);
    expect(within(header).getByRole('link', { name: 'Source' }).getAttribute('href')).toBe(REPO_URL);
    for (const el of header.querySelectorAll('button, a, select, input')) {
      const name = el.getAttribute('aria-label') ?? el.textContent ?? '';
      const labelled = (el as HTMLInputElement).labels?.[0]?.textContent ?? '';
      expect((name + labelled).trim().length).toBeGreaterThan(0);
    }
  });

  it('[13.11] the controls and the narrow toggle are both in the DOM, and the toggle follows aria-expanded', async () => {
    renderApp();
    const toggle = screen.getByRole('button', { name: 'Menu' });
    const group = document.getElementById(toggle.getAttribute('aria-controls')!)!;
    expect(group.contains(sampleSelect())).toBe(true);
    expect(group.contains(screen.getByLabelText('Format'))).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(group.classList.contains('is-open')).toBe(false);
    await userEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(group.classList.contains('is-open')).toBe(true);
  });

  it('[10.1] Format sits inside the Options disclosure', () => {
    renderApp();
    expect(screen.getByLabelText('Format').closest('details.options')).not.toBeNull();
  });
});

describe('welcome panel', () => {
  it('[1.12] "Open the Incident" loads the same sample the chooser would', async () => {
    renderApp();
    expect(document.querySelector('.app')!.classList.contains('is-empty')).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Open the Incident' }));
    await waitFor(() => expect(heading().textContent).toBe('incident-gitignore.jsonl'));
    expect(document.querySelector('.app')!.classList.contains('is-empty')).toBe(false);
    expect(screen.queryByTestId('welcome')).toBeNull();
    expect(sampleSelect().value).toBe(INCIDENT_SAMPLE_ID);
    expect(bundledSamples.some((s) => s.id === INCIDENT_SAMPLE_ID)).toBe(true);
  });

  it('[11.4] "Open a log file" uses the one file input, and the other samples are listed with provenance', async () => {
    renderApp();
    let clicked = 0;
    fileInput().addEventListener('click', () => clicked++);
    await userEvent.click(screen.getByRole('button', { name: 'Open a log file' }));
    expect(clicked).toBe(1);
    expect(document.querySelectorAll('input[type=file]').length).toBe(1);
    const welcome = screen.getByTestId('welcome');
    const others = sampleOptions().filter((s) => s.id !== INCIDENT_SAMPLE_ID);
    for (const o of others) expect(within(welcome).getByRole('button', { name: optionText(o) })).toBeTruthy();
    await userEvent.click(within(welcome).getByRole('button', { name: optionText(others[0]!) }));
    await waitFor(() => expect(heading().textContent).toBe(others[0]!.fileLabel));
  });

  it('[1.6] dragging a file over the empty page marks the drop target', () => {
    renderApp();
    const welcome = screen.getByTestId('welcome');
    expect(welcome.classList.contains('is-over')).toBe(false);
    act(() => dragEvent('dragenter'));
    expect(welcome.classList.contains('is-over')).toBe(true);
    act(() => dragEvent('dragleave'));
    expect(welcome.classList.contains('is-over')).toBe(false);
  });
});

describe('[10.20] the name returns to the landing screen', () => {
  it('Autopsy is a button with that name inside the level-1 heading', () => {
    renderApp();
    const button = screen.getByRole('button', { name: 'Autopsy' });
    expect(button.closest('h1')).not.toBeNull();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('with a session open, a click returns to the empty state and the sample select is empty', async () => {
    renderApp();
    await userEvent.selectOptions(sampleSelect(), INCIDENT_SAMPLE_ID);
    await waitFor(() => expect(heading().textContent).toBe('incident-gitignore.jsonl'));
    expect(document.querySelector('.app')!.classList.contains('is-empty')).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: 'Autopsy' }));
    expect(document.querySelector('.app')!.classList.contains('is-empty')).toBe(true);
    expect(sampleSelect().value).toBe('');
    expect(document.querySelector('.drawer .event-view')).toBeNull();
  });

  it('[11.11] the summary heading has focus as soon as the loaded session shows', async () => {
    renderApp();
    await userEvent.selectOptions(sampleSelect(), INCIDENT_SAMPLE_ID);
    await waitFor(() => expect(heading().textContent).toBe('incident-gitignore.jsonl'));
    expect(document.activeElement).toBe(heading());
  });

  it('the keyboard works, and a sample can be opened again afterwards', async () => {
    renderApp();
    await userEvent.selectOptions(sampleSelect(), INCIDENT_SAMPLE_ID);
    await waitFor(() => expect(heading().textContent).toBe('incident-gitignore.jsonl'));
    screen.getByRole('button', { name: 'Autopsy' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(document.querySelector('.app')!.classList.contains('is-empty')).toBe(true);
    await userEvent.selectOptions(sampleSelect(), INCIDENT_SAMPLE_ID);
    await waitFor(() => expect(heading().textContent).toBe('incident-gitignore.jsonl'));
    expect(document.querySelector('.app')!.classList.contains('is-empty')).toBe(false);
  });
});
