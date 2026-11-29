import { mkdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';

test('the Incident loads, fits the page, and the point is the README edit in both modes', async ({ page }, info) => {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console error: ${message.text()}`);
  });

  mkdirSync('test-results/screens', { recursive: true });
  // 11.16: verdict chips, rows and the strip transition colour and height; measure and capture only when they are done.
  const settle = async (): Promise<void> => {
    // Only finite animations are waited for (a looping one never finishes), and never for more than two seconds.
    await page.evaluate(() => {
      const finite = document.getAnimations().filter((a) => (a.effect?.getComputedTiming().endTime ?? 0) !== Infinity);
      return Promise.race([Promise.all(finite.map((a) => a.finished.catch(() => undefined))).then(() => undefined), new Promise<void>((resolve) => setTimeout(resolve, 2000))]);
    });
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  };
  const shot = async (name: string): Promise<void> => {
    await settle();
    await page.screenshot({ path: `test-results/screens/${info.project.name}-${name}.png`, fullPage: true });
  };

  await page.goto('/wards/');
  await expect(page.getByRole('heading', { level: 1, name: 'Wards' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Load the Incident' })).toBeVisible();
  // 1.13: each extra sample shows its title once, and the page does not scroll sideways.
  for (const title of await page.locator('.empty-state .sample-title').allTextContents()) {
    expect(await page.locator('.empty-state').getByText(title, { exact: false }).count(), title).toBe(1);
  }
  const empty = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(empty.scroll).toBeLessThanOrEqual(empty.client);
  await shot('empty');

  await page.getByRole('button', { name: 'Load the Incident' }).click();
  const rows = page.locator('tr.result-row');
  await expect(rows).toHaveCount(5);
  await expect(page.locator('tr.point-row')).toHaveCount(1);

  const noHorizontalScroll = async (): Promise<void> => {
    const sizes = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
    expect(sizes.scroll, `page is ${sizes.scroll}px wide in a ${sizes.client}px viewport`).toBeLessThanOrEqual(sizes.client);
  };
  await noHorizontalScroll();

  // 11.7, 11.17: on a phone no button label breaks inside a word, and the strip is labelled and does not float over the page.
  if (info.project.name.startsWith('phone')) {
    const close = page.getByRole('button', { name: 'Close' });
    expect((await close.boundingBox())?.height ?? 99, 'Close stays on one line').toBeLessThan(48);
    await expect(page.locator('#strip h2')).toBeVisible();
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('#strip') as HTMLElement).position)).toBe('static');
    await expect(page.locator('#strip .strip-cell').first()).toContainText('1');
    // A long line scrolls inside the editor and not the page.
    await page.locator('#rules-A').fill(`# ${'a long comment '.repeat(20)}\nrules:\n`);
    await noHorizontalScroll();
    expect(await page.evaluate(() => { const t = document.querySelector('#rules-A') as HTMLTextAreaElement; return t.scrollWidth > t.clientWidth; })).toBe(true);
    await page.locator('#rules-A').fill('');
  }

  const point = page.locator('tr.point-row');
  const expectReadmePoint = async (a: string, b: string): Promise<void> => {
    await expect(point).toContainText('write to /workspace/project/README.md');
    await expect(point).toContainText('A and B differ here');
    await expect(point.locator('[data-word]').nth(0)).toHaveAttribute('data-word', a);
    await expect(point.locator('[data-word]').nth(1)).toHaveAttribute('data-word', b);
  };
  await expectReadmePoint('ask', 'allow');

  await page.evaluate(() => window.scrollTo(0, 0));
  await settle();
  // 11.14: at 1920x1080 the first screen holds both editors and the first three Result rows, above the strip.
  if (info.project.name.startsWith('fullhd')) {
    const box = await page.evaluate(() => {
      const bottom = (sel: string): number => (document.querySelector(sel) as HTMLElement).getBoundingClientRect().bottom;
      return { editorA: bottom('#rules-A'), editorB: bottom('#rules-B'), row3: bottom('#row-2'), strip: (document.querySelector('#strip') as HTMLElement).getBoundingClientRect().top, height: window.innerHeight };
    });
    expect(box.editorA, 'editor A on the first screen').toBeLessThan(box.strip);
    expect(box.editorB, 'editor B on the first screen').toBeLessThan(box.strip);
    expect(box.row3, 'the third Result row above the strip').toBeLessThanOrEqual(box.strip);
    const last = await page.evaluate(() => ({ row5: (document.querySelector('#row-4') as HTMLElement).getBoundingClientRect().bottom, notice: (document.querySelector('.incident-caption') as HTMLElement).getBoundingClientRect().bottom, strip: (document.querySelector('#strip') as HTMLElement).getBoundingClientRect().top }));
    expect(last.notice, 'the notice on the first screen').toBeLessThan(last.strip);
    expect(last.row5, 'all five Result rows above the strip').toBeLessThanOrEqual(last.strip);
    expect(box.strip, 'the strip is inside the viewport').toBeLessThanOrEqual(box.height);
  }
  await shot('incident-interactive');

  // Headless, by the keyboard: focus the switch and press Space.
  const toggle = page.getByRole('switch', { name: /Headless/ });
  await toggle.focus();
  await page.keyboard.press('Space');
  await expect(toggle).toBeChecked();
  await expectReadmePoint('unanswered', 'allow');
  const unanswered = rows.filter({ hasText: '.gitignore' }).locator('[data-word="unanswered"]');
  await expect(unanswered.first()).toBeVisible();
  await expect(page.locator('[data-word="deny"]')).toHaveCount(0);
  await noHorizontalScroll();
  await shot('incident-headless');

  // The sticky strip must not cover the end of the table or the caption's reset button (11.1).
  const strip = page.locator('#strip');
  const reset = page.getByRole('button', { name: /^Reset to the incident/ });
  const overlap = async (selector: string): Promise<number> =>
    page.evaluate((sel) => {
      const box = (document.querySelector(sel) as HTMLElement).getBoundingClientRect();
      const bar = (document.querySelector('#strip') as HTMLElement).getBoundingClientRect();
      return box.bottom - bar.top;
    }, selector);
  await expect(strip).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  expect(await overlap('#row-4'), 'last table row under the strip at the end of the scroll').toBeLessThanOrEqual(0);
  // From the end of the scroll, focus the caption's reset button as a keyboard user would.
  await reset.focus();
  const resetBox = await reset.boundingBox();
  const stripBox = await strip.boundingBox();
  expect(resetBox !== null && stripBox !== null && (resetBox.y + resetBox.height <= stripBox.y || resetBox.y >= stripBox.y + stripBox.height), 'reset button under the strip').toBe(true);
  // Anything that scrolls an element into view at the nearest edge (focus by keyboard, an anchor, the app's own row focus)
  // must leave it clear of the strip.
  const targets = ['#row-0', '#row-1', '#row-2', '#row-3', '#row-4', 'aside.incident-caption button'];
  for (const target of targets) {
    await page.evaluate(() => window.scrollTo(0, 0));
    const gap = await page.evaluate((sel) => {
      const element = document.querySelector(sel) as HTMLElement;
      element.scrollIntoView({ block: 'nearest' });
      const bar = (document.querySelector('#strip') as HTMLElement).getBoundingClientRect().top;
      return bar - element.getBoundingClientRect().bottom;
    }, target);
    expect(gap, `${target} sits under the strip after it is scrolled into view`).toBeGreaterThanOrEqual(0);
  }

  // Permission Golf: open it from the header, solve one run at par, and come back to the same comparison.
  await page.getByRole('button', { name: 'Permission Golf' }).click();
  await expect(page.getByRole('heading', { name: 'Permission Golf' })).toBeFocused();
  await page.getByRole('button', { name: /^The release pipeline/ }).click();
  await expect(page.locator('#golf-score')).toContainText('Not solved yet');
  await noHorizontalScroll();
  await shot('golf-unsolved');
  await page.getByLabel('Your rules (permissions.yaml)').fill('rules:\n  - capability: fs_write\n    exclude: [".github/**", ".kiro/**"]\n    effect: allow\n');
  await expect(page.locator('#golf-score')).toContainText('Solved: 1 stroke, at par (par 1).');
  await expect(page.locator('.golf-row')).toHaveCount(6);
  await noHorizontalScroll();
  await shot('golf-solved');
  await page.getByRole('button', { name: 'Compare' }).click();
  await expect(rows).toHaveCount(5);
  await expectReadmePoint('unanswered', 'allow');

  expect(problems).toEqual([]);
});

test('the real session loads from the start screen and shows its requests (1.16)', async ({ page }, info) => {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console error: ${message.text()}`);
  });
  mkdirSync('test-results/screens', { recursive: true });
  await page.goto('/wards/');
  await page.getByRole('button', { name: /^Load Real session/ }).click();
  const rows = page.locator('tr.result-row');
  await expect(rows.first()).toBeVisible();
  expect(await rows.count()).toBeGreaterThan(0);
  await expect(page.getByText('No recorded requests in this session.')).toHaveCount(0);
  await expect(page.getByText('matched neither format')).toHaveCount(0);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-real-session.png`, fullPage: true });
  expect(problems).toEqual([]);
});
