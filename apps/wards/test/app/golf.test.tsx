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
    await userEvent.click(screen.getByRole('button', { name: bundledSamples[0]!.title }));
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
