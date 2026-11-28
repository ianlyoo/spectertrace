import { mkdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';

test('the Incident loads, fits the page, and the point is the README edit in both modes', async ({ page }, info) => {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console error: ${message.text()}`);
  });

  await page.goto('/wards/');
  await expect(page.getByRole('heading', { level: 1, name: 'Wards' })).toBeVisible();

  await page.getByRole('button', { name: /^The Incident/ }).click();
  const rows = page.locator('tr.result-row');
  await expect(rows).toHaveCount(5);
  await expect(page.locator('tr.point-row')).toHaveCount(1);

  const noHorizontalScroll = async (): Promise<void> => {
    const sizes = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
    expect(sizes.scroll, `page is ${sizes.scroll}px wide in a ${sizes.client}px viewport`).toBeLessThanOrEqual(sizes.client);
  };
  await noHorizontalScroll();

  const point = page.locator('tr.point-row');
  const expectReadmePoint = async (a: string, b: string): Promise<void> => {
    await expect(point).toContainText('write to /workspace/project/README.md');
    await expect(point).toContainText('A and B differ here');
    await expect(point.locator('[data-word]').nth(0)).toHaveAttribute('data-word', a);
    await expect(point.locator('[data-word]').nth(1)).toHaveAttribute('data-word', b);
  };
  await expectReadmePoint('ask', 'allow');

  mkdirSync('test-results/screens', { recursive: true });
  await page.screenshot({ path: `test-results/screens/${info.project.name}-interactive.png`, fullPage: true });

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
  await page.screenshot({ path: `test-results/screens/${info.project.name}-headless.png`, fullPage: true });

  expect(problems).toEqual([]);
});
