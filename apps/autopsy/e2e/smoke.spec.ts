// The one browser smoke test (13.12). Runs against dist/ served under a sub-path, in Chromium.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(join(APP, 'fixtures', 'manifest.json'), 'utf8')) as { id: string; name: string; file: string; provenance: string }[];
const sample = manifest.find((e) => e.provenance === 'synthetic')!;

async function noHorizontalScroll(page: Page): Promise<void> {
  const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  expect(scroll, 'page scrollWidth').toBeLessThanOrEqual(client!);
}

async function checkAtSize(page: Page, width: number, height: number, problems: string[]): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto('/spectertrace/autopsy/');
  await page.getByLabel('Sample').selectOption({ label: `${sample.name} (${sample.provenance})` });
  await expect(page.locator('#summary-heading')).toHaveText(sample.file);
  await expect(page.locator('.marker').first()).toBeVisible();
  await noHorizontalScroll(page);
  await page.screenshot({ path: join('test-results', 'screens', `autopsy-${width}x${height}.png`), fullPage: true });

  const timeline = page.getByRole('listbox', { name: 'Timeline' });
  await timeline.focus();
  await page.keyboard.press('Home');
  let previous: string | null = null;
  const presses = ['Home', 'ArrowRight', 'ArrowRight', 'ArrowRight'];
  for (const key of presses) {
    if (key !== 'Home') await page.keyboard.press(key);
    const active = await timeline.getAttribute('aria-activedescendant');
    expect(active, `active marker after ${key}`).toBeTruthy();
    const order = await page.locator(`#${active}`).getAttribute('data-event-order');
    await expect(page.locator('#drawer-heading')).toHaveAttribute('data-event-order', order!);
    if (key === 'ArrowRight') expect(order, 'order changed').not.toBe(previous);
    previous = order;
  }
  await noHorizontalScroll(page);
  expect(problems, `errors at ${width}x${height}`).toEqual([]);
}

test('autopsy smoke', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`console error: ${m.text()}`);
  });
  await checkAtSize(page, 1280, 800, problems);
  await checkAtSize(page, 390, 844, problems);
});
