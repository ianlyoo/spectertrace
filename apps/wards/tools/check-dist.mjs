// Checks the built site in `dist/` (design 9; requirements 2.2, 2.4, 12.1, 12.2, 12.5). Dependency-free.
// Run: node tools/check-dist.mjs [dir]   (exit 1 and one line for each problem)
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Namespace strings that Preact writes into elements. They are names, not addresses that the page loads.
// The last entry is the "Source" link of the top bar (src/app/links.ts): a link the reader may follow, not a request.
export const SOURCE_URL = 'https://github.com/ianlyoo/spectertrace';
export const ALLOWED_URLS = ['http://www.w3.org/1998/Math/MathML', 'http://www.w3.org/1999/xhtml', 'http://www.w3.org/2000/svg', SOURCE_URL];

const CDN = /(cdn\.|unpkg\.com|jsdelivr|cdnjs|googleapis|gstatic|cloudflare|fastly|bootstrapcdn)/i;
const URL_RE = /https?:\/\/[^\s"'`)<>\\]+/g;

function files(dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...files(full));
    else out.push(full);
  }
  return out;
}

// The lazy chunk of Core's real sample (`assets/real-<id>-<hash>.js`). It is recorded session text, and a real session of
// this repository holds source code that mentions `node:` imports and `require(`. Those two rules look for code, so they
// do not apply to it. The URL and CDN rules still do.
export const SAMPLE_CHUNK = /^assets\/real-[a-z0-9-]+-[A-Za-z0-9_-]+\.js$/;

// The problems of one file's text. `name` is relative to the dist folder.
export function checkText(name, text) {
  const problems = [];
  const add = (why) => problems.push(`${name}: ${why}`);
  for (const url of text.match(URL_RE) ?? []) if (!ALLOWED_URLS.includes(url)) add(`absolute URL ${url.slice(0, 60)}`);
  if (CDN.test(text)) add('mentions a CDN host');
  const sampleData = SAMPLE_CHUNK.test(name);
  if (!sampleData && /(?:from|import\s*\(|require\s*\()\s*["']node:/.test(text)) add('imports a node: module');
  if (!sampleData && /\brequire\s*\(/.test(text)) add('calls require(');
  if (name.endsWith('.html')) {
    for (const m of text.matchAll(/\b(src|href|action|poster)\s*=\s*(["'])(.*?)\2/g)) {
      const value = m[3];
      if (value.startsWith('#')) continue;
      if (value.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(value)) add(`${m[1]} is not relative: ${value.slice(0, 60)}`);
    }
    const metas = [...text.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0].replace(/\s+/g, ' '));
    const csp = metas.find((m) => /http-equiv\s*=\s*["']Content-Security-Policy["']/i.test(m));
    const policy = csp === undefined ? null : (/content\s*=\s*"([^"]*)"/i.exec(csp)?.[1] ?? /content\s*=\s*'([^']*)'/i.exec(csp)?.[1] ?? null);
    if (policy === null) add('no Content-Security-Policy meta tag');
    else if (!policy.includes("connect-src 'none'") || !policy.includes("default-src 'self'")) add("the Content-Security-Policy lacks default-src 'self' or connect-src 'none'");
  }
  if (name.endsWith('.css')) {
    for (const m of text.matchAll(/url\(\s*["']?([^"')]*)/g)) {
      const value = m[1];
      if (value.startsWith('data:')) continue;
      if (value.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(value)) add(`url() is not relative: ${value.slice(0, 60)}`);
    }
  }
  return problems;
}

// All problems of a dist folder, and its size in bytes.
export function checkDist(dir) {
  const root = resolve(dir);
  const problems = [];
  let bytes = 0;
  const all = files(root);
  if (!all.some((f) => f.endsWith('index.html'))) problems.push('dist/index.html is missing');
  for (const file of all) {
    const name = relative(root, file).split('\\').join('/');
    const text = readFileSync(file, 'utf8');
    bytes += statSync(file).size;
    if (/\.(html|js|css|mjs|json|svg)$/.test(name)) problems.push(...checkText(name, text));
  }
  return { problems, bytes, files: all.length };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { problems, bytes, files: count } = checkDist(process.argv[2] ?? 'dist');
  for (const p of problems) console.log(p);
  console.log(`check:dist: ${problems.length === 0 ? 'clean' : `${problems.length} problem(s)`} (${count} files, ${bytes} bytes)`);
  process.exit(problems.length === 0 ? 0 : 1);
}
