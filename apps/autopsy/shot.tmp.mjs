import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
const srv = spawn('node', ['e2e/serve.mjs'], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 600));
const [w, h, scale, name, query, action] = [Number(process.argv[2]||1920), Number(process.argv[3]||1080), Number(process.argv[4]||1), process.argv[5]||'a', process.argv[6]||'', process.argv[7]||''];
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: scale });
const page = await ctx.newPage();
page.on('pageerror', e => console.log('pageerror', e.message));
page.on('console', m => { if (m.type()==='error') console.log('console', m.text()); });
await page.goto('http://127.0.0.1:4173/spectertrace/autopsy/' + query);
if (action === 'incident') { await page.getByRole('button', { name: 'Open the Incident' }).click(); await page.waitForSelector('.marker'); }
if (action === 'moment') { await page.getByRole('button', { name: 'Open the Incident' }).click(); await page.waitForSelector('.marker'); await page.getByRole('button', { name: 'Go to it' }).click(); }
if (action === 'perm') { if (w < 1100) await page.getByRole('button', { name: 'Open menu' }).click(); await page.getByLabel('Sample').selectOption('session-tour'); await page.waitForSelector('.marker'); await page.keyboard.press('p'); }
await page.waitForTimeout(300);
await page.screenshot({ path: `/tmp/shots/${name}.png` });
console.log(await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]));
await b.close(); srv.kill();
