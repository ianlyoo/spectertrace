import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SITE = join(dirname(fileURLToPath(import.meta.url)), '..', 'site');
const read = (f) => readFileSync(join(SITE, f), 'utf8');
const html = read('index.html');
const notFound = read('404.html');
const css = read('site.css');
const ALLOWED_REMOTE = ['https://github.com/ianlyoo/spectertrace', 'https://youtu.be/XwW8_c_qY5A', 'https://github.com/ianlyoo/spectertrace#how-we-used-kiro'];

function pngSize(file) {
  const b = readFileSync(join(SITE, file));
  assert.equal(b.subarray(1, 4).toString(), 'PNG');
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}
function luminance(hex) {
  const h = hex.length === 4 ? [...hex.slice(1)].map((c) => c + c).join('') : hex.slice(1);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const token = (name) => new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{3,6})`).exec(css)[1];

test('[1.2] one h1, then the apps, the skeleton and the footer, in that order', () => {
  assert.equal((html.match(/<h1[ >]/g) ?? []).length, 1);
  const at = ['<h1>SpecterTrace</h1>', 'id="autopsy-h"', 'id="wards-h"', 'id="core-h"', '<footer>'].map((s) => html.indexOf(s));
  assert.ok(at.every((n) => n >= 0));
  assert.deepEqual([...at].sort((a, b) => a - b), at);
  assert.match(html, /Replay a Kiro agent's run, then test a permission rule against it before you trust it\./);
});

test('[1.4, 1.6, 1.7] links and footer text', () => {
  assert.match(html, /<a href="\.\/autopsy\/">Open Autopsy<\/a>/);
  assert.match(html, /<a href="\.\/wards\/">Open Wards<\/a>/);
  for (const w of ['adapters for the IDE session file and the CLI stream', 'deterministic replay', 'permissions evaluator checked against Kiro', 'sanitizer', 'packages/core']) assert.ok(html.includes(w), w);
  assert.ok(html.includes('#how-we-used-kiro'));
  const footer = html.slice(html.indexOf('<footer>'));
  assert.match(footer, /Source<\/a>/);
  assert.match(footer, /<a href="https:\/\/youtu\.be\/XwW8_c_qY5A">Demo video<\/a>/);
  assert.match(footer, /MIT/);
  assert.match(footer, /built with Kiro for Kiroween 2026/);
});

test('[1.4a] each screenshot is a link to its app, and the text links stay', () => {
  for (const app of ['autopsy', 'wards']) {
    assert.match(html, new RegExp(`<a class="shot" href="\\./${app}/"><img src="\\./img/${app}\\.png"[^>]* alt="[^"]+" ?/></a>`));
  }
});

test('[3.4] image width and height equal the PNG header, alt is not generic', () => {
  const imgs = [...html.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]);
  assert.equal(imgs.length, 2);
  for (const tag of imgs) {
    const src = /src="\.\/([^"]+)"/.exec(tag)[1];
    const [w, h] = pngSize(src);
    assert.ok(tag.includes(`width="${w}"`) && tag.includes(`height="${h}"`), src);
    const alt = /alt="([^"]+)"/.exec(tag)?.[1] ?? '';
    assert.ok(alt.length > 40 && !/^screenshot/i.test(alt), src);
  }
});

test('[1.1, 1.8, 2.6] no script, no remote source, CSP present, no decoration', () => {
  for (const page of [html, notFound]) {
    assert.ok(!/<script/i.test(page));
    const csp = /Content-Security-Policy" content="([^"]+)"/.exec(page)[1];
    for (const d of ["default-src 'self'", "connect-src 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'none'"]) assert.ok(csp.includes(d), d);
    assert.ok(!/https?:/.test(csp));
    for (const url of page.match(/https?:\/\/[^"' )<]+/g) ?? []) assert.ok(ALLOWED_REMOTE.includes(url), url);
    assert.ok(!/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u.test(page), 'emoji');
  }
  for (const word of ['gradient', 'box-shadow', 'text-shadow', 'backdrop-filter', 'filter:', '@import', 'url(http']) assert.ok(!css.includes(word), word);
  assert.ok(!/animation|transition/.test(css));
});

test('[2.1, 2.2] contrast of text, muted text and accent on the background is at least 7:1', () => {
  const bg = token('bg');
  for (const name of ['text', 'muted', 'accent']) assert.ok(ratio(token(name), bg) >= 7, name);
  assert.ok(/a:focus-visible/.test(css));
  assert.ok(/text-decoration:\s*underline/.test(css));
});

test('[2.5, 4.4] lang, title, description, landmarks; 404 links to the landing page by absolute path', () => {
  assert.match(html, /<html lang="en">/);
  assert.match(html, /<title>[^<]+<\/title>/);
  assert.match(html, /<meta name="description" content="[^"]+"/);
  assert.ok(html.includes('<main>') && html.includes('<footer>'));
  assert.ok(notFound.includes('href="/spectertrace/"') && notFound.includes('href="/spectertrace/site.css"'));
  assert.match(notFound, /Not found/);
});
