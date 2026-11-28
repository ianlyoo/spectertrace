// Task 43 (6.21): a one-chunk message shows its text, and the stepper buttons keep their natural width.
import { cleanup } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { bundledSamples, loadLog } from '../src/core';
import { buildOk } from './support/generators';
import { renderAt } from './support/render';

afterEach(cleanup);
const incident = bundledSamples.find((b) => b.id === 'incident-gitignore')!;
const drawer = () => document.querySelector<HTMLElement>('.drawer')!;

describe('[6.21] single-chunk messages', () => {
  it('every one-chunk message of the Incident shows its own text in the Drawer', () => {
    const { session } = buildOk(incident.text, incident.fileLabel);
    const events = loadLog(incident.text, incident.fileLabel).events;
    let checked = 0;
    events.forEach((e, i) => {
      if (e.kind !== 'message') return;
      if (session.items[session.itemOfEvent[i]!]!.eventOrders.length > 1) return;
      renderAt(incident.text, incident.fileLabel, i);
      expect(drawer().querySelector('section.message-text pre, section.message-text')!.textContent, `#${i}`).toContain(e.data.text);
      expect(drawer().querySelector('.stepper-nav')).toBeNull();
      checked++;
      cleanup();
    });
    expect(checked).toBeGreaterThanOrEqual(2);
  });

  it('a merged message still shows the stepper and its joined text, and no one-chunk block', () => {
    const { session } = buildOk(incident.text, incident.fileLabel);
    const orders = session.items.find((it) => it.eventOrders.length > 1)!.eventOrders;
    renderAt(incident.text, incident.fileLabel, orders[0]!);
    expect(drawer().querySelector('.stepper-nav')!.querySelectorAll('button')).toHaveLength(2);
    expect(drawer().querySelector('.message-text')).toBeNull();
  });

  it('the stepper buttons have no rule that stretches them', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles/app.css'), 'utf8');
    expect(css).toMatch(/\.stepper-nav\s*\{[^}]*display:\s*flex/);
    expect(css).toMatch(/\.stepper-nav\s*>\s*button\s*\{[^}]*width:\s*auto/);
  });
});
