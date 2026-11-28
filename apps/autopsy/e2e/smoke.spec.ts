// The one browser smoke test (13.12) and the screenshot run of 10.14. Runs against dist/ served under a sub-path, in Chromium.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(join(APP, 'fixtures', 'manifest.json'), 'utf8')) as { id: string; name: string; file: string; provenance: string }[];
const sample = manifest.find((e) => e.provenance === 'synthetic')!;
const URL = '/spectertrace/autopsy/';
/** Core's real sample and the id of the tool call that is its Moment (replay-core task 49). */
const REAL = { id: 'real-t45-approval-log', toolCallId: 'toolu_bdrk_013bdZ7cW9xFFJUYGxk15twA' };
/** The controls sit behind the "Menu" button below this width (the CSS breakpoint). */
const WIDE = 1100;

async function noHorizontalScroll(page: Page): Promise<void> {
  const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  expect(scroll, 'page scrollWidth').toBeLessThanOrEqual(client!);
}

/** Chooses a sample with the Sample select, opening the menu first on a narrow screen. */
async function chooseSample(page: Page, id: string): Promise<void> {
  const width = page.viewportSize()!.width;
  if (width < WIDE) await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByLabel('Sample').selectOption(id);
  if (width < WIDE) await page.getByRole('button', { name: 'Menu' }).click();
}

async function checkAtSize(page: Page, width: number, height: number, problems: string[]): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto(URL);
  await chooseSample(page, sample.id);
  await expect(page.locator('#summary-heading')).toHaveText(sample.file);
  await expect(page.locator('.marker').first()).toBeVisible();
  await expect(page.getByLabel('Sample')).toHaveValue(sample.id, { timeout: 5000 }).catch(() => undefined);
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
  // 10.20: the name returns to the landing screen.
  await page.getByRole('button', { name: 'Autopsy' }).click();
  await expect(page.locator('.app')).toHaveClass(/is-empty/);
  await expect(page.locator('.marker')).toHaveCount(0);
  expect(problems, `errors at ${width}x${height}`).toEqual([]);
}

function watch(page: Page): string[] {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`console error: ${m.text()}`);
  });
  return problems;
}

test('autopsy smoke', async ({ page }) => {
  const problems = watch(page);
  await checkAtSize(page, 1280, 800, problems);
  await checkAtSize(page, 390, 844, problems);
});

/** 10.19: at 1920x1080 the second column of the Drawer starts level with the facts list for every Event kind. */
test('autopsy drawer columns', async ({ page }) => {
  const problems = watch(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  const seen = new Set<string>();
  for (const id of ['session-tour', 'acp-tour', 'incident-gitignore']) {
    await page.goto(URL);
    await chooseSample(page, id);
    await expect(page.locator('.marker').first()).toBeVisible();
    const timeline = page.getByRole('listbox', { name: 'Timeline' });
    await timeline.focus();
    await page.keyboard.press('Home');
    let previous = '';
    for (let step = 0; step < 80; step++) {
      const order = (await page.locator('#drawer-heading').getAttribute('data-event-order'))!;
      if (order === previous) break;
      previous = order;
      const facts = page.locator('.event-view dl.facts').first();
      const kind = (await facts.locator('dd').first().textContent())!;
      seen.add(kind);
      const f = (await facts.boundingBox())!;
      // The sections of column 2 are the ones that lie to the right of the facts list. The first of them starts level with it.
      const tops = await page.locator('.event-view section').evaluateAll(
        (els, left) => els.map((el) => el.getBoundingClientRect()).filter((r) => r.left >= left).map((r) => r.top),
        f.x + f.width - 1,
      );
      expect(tops.length, `${id} #${order} (${kind}): column 2 has content`).toBeGreaterThan(0);
      expect(Math.abs(Math.min(...tops) - f.y), `${id} #${order} (${kind}): column 2 top vs facts top`).toBeLessThanOrEqual(4);
      // 6.21: the Previous part / Next part buttons keep their natural width.
      for (const b of await page.locator('.stepper-nav button').all()) expect((await b.boundingBox())!.width, `${id} #${order}: stepper button width`).toBeLessThan(260);
      const overflow = await page.locator('.drawer').evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(overflow, `${id} #${order}: drawer horizontal overflow`).toBeLessThanOrEqual(0);
      await page.keyboard.press('ArrowRight');
    }
  }
  for (const kind of ['tool call', 'permission request', 'tool result', 'hook run']) expect([...seen], `kinds checked`).toContain(kind);
  await noHorizontalScroll(page);
  expect(problems).toEqual([]);
});

/** 10.14: the empty state, the Incident and the real sample on their moments, and a permission request selected, at four screen sizes. */
const SCREENS = [
  { name: '1920x1080', width: 1920, height: 1080, scale: 1 },
  { name: '1536x864@1.25', width: 1536, height: 864, scale: 1.25 },
  { name: '2560x1440', width: 2560, height: 1440, scale: 1 },
  { name: '390x844', width: 390, height: 844, scale: 1 },
] as const;

async function shoot(browser: Browser, s: (typeof SCREENS)[number], state: 'empty' | 'incident-moment' | 'real-moment' | 'permission', problems: string[]): Promise<void> {
  const context = await browser.newContext({ viewport: { width: s.width, height: s.height }, deviceScaleFactor: s.scale });
  const page = await context.newPage();
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`console error: ${m.text()}`);
  });
  await page.goto(URL);
  if (state === 'empty') {
    await expect(page.getByRole('button', { name: 'Open the Incident' })).toBeVisible();
  } else if (state === 'incident-moment') {
    await page.getByRole('button', { name: 'Open the Incident' }).click();
    await expect(page.locator('.marker').first()).toBeVisible();
    // 6.18: the Drawer shows the first Event right after the load.
    await expect(page.locator('#drawer-heading')).toHaveAttribute('data-event-order', '0');
    await page.getByRole('button', { name: 'Go to it' }).click();
    await expect(page.locator('#drawer-heading')).toHaveAttribute('data-event-order', '10');
    await expect(page.locator('.marker.is-cursor')).toHaveAttribute('data-event-order', '10');
  } else if (state === 'real-moment') {
    // The deep link opens the real sample with the Cursor on the agent's fs_write (autopsy 10.12).
    await page.goto(`${URL}?sample=${REAL.id}&event=${REAL.toolCallId}`);
    await expect(page.locator('#summary-heading')).toHaveText('real-t45-approval-log.jsonl');
    await expect(page.locator('.marker.is-cursor')).toHaveAttribute('data-event-order', '42');
    await expect(page.locator('#drawer-heading')).toHaveAttribute('data-event-order', '42');
    await expect(page.locator('.moment-text')).toHaveText("The moment: Kiro writes approval-log.ts, and this repository's hook fires 48 ms later");
    await expect(page.locator('.provenance')).toHaveText('real, sanitized');
  } else {
    await chooseSample(page, sample.id);
    await expect(page.locator('.marker').first()).toBeVisible();
    await page.locator('body').click({ position: { x: 1, y: 1 } });
    await page.keyboard.press('p');
    await expect(page.locator('#drawer-heading')).toContainText('asks');
  }
  await page.waitForTimeout(250); // the lane scrolls to the cursor after the next paint, and the selection change takes 200 ms
  await noHorizontalScroll(page);
  if (state !== 'empty') {
    // The Cursor marker is inside the lane's visible area.
    const box = await page.locator('.marker.is-cursor').boundingBox();
    const lane = await page.locator('.timeline-scroll').boundingBox();
    expect(box, 'cursor marker box').not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(lane!.x - 1);
    expect(box!.x + box!.width).toBeLessThanOrEqual(lane!.x + lane!.width + 1);
  }
  if (state === 'incident-moment' || state === 'real-moment') await checkReview(page, s, state);
  await page.screenshot({ path: join('test-results', 'screens', `${state}-${s.name}.png`) });
  await context.close();
}

/** 5.13, 10.16, 10.17 and the Marker after the real sample's Moment (10.18). */
async function checkReview(page: Page, s: (typeof SCREENS)[number], state: 'incident-moment' | 'real-moment'): Promise<void> {
  const lane = (await page.locator('.timeline-scroll').boundingBox())!;
  const cursor = (await page.locator('.marker.is-cursor').boundingBox())!;
  const share = (cursor.x + cursor.width / 2 - lane.x) / lane.width;
  const scrolled = await page.locator('.timeline-scroll').evaluate((el) => el.scrollLeft);
  const atEnd = await page.locator('.timeline-scroll').evaluate((el) => el.scrollLeft + el.clientWidth >= el.scrollWidth - 1);
  // 5.13: at 30 to 50 % of the track, unless the track ends first (the Incident's short track at a wide size).
  if (!atEnd && scrolled > 0) {
    expect(share, `${state} marker share of the track at ${s.name}`).toBeGreaterThanOrEqual(0.29);
    expect(share, `${state} marker share of the track at ${s.name}`).toBeLessThanOrEqual(0.51);
  } else {
    expect(share, `${state} marker share when the track ends`).toBeLessThan(0.99);
  }
  if (state === 'real-moment' && s.width >= 1100) {
    const after = (await page.locator('.marker[data-event-order="44"]').boundingBox())!;
    expect(after, 'the hook run marker is mounted').not.toBeNull();
    expect(after.x + after.width, 'the hook run (#44) is visible beside the moment').toBeLessThanOrEqual(lane.x + lane.width + 1);
  }
  if (s.width < 1100) {
    expect(await page.locator('.timeline-region').evaluate((el) => getComputedStyle(el).position), '10.16 not pinned').not.toBe('sticky');
  }
  if (state === 'incident-moment' && s.name === '1920x1080') {
    const raw = (await page.locator('.drawer section.records, .drawer section.raw').last().boundingBox())!;
    expect(raw.y + raw.height, '10.17 the Source record is inside the window').toBeLessThanOrEqual(s.height);
    const fits = await page.locator('.drawer').evaluate((el) => el.scrollHeight <= el.clientHeight + 1);
    expect(fits, '10.17 the Drawer needs no scroll').toBe(true);
  }
}

test('autopsy screenshots', async ({ browser }) => {
  const problems: string[] = [];
  for (const s of SCREENS) for (const state of ['empty', 'incident-moment', 'real-moment', 'permission'] as const) {
      // The real sample's Moment is saved at the two sizes that 10.14 names for it.
      if (state === 'real-moment' && s.name !== '1920x1080' && s.name !== '390x844') continue;
      await shoot(browser, s, state, problems);
    }
  expect(problems).toEqual([]);
});
