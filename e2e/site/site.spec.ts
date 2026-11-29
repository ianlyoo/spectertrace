// Serves _site/ under /spectertrace/ as GitHub Pages does and checks the landing page, both apps and their cross-links.
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { createStaticServer, listen } from '../../scripts/lib/static-server.mjs';

const SITE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '_site');
const BASE = '/spectertrace/';

let origin = '';
let close: () => void = () => undefined;

test.beforeAll(async () => {
  if (!existsSync(join(SITE, 'index.html'))) throw new Error('_site/ is missing; run npm run build:site first');
  const started = await listen(createStaticServer([{ prefix: BASE, dir: SITE }], { notFound: join(SITE, '404.html') }));
  origin = started.origin;
  close = () => started.server.close();
});
test.afterAll(() => close());

/** Collects console errors, page errors and every request URL that leaves the test server. */
function watch(page: Page): { problems: string[]; foreign: string[] } {
  const seen = { problems: [] as string[], foreign: [] as string[] };
  page.on('pageerror', (e) => seen.problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') seen.problems.push(`console error: ${m.text()}`);
  });
  page.on('request', (r) => {
    if (!r.url().startsWith(origin) && !r.url().startsWith('data:')) seen.foreign.push(r.url());
  });
  return seen;
}

async function noHorizontalScroll(page: Page): Promise<void> {
  const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  expect(scroll, 'page scrollWidth').toBeLessThanOrEqual(client!);
}

test('[5.2] the landing page links resolve, and every local reference exists', async ({ page, request }) => {
  const seen = watch(page);
  await page.goto(`${origin}${BASE}`);
  await expect(page.getByRole('heading', { level: 1, name: 'SpecterTrace' })).toBeVisible();
  for (const [name, path] of [['Open Autopsy', 'autopsy/'], ['Open Wards', 'wards/']] as const) {
    const href = await page.getByRole('link', { name }).getAttribute('href');
    expect(href).toBe(`./${path}`);
    expect((await request.get(`${origin}${BASE}${path}`)).status()).toBe(200);
  }
  const refs = await page.evaluate(() => [...document.querySelectorAll('[src], [href]')].map((e) => (e as HTMLAnchorElement).href || (e as HTMLImageElement).src));
  for (const url of refs) {
    if (!url.startsWith(origin)) {
      expect(['https://github.com/ianlyoo/spectertrace', 'https://youtu.be/XwW8_c_qY5A', 'https://github.com/ianlyoo/spectertrace#how-we-used-kiro'], url).toContain(url);
      continue;
    }
    expect((await request.get(url)).status(), url).toBe(200);
  }
  for (const img of await page.locator('img').all()) expect(await img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBe(1920);
  expect(seen.problems).toEqual([]);
  expect(seen.foreign).toEqual([]);
});

test('[5.3, 5.6] Autopsy opens the Incident on the moment', async ({ page }) => {
  const seen = watch(page);
  await page.goto(`${origin}${BASE}autopsy/`);
  await page.getByRole('button', { name: 'Open the Incident' }).click();
  await page.getByRole('button', { name: 'Go to it' }).click();
  await expect(page.locator('.marker.is-cursor')).toHaveAttribute('data-event-order', '10');
  expect(seen.problems).toEqual([]);
  expect(seen.foreign).toEqual([]);
});

test('[5.3, 5.6] Wards loads the Incident with five result rows', async ({ page }) => {
  const seen = watch(page);
  await page.goto(`${origin}${BASE}wards/`);
  await page.getByRole('button', { name: 'Load the Incident' }).click();
  await expect(page.locator('tr.result-row')).toHaveCount(5);
  expect(seen.problems).toEqual([]);
  expect(seen.foreign).toEqual([]);
});

test('[5.4] the apps link to each other', async ({ page }) => {
  await page.goto(`${origin}${BASE}autopsy/`);
  await page.getByRole('link', { name: /Wards/ }).first().click();
  await expect(page).toHaveURL(`${origin}${BASE}wards/`);
  await expect(page.getByRole('heading', { level: 1, name: 'Wards' })).toBeVisible();
  await page.getByRole('link', { name: 'Autopsy', exact: true }).click();
  await expect(page).toHaveURL(`${origin}${BASE}autopsy/`);
  await expect(page.getByRole('button', { name: 'Open the Incident' })).toBeVisible();
});

test('[1.4a, 1.4b] screenshots link to the apps, and headings and Open links are above the fold at 1280x720', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(`${origin}${BASE}`);
  for (const [alt, href, heading, open] of [[/^Autopsy, the light app/, './autopsy/', 'Autopsy', 'Open Autopsy'], [/^Wards, the dark app/, './wards/', 'Wards', 'Open Wards']] as const) {
    await expect(page.getByRole('link', { name: alt })).toHaveAttribute('href', href);
    for (const box of [await page.getByRole('heading', { level: 2, name: heading }).boundingBox(), await page.getByRole('link', { name: open, exact: true }).boundingBox()]) {
      expect(box!.y + box!.height, `${heading} bottom edge`).toBeLessThanOrEqual(720);
    }
  }
});

for (const width of [1920, 1280, 390]) {
  test(`[5.5, 2.3] no horizontal scroll at ${width} px, and a missing path gets the 404 page`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${origin}${BASE}`);
    await noHorizontalScroll(page);
    const missing = await page.goto(`${origin}${BASE}nothing/here`);
    expect(missing!.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1, name: 'Not found' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Go to SpecterTrace' })).toHaveAttribute('href', BASE);
    await noHorizontalScroll(page);
  });
}
