#!/usr/bin/env node
// Writes the two landing-page screenshots, site/img/autopsy.png and site/img/wards.png, from the apps' built dist
// folders at 1920x1080, device scale 1, with the Incident loaded. Run: npm run site:shots (it builds first).
// A failed run leaves the existing files alone.
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createStaticServer, listen } from './lib/static-server.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const AUTOPSY = join(ROOT, 'apps', 'autopsy', 'dist');
const WARDS = join(ROOT, 'apps', 'wards', 'dist');
const OUT = join(ROOT, 'site', 'img');
const SIZE = { width: 1920, height: 1080 };

function fail(message) {
  console.error(`site-shots: ${message}`);
  process.exit(1);
}

for (const dir of [AUTOPSY, WARDS]) {
  if (!existsSync(join(dir, 'index.html'))) fail('an app is not built; run npm run build first');
}

const { server, origin } = await listen(
  createStaticServer([
    { prefix: '/spectertrace/autopsy/', dir: AUTOPSY },
    { prefix: '/spectertrace/wards/', dir: WARDS },
  ]),
);

const problems = [];
const shots = new Map();

/** Waits for finite animations (at most two seconds) and two frames, so the capture is of a settled page. */
async function settle(page) {
  await page.evaluate(() => {
    const finite = document.getAnimations().filter((a) => (a.effect?.getComputedTiming().endTime ?? 0) !== Infinity);
    return Promise.race([Promise.all(finite.map((a) => a.finished.catch(() => undefined))).then(() => undefined), new Promise((r) => setTimeout(r, 2000))]);
  });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
}

/** Removes focus from whatever the app focused, so no :focus-visible ring is in the capture (a mouse visitor never sees it). */
async function blurFocus(page) {
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
}

async function noHorizontalScroll(page, name) {
  const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  if (scroll > client) problems.push(`${name}: page is ${scroll}px wide in a ${client}px viewport`);
}

async function open(browser, name) {
  const context = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.on('pageerror', (e) => problems.push(`${name}: pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`${name}: console error: ${m.text()}`);
  });
  return { context, page };
}

const browser = await chromium.launch();
try {
  {
    const { context, page } = await open(browser, 'autopsy');
    await page.goto(`${origin}/spectertrace/autopsy/`);
    await page.getByRole('button', { name: 'Open the Incident' }).click();
    await page.locator('.marker').first().waitFor();
    await page.getByRole('button', { name: 'Go to it' }).click();
    await page.locator('#drawer-heading[data-event-order="10"]').waitFor({ timeout: 5000 });
    await page.locator('.marker.is-cursor[data-event-order="10"]').waitFor({ timeout: 5000 });
    await page.waitForTimeout(250); // the lane scrolls to the cursor after the next paint
    await blurFocus(page);
    await settle(page);
    await noHorizontalScroll(page, 'autopsy');
    shots.set('autopsy.png', await page.screenshot());
    await context.close();
  }
  {
    const { context, page } = await open(browser, 'wards');
    await page.goto(`${origin}/spectertrace/wards/`);
    await page.getByRole('button', { name: 'Load the Incident' }).click();
    await page.locator('tr.result-row').nth(4).waitFor({ timeout: 5000 });
    const toggle = page.getByRole('switch', { name: /Headless/ });
    await toggle.focus();
    await page.keyboard.press('Space');
    if (!(await toggle.isChecked())) problems.push('wards: the Headless switch did not turn on');
    const point = page.locator('tr.point-row');
    await point.locator('[data-word="unanswered"]').first().waitFor({ timeout: 5000 }).catch(() => undefined);
    const words = await point.locator('[data-word]').evaluateAll((els) => els.map((e) => e.getAttribute('data-word')));
    if (words[0] !== 'unanswered' || words[1] !== 'allow') problems.push(`wards: the divergence shows ${JSON.stringify(words)}, not unanswered and allow`);
    await blurFocus(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await settle(page);
    await noHorizontalScroll(page, 'wards');
    shots.set('wards.png', await page.screenshot());
    await context.close();
  }
} finally {
  await browser.close();
  server.close();
}

if (problems.length > 0) fail(`nothing written:\n  ${problems.join('\n  ')}`);

mkdirSync(OUT, { recursive: true });
for (const [name, bytes] of shots) {
  const temporary = join(OUT, `${name}.tmp`);
  writeFileSync(temporary, bytes);
  renameSync(temporary, join(OUT, name));
  console.log(`site-shots: wrote site/img/${name} (${bytes.length} bytes)`);
}
