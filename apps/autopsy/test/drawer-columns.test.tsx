// Task 40 (10.19): the Drawer body is two containers, so column 2 never waits on a tall item of column 1.
import { cleanup } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadLog } from '../src/core';
import { readFixture } from './support/fixture';
import { renderAt } from './support/render';

afterEach(cleanup);

const SESSION = readFixture('session-tour.jsonl');
const ACP = readFixture('acp-tour.jsonl');

describe('[10.19] drawer columns', () => {
  it('every event of both tours has col-main (starting with the facts) then col-side, and the details sit in the right one', () => {
    for (const [text, label] of [
      [SESSION, 'session-tour.jsonl'],
      [ACP, 'acp-tour.jsonl'],
    ] as const) {
      loadLog(text, label).events.forEach((e, i) => {
        renderAt(text, label, i);
        const view = document.querySelector('.event-view')!;
        const kids = [...view.children].map((c) => c.className);
        expect(kids.slice(-2), `${label} #${i}`).toEqual(['col-main', 'col-side']);
        const main = view.querySelector('.col-main')!;
        const side = view.querySelector('.col-side')!;
        expect(main.firstElementChild!.classList.contains('facts'), `${label} #${i} facts first`).toBe(true);
        expect(side.querySelector('section.raw, section.records'), `${label} #${i} source in col-side`).not.toBeNull();
        expect(main.querySelector('section.raw, section.records, section.linked')).toBeNull();
        if (e.kind === 'permission_request') expect(main.querySelector('section.request')).not.toBeNull();
        cleanup();
      });
    }
  });

  it('no rule places a child of .event-view in a grid row', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles/app.css'), 'utf8');
    const rules = [...css.matchAll(/([^{}]*\.(?:event-view|col-main|col-side)[^{}]*)\{([^}]*)\}/g)];
    expect(rules.length).toBeGreaterThan(0);
    for (const [, sel, body] of rules) expect(body, sel).not.toMatch(/grid-row\s*:/);
  });
});
