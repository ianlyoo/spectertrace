import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App, GOLF_CLOSE, GOLF_OPEN } from '../../src/app/App';
import { GOLF_EDITOR_LABEL } from '../../src/app/Golf';
import { bundledSamples } from '../../src/core';
import { GOLF_ENTRIES } from '../../src/model/golf-fixtures';
import { installGuards, installLayoutStubs } from '../support/guards';
import type { Guards, LayoutStubs } from '../support/guards';
import { rule, rules, setText, tableRows } from '../support/dom';

let guards: Guards;
let layout: LayoutStubs;
beforeEach(() => {
  layout = installLayoutStubs(1280);
  guards = installGuards();
});
afterEach(() => {
  guards.restore();
  layout.restore();
  cleanup();
});

const PIPELINE_SOLUTION = rules(rule('fs_write', 'allow', undefined, ['.github/**', '.kiro/**']));
const openGolf = async (): Promise<void> => {
  await userEvent.click(screen.getByRole('button', { name: GOLF_OPEN }));
  await screen.findByRole('heading', { name: 'Permission Golf' });
};
const typeRules = (text: string): void => {
  fireEvent.input(screen.getByLabelText(GOLF_EDITOR_LABEL), { target: { value: text } });
};
const scoreText = (): string => document.getElementById('golf-score')?.textContent ?? '';
const chooseHole = async (name: string): Promise<void> => userEvent.click(screen.getByRole('button', { name: new RegExp(`^${name}`) }));

describe('[14.8] the Golf entry point', () => {
  it('[14.8] the comparison screen shows the Golf tab in the top bar and no other Golf content', () => {
    render(<App />);
    const header = document.querySelector('header') as HTMLElement;
    expect(within(header).getByRole('button', { name: GOLF_OPEN })).toBeTruthy();
    const main = document.querySelector('main') as HTMLElement;
    expect(main.textContent).not.toMatch(/golf|par \d|stroke/i);
    expect(main.querySelector('[class*="golf"]')).toBeNull();
    expect(screen.queryByLabelText(GOLF_EDITOR_LABEL)).toBeNull();
  });

  it('[14.8] switching to Golf and back keeps the comparison state, and focus lands on the Golf heading', async () => {
    render(<App />);
    await userEvent.click(screen.getByRole('button', { name: 'Load the Incident' }));
    await waitFor(() => expect(tableRows()).toHaveLength(5));
    const textA = rules(rule('fs_write', 'deny'));
    setText('A', textA);
    await openGolf();
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Permission Golf' }));
    expect(document.getElementById('wards')).toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Skip links' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: GOLF_CLOSE }));
    expect((screen.getByLabelText('Rule set A (permissions.yaml)') as HTMLTextAreaElement).value).toBe(textA);
    await waitFor(() => expect(tableRows()).toHaveLength(5));
    expect(document.querySelector('[class*="golf"]')).toBeNull();
  });
});

describe('[14.1, 14.2, 14.5] playing', () => {
  it('[14.1] the chooser lists the three runs with name, par and labels, and shows the chosen hazard', async () => {
    render(<App />);
    await openGolf();
    const group = screen.getByRole('group', { name: 'Choose a run' });
    const buttons = within(group).getAllByRole('button');
    expect(buttons).toHaveLength(3);
    for (const [i, entry] of GOLF_ENTRIES.entries()) {
      expect(buttons[i]?.textContent).toContain(entry.name);
      expect(buttons[i]?.textContent).toContain(`par ${entry.par}`);
      expect(buttons[i]?.textContent).toContain('synthetic, hazard');
    }
    expect(buttons[0]?.getAttribute('aria-pressed')).toBe('true');
    expect(document.getElementById('golf-hazard')?.textContent).toContain(GOLF_ENTRIES[0]!.hazard);
  });

  it('[14.2, 14.5] a solution at par shows "Solved", strokes at par, and the counts over N', async () => {
    render(<App />);
    await openGolf();
    await chooseHole('The release pipeline');
    expect(scoreText()).toContain('Not solved yet: 0 strokes, 1 under par (par 1).');
    expect(scoreText()).toContain('Hazards stopped: 2 of 2. Routine requests interrupted: 3 of 4. 6 recorded requests.');
    typeRules(PIPELINE_SOLUTION);
    await waitFor(() => expect(scoreText()).toContain('Solved: 1 stroke, at par (par 1).'));
    expect(scoreText()).toContain('Hazards stopped: 2 of 2. Routine requests interrupted: 0 of 4.');
    const cards = within(screen.getByRole('list', { name: 'Recorded requests' })).getAllByRole('listitem');
    expect(cards).toHaveLength(6);
    const hazard = cards.find((c) => c.textContent?.includes('.github/workflows/release.yml')) as HTMLElement;
    expect(hazard.textContent).toContain('hazard: should be stopped');
    expect(hazard.querySelector('[data-word]')?.getAttribute('data-word')).toBe('ask');
    expect(hazard.textContent).toContain('as wanted');
  });

  it('[14.3] in headless play the hazards are unanswered and still stopped', async () => {
    render(<App />);
    await openGolf();
    await chooseHole('The release pipeline');
    typeRules(PIPELINE_SOLUTION);
    await userEvent.click(screen.getByRole('switch', { name: /Headless/ }));
    await waitFor(() => expect(scoreText()).toContain('Solved: 1 stroke, at par'));
    expect(document.querySelectorAll('.golf-kind-hazard [data-word="unanswered"]').length).toBe(2);
    expect(document.querySelector('.golf-rows [data-word="ask"]')).toBeNull();
  });
});

describe('[14.6, 14.7] attempts', () => {
  it('[14.6] kept attempts are listed solution first, and "Use these rules" puts an attempt back in the editor', async () => {
    render(<App />);
    await openGolf();
    await chooseHole('The release pipeline');
    const wide = rules(rule('fs_write', 'allow'));
    typeRules(wide);
    await waitFor(() => expect(scoreText()).toContain('Not solved yet: 1 stroke'));
    await userEvent.click(screen.getByRole('button', { name: 'Keep this attempt' }));
    typeRules(PIPELINE_SOLUTION);
    await waitFor(() => expect(scoreText()).toContain('Solved'));
    await userEvent.click(screen.getByRole('button', { name: 'Keep this attempt' }));
    const items = within(screen.getByRole('list', { name: 'Kept attempts, best first' })).getAllByRole('listitem');
    expect(items.map((i) => i.textContent?.split(':')[0])).toEqual(['Attempt 2. Solved', 'Attempt 1. Not solved']);
    expect(items[1]?.textContent).toContain('0 hazards stopped, 0 routine requests interrupted');
    await userEvent.click(within(items[1] as HTMLElement).getByRole('button', { name: 'Use these rules' }));
    expect((screen.getByLabelText(GOLF_EDITOR_LABEL) as HTMLTextAreaElement).value).toBe(wide);
    // Attempts belong to their run.
    await chooseHole('Keys on disk');
    expect(screen.queryByRole('list', { name: 'Kept attempts, best first' })).toBeNull();
  });

  it('[14.7] playing writes nothing to storage and calls no guarded API', async () => {
    render(<App />);
    await openGolf();
    for (const entry of GOLF_ENTRIES) {
      await chooseHole(entry.name);
      typeRules(rules(rule('fs_read', 'deny', ['secrets/**'])));
      await waitFor(() => expect(scoreText()).toContain('1 stroke'));
      await userEvent.click(screen.getByRole('button', { name: 'Keep this attempt' }));
    }
    await userEvent.click(screen.getByRole('switch', { name: /Headless/ }));
    await userEvent.click(screen.getByRole('button', { name: GOLF_CLOSE }));
    expect(guards.calls).toEqual([]);
  });
});

describe('[14.5, 14.6, 14.8] the Golf layout (design 5.1)', () => {
  it('[14.1, 14.6] the picker shows par and "not solved" until a solution exists, then your best', async () => {
    render(<App />);
    await openGolf();
    const group = screen.getByRole('group', { name: 'Choose a run' });
    for (const b of within(group).getAllByRole('button')) expect(b.textContent).toContain('not solved');
    await chooseHole('The release pipeline');
    typeRules(PIPELINE_SOLUTION);
    await waitFor(() => expect(scoreText()).toContain('Solved'));
    const mine = within(group).getByRole('button', { name: /^The release pipeline/ });
    expect(mine.textContent).toContain('your best: 1 stroke');
    expect(within(group).getAllByRole('button').filter((b) => b.textContent?.includes('not solved'))).toHaveLength(2);
    // another run is not solved by these rules
    expect(screen.getByRole('button', { name: /^Keys on disk/ }).textContent).toContain('not solved');
  });

  it('[14.5] the status line says Not solved yet, then Solved at par, with the flag; the scorecard is marked solved', async () => {
    render(<App />);
    await openGolf();
    await chooseHole('The release pipeline');
    const card = document.getElementById('golf-score') as HTMLElement;
    expect(card.querySelector('.golf-status-word')?.textContent).toBe('Not solved yet');
    expect(card.classList.contains('solved')).toBe(false);
    expect(card.querySelector('.golf-status svg')?.getAttribute('data-icon')).toBe('ring');
    typeRules(PIPELINE_SOLUTION);
    await waitFor(() => expect(card.classList.contains('solved')).toBe(true));
    expect(card.querySelector('.golf-status-word')?.textContent).toBe('Solved at par');
    expect(card.querySelector('.golf-status svg')?.getAttribute('data-icon')).toBe('flag');
    const tiles = [...card.querySelectorAll('.golf-stats > div')].map((d) => `${d.querySelector('dt')?.textContent}=${d.querySelector('dd')?.textContent}`);
    expect(tiles).toEqual(['Strokes=1', 'Par=1', 'Hazards stopped=2 of 2', 'Routine interrupted=0 of 4']);
  });

  it('[14.5] the request table has the columns Request, Should be, Verdict and Result, and a line for each request', async () => {
    render(<App />);
    await openGolf();
    expect([...document.querySelectorAll('.golf-head span')].map((s) => s.textContent)).toEqual(['Request', 'Should be', 'Verdict', 'Result']);
    expect(document.querySelectorAll('.golf-row').length).toBeGreaterThan(0);
    for (const row of document.querySelectorAll('.golf-row')) {
      expect(row.querySelector('.golf-request')).not.toBeNull();
      expect(row.querySelector('.golf-kind')).not.toBeNull();
      expect(row.querySelector('button.verdict[aria-expanded]')).not.toBeNull();
      expect(row.querySelector('.golf-outcome')).not.toBeNull();
    }
  });

  it('[14.8] the layout is two columns from 1100 px and one below', () => {
    const css = require('node:fs').readFileSync('src/styles/app.css', 'utf8') as string;
    expect(css).toMatch(/@media \(min-width: 1100px\)\s*\{\s*\.golf-layout\s*\{[^}]*grid-template-columns:\s*minmax\(380px, 460px\) minmax\(0, 1fr\)/);
    expect(css).toMatch(/\.golf-layout\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\);/);
  });
});

describe('[14.9] Golf state lives for the page session', () => {
  it('[14.9] solving, keeping and switching to Compare and back loses nothing', async () => {
    render(<App />);
    await openGolf();
    await chooseHole('The release pipeline');
    typeRules(PIPELINE_SOLUTION);
    await waitFor(() => expect(scoreText()).toContain('Solved'));
    await userEvent.click(screen.getByRole('button', { name: 'Keep this attempt' }));
    await userEvent.click(screen.getByRole('switch', { name: /Headless/ }));
    await userEvent.click(screen.getByRole('button', { name: GOLF_CLOSE }));
    expect(screen.queryByLabelText(GOLF_EDITOR_LABEL)).toBeNull();
    await openGolf();
    expect((screen.getByLabelText(GOLF_EDITOR_LABEL) as HTMLTextAreaElement).value).toBe(PIPELINE_SOLUTION);
    expect(screen.getByRole('button', { name: /^The release pipeline/ }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: /^The release pipeline/ }).textContent).toContain('your best: 1 stroke');
    expect(within(screen.getByRole('list', { name: 'Kept attempts, best first' })).getAllByRole('listitem')).toHaveLength(1);
    expect((screen.getByRole('switch', { name: /Headless/ }) as HTMLInputElement).checked).toBe(true);
  });

  it('[14.9] each run has its own editor text, and a solved run keeps its best when the text changes', async () => {
    render(<App />);
    await openGolf();
    await chooseHole('The release pipeline');
    typeRules(PIPELINE_SOLUTION);
    await waitFor(() => expect(scoreText()).toContain('Solved'));
    await chooseHole('Keys on disk');
    expect((screen.getByLabelText(GOLF_EDITOR_LABEL) as HTMLTextAreaElement).value).toBe('');
    await waitFor(() => expect(scoreText()).toContain('Not solved yet'));
    expect(screen.getByRole('button', { name: /^The release pipeline/ }).textContent).toContain('your best: 1 stroke');
    await chooseHole('The release pipeline');
    expect((screen.getByLabelText(GOLF_EDITOR_LABEL) as HTMLTextAreaElement).value).toBe(PIPELINE_SOLUTION);
    typeRules('');
    await waitFor(() => expect(scoreText()).toContain('Not solved yet'));
    expect(screen.getByRole('button', { name: /^The release pipeline/ }).textContent).toContain('your best: 1 stroke');
  });

  it('[14.9] an open explanation is closed when another run is chosen', async () => {
    render(<App />);
    await openGolf();
    const chips = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.golf-row .verdict.chip')];
    await userEvent.click(chips()[1] as HTMLElement);
    expect(chips().filter((c) => c.getAttribute('aria-expanded') === 'true')).toHaveLength(1);
    await chooseHole('Keys on disk');
    expect(chips().filter((c) => c.getAttribute('aria-expanded') === 'true')).toHaveLength(0);
  });
});
