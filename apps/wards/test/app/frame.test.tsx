import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, render, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { App, GOLF_CLOSE, GOLF_OPEN } from '../../src/app/App';
import { AUTOPSY_HREF, SOURCE_HREF } from '../../src/app/links';
import { ALLOWED_URLS } from '../../tools/check-dist.mjs';

afterEach(cleanup);

describe('the page frame (design 5.1)', () => {
  it('[8.1, 8.3] the statement and the profile line are in the footer, once', () => {
    const { container } = render(<App />);
    const footer = container.querySelector('footer') as HTMLElement;
    expect(footer.querySelector('#statement')?.textContent).toMatch(/does not predict what the agent would have done next/);
    expect(footer.querySelector('#profile-line')?.textContent).toMatch(/No Kiro behaviour is recorded|Verdicts follow behaviour recorded/);
    expect(container.querySelectorAll('#statement, #profile-line')).toHaveLength(2);
  });

  it('[11.13] the top bar has the wordmark, the purpose, two tabs and two links; the link targets are the constants', () => {
    const { container } = render(<App />);
    const bar = within(container.querySelector('header') as HTMLElement);
    expect(bar.getByRole('heading', { level: 1, name: 'Wards' })).toBeTruthy();
    expect(container.querySelector('.purpose')?.textContent).toBe('Test a permissions.yaml rule against a run that already happened.');
    expect(bar.getAllByRole('button').map((b) => b.textContent)).toEqual(['Compare', 'Permission Golf']);
    expect(bar.getByRole('link', { name: 'Autopsy' }).getAttribute('href')).toBe(AUTOPSY_HREF);
    expect(bar.getByRole('link', { name: 'Source' }).getAttribute('href')).toBe(SOURCE_HREF);
    expect(AUTOPSY_HREF).toBe('../autopsy/');
    expect(ALLOWED_URLS).toContain(SOURCE_HREF);
  });

  it('[14.8] the tabs mark the current screen with aria-current and switch screens', async () => {
    render(<App />);
    const compare = screen.getByRole('button', { name: GOLF_CLOSE });
    const golf = screen.getByRole('button', { name: GOLF_OPEN });
    expect(compare.getAttribute('aria-current')).toBe('page');
    expect(golf.getAttribute('aria-current')).toBeNull();
    await userEvent.click(golf);
    expect(screen.getByRole('button', { name: GOLF_OPEN }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('button', { name: GOLF_CLOSE }).getAttribute('aria-current')).toBeNull();
    expect(document.getElementById('golf-main')).not.toBeNull();
    await userEvent.click(screen.getByRole('button', { name: GOLF_CLOSE }));
    expect(document.getElementById('wards')).not.toBeNull();
  });

  it('[11.9] the skip links come first in the DOM and are the first stops of Tab, and the stylesheet hides them until focus', async () => {
    const { container } = render(<App />);
    expect(container.firstElementChild?.classList.contains('skip-links')).toBe(true);
    await userEvent.tab();
    expect((document.activeElement as HTMLElement).textContent).toBe('Skip to the rule editors');
    const css = readFileSync(resolve(process.cwd(), 'src/styles/app.css'), 'utf8');
    expect(css).toMatch(/\.skip-links a\s*\{[^}]*left:\s*-9999px/);
    expect(css).toMatch(/\.skip-links a:focus\s*\{[^}]*position:\s*static/);
  });
});
