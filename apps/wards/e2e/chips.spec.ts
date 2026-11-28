import { expect, test } from '@playwright/test';

// 11.18: a verdict chip shows its whole word on one line, and the A and B columns keep their width across modes.
// The widths are set here, so the check runs once, in the first project, and not once per project.
const WIDTHS = [
  { width: 1280, height: 800 },
  { width: 1440, height: 810 },
  { width: 1536, height: 864 },
  { width: 1920, height: 1080 },
];

test('verdict chips stay on one line and the A and B columns do not change width with the mode', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-1280x800', 'sets its own widths');

  for (const size of WIDTHS) {
    await page.setViewportSize(size);
    await page.goto('/wards/');
    await page.getByRole('button', { name: 'Load the Incident' }).click();
    await expect(page.locator('tr.result-row')).toHaveCount(5);

    const measure = async (): Promise<{ a: number; b: number; wrapped: string[]; chips: number }> =>
      page.evaluate(() => {
        // Wait is done by the caller; this reads the layout. A label is on one line when its text has one line box.
        const widths = Array.from(document.querySelectorAll('.results-table thead th')).map((th) => th.getBoundingClientRect().width);
        const labels = Array.from(document.querySelectorAll('.results-table .verdict-label'));
        const wrapped = labels.flatMap((label, i) => {
          const range = document.createRange();
          range.selectNodeContents(label);
          const tops = new Set(Array.from(range.getClientRects()).map((r) => Math.round(r.top)));
          return tops.size > 1 ? [`chip ${i} "${label.textContent}" is on ${tops.size} lines`] : [];
        });
        return { a: widths[2] ?? 0, b: widths[3] ?? 0, wrapped, chips: labels.length };
      });
    const settle = async (): Promise<void> => {
      await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))).then(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))));
    };

    await settle();
    const interactive = await measure();
    expect(interactive.chips, `${size.width}: chips found`).toBe(10);
    expect(interactive.wrapped, `${size.width} interactive`).toEqual([]);

    const toggle = page.getByRole('switch', { name: /Headless/ });
    await toggle.focus();
    await page.keyboard.press('Space');
    await expect(toggle).toBeChecked();
    await expect(page.locator('[data-word="unanswered"]').first()).toBeVisible();
    await settle();
    const headless = await measure();
    expect(headless.wrapped, `${size.width} headless`).toEqual([]);

    expect(headless.a, `${size.width}: column A width, headless vs interactive`).toBeCloseTo(interactive.a, 1);
    expect(headless.b, `${size.width}: column B width, headless vs interactive`).toBeCloseTo(interactive.b, 1);
  }
});
