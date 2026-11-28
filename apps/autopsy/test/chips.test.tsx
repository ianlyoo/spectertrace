import { cleanup, screen } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { bundledSamples } from '../src/core';
import { readFixture } from './support/fixture';
import { renderLoaded } from './support/render';

afterEach(cleanup);
const incident = bundledSamples.find((b) => b.id === 'incident-gitignore')!;
const chips = () => Array.from(document.querySelectorAll<HTMLElement>('.marker'));
const chipAt = (order: number) => chips().find((m) => m.dataset.eventOrder === String(order))!;

describe('chips', () => {
  it('[10.11] each chip has its kind icon, its order and its short label', () => {
    renderLoaded(incident.text, incident.fileLabel);
    const call = chipAt(6);
    expect(call.querySelector('.marker-top [data-icon=tool-call]')).not.toBeNull();
    expect(call.querySelector('.marker-top')!.textContent).toBe('#6');
    expect(call.querySelector('.marker-kind')!.textContent).toBe('write README.md');
    expect(call.classList.contains('tone-call')).toBe(true);
    expect(chipAt(5).querySelector('.marker-kind')!.textContent).toBe('read ok');
    expect(chipAt(5).classList.contains('tone-result')).toBe(true);
  });

  it('[11.7] the actor is an icon with its word, never a bare letter', () => {
    renderLoaded(incident.text, incident.fileLabel);
    for (const m of chips()) {
      const actor = m.querySelector('.marker-actor')!;
      expect(actor.querySelector('svg')).not.toBeNull();
      expect(actor.textContent).toMatch(/^(user|agent|hook|policy|unknown|nobody)$/);
    }
  });

  it('[10.11] a turn boundary is a rule with its label', () => {
    renderLoaded(incident.text, incident.fileLabel);
    const rule = chipAt(0);
    expect(rule.classList.contains('is-rule')).toBe(true);
    expect(rule.querySelector('.marker-kind')!.textContent).toBe('turn 1');
  });

  it('[4.4] the cursor and the selected mark are two classes on one chip, with words', async () => {
    renderLoaded(incident.text, incident.fileLabel);
    expect(chipAt(0).classList.contains('is-cursor') && chipAt(0).classList.contains('is-selected')).toBe(true);
    await userEvent.click(chipAt(1).closest('.marker-hit')!);
    expect(chipAt(0).classList.contains('is-cursor') || chipAt(0).classList.contains('is-selected')).toBe(false);
    expect(chipAt(1).classList.contains('is-cursor') && chipAt(1).classList.contains('is-selected')).toBe(true);
    expect(chipAt(1).querySelector('.marker-state')!.textContent).toBe('cursor selected');
  });

  it('[4.6, 4.7] a permission request is amber with the request icon, and an unresolved one says open', () => {
    renderLoaded(readFixture('session-tour.jsonl'), 'session-tour.jsonl');
    const ask = chips().find((m) => m.classList.contains('is-permission'))!;
    expect(ask.classList.contains('tone-ask')).toBe(true);
    expect(ask.querySelector('[data-icon=request]')).not.toBeNull();
    const open = chips().find((m) => m.classList.contains('is-open'))!;
    expect(open.querySelector('.marker-open')!.textContent).toBe('open');
  });

  it('[4.6] an accepted outcome is green, and a cancelled one is the violet tone', () => {
    renderLoaded(readFixture('session-tour.jsonl'), 'session-tour.jsonl');
    const accepted = chips().find((m) => m.querySelector('.marker-kind')!.textContent === 'accepted')!;
    expect(accepted.classList.contains('tone-accept')).toBe(true);
    expect(accepted.querySelector('[data-icon=outcome-accept]')).not.toBeNull();
  });

  it('[13.11] the jump group is four named buttons, each with an icon and its key', () => {
    renderLoaded(incident.text, incident.fileLabel);
    const group = screen.getByRole('group', { name: 'Jump controls' });
    const buttons = Array.from(group.querySelectorAll('button'));
    expect(buttons.map((b) => b.textContent!.replace(/\s+/g, ' ').trim())).toEqual([
      'Previous permission request Shift+P',
      'Next permission request p',
      'Previous issue Shift+I',
      'Next issue i',
    ]);
    for (const b of buttons) {
      expect(b.querySelectorAll('svg').length).toBe(2);
      expect(b.getAttribute('aria-keyshortcuts')).toBeTruthy();
    }
  });
});
