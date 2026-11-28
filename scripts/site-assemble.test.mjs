import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import fc from 'fast-check';
import { REQUIRED, assemble, referencedFiles, verify } from './lib/site-assemble.mjs';

const tmp = () => mkdtempSync(join(tmpdir(), 'st-site-'));

function write(root, files) {
  mkdirSync(root, { recursive: true });
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
}
function list(root, prefix = '') {
  if (!existsSync(root)) return {};
  const out = {};
  for (const name of readdirSync(root)) {
    const full = join(root, name);
    if (statSync(full).isDirectory()) Object.assign(out, list(full, `${prefix}${name}/`));
    else out[`${prefix}${name}`] = readFileSync(full, 'utf8');
  }
  return out;
}

const page = (css = 'site.css') => `<link rel="stylesheet" href="./${css}"><img src="./img/autopsy.png"><img src="./img/wards.png"><a href="./autopsy/">a</a><a href="./wards/">w</a>`;
const fixture = () => ({
  site: { 'index.html': page(), '404.html': '<a href="/spectertrace/">x</a>', 'site.css': 'a{}', 'img/autopsy.png': 'p1', 'img/wards.png': 'p2' },
  autopsy: { 'index.html': '<script src="./assets/a.js"></script>', 'assets/a.js': 'js' },
  wards: { 'index.html': '<script src="./assets/w.js"></script>', 'assets/w.js': 'js' },
});
function setup(f = fixture()) {
  const root = tmp();
  for (const k of ['site', 'autopsy', 'wards']) write(join(root, k), f[k]);
  return { root, args: { siteDir: join(root, 'site'), autopsyDist: join(root, 'autopsy'), wardsDist: join(root, 'wards'), outDir: join(root, '_site') } };
}

test('[4.1, 4.2] a complete assembly verifies clean', async () => {
  const { root, args } = setup();
  await assemble(args);
  assert.deepEqual(await verify(args.outDir), []);
  assert.ok(REQUIRED.every((f) => existsSync(join(args.outDir, f))));
  rmSync(root, { recursive: true, force: true });
});

test('[4.2] a missing file and a missing asset are named', async () => {
  const f = fixture();
  delete f.site['img/wards.png'];
  delete f.wards['assets/w.js'];
  const { root, args } = setup(f);
  await assemble(args);
  assert.deepEqual(await verify(args.outDir), ['img/wards.png', 'wards/assets/w.js']);
  rmSync(root, { recursive: true, force: true });
});

test('[4.3] refuses an outDir that is not named _site, and removes stale files', async () => {
  const { root, args } = setup();
  await assert.rejects(assemble({ ...args, outDir: join(root, 'other') }), /_site/);
  assert.ok(existsSync(join(root, 'site')));
  await assemble(args);
  writeFileSync(join(args.outDir, 'stale.txt'), 'x');
  await assemble(args);
  assert.ok(!existsSync(join(args.outDir, 'stale.txt')));
  rmSync(root, { recursive: true, force: true });
});

const name = fc.stringMatching(/^[a-z]{1,6}$/);
const tree = (prefix) => fc.dictionary(fc.array(name, { minLength: 1, maxLength: 2 }).map((p) => `${prefix}${p.join('/')}.txt`), fc.string({ maxLength: 12 }), { maxKeys: 5 });
/** Drops paths where one file is another's folder. */
const clean = (t) => Object.fromEntries(Object.entries(t).filter(([k]) => !Object.keys(t).some((o) => o !== k && o.startsWith(`${k.slice(0, -4)}/`))));

test('S-P1 [4.1] assemble gives the faithful union, and twice gives the same tree', async () => {
  await fc.assert(
    fc.asyncProperty(tree('s-'), tree('a-'), tree('w-'), async (s, a, w) => {
      const [site, autopsy, wards] = [clean(s), clean(a), clean(w)];
      const { root, args } = setup({ site, autopsy, wards });
      try {
        await assemble(args);
        const first = list(args.outDir);
        const expected = { ...site };
        for (const [k, v] of Object.entries(autopsy)) expected[`autopsy/${k}`] = v;
        for (const [k, v] of Object.entries(wards)) expected[`wards/${k}`] = v;
        assert.deepEqual(first, expected);
        await assemble(args);
        assert.deepEqual(list(args.outDir), first);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }),
    { numRuns: 25 },
  );
});

test('S-P2 [4.2] removing any one required file makes verify return exactly it', async () => {
  const { root, args } = setup();
  await assemble(args);
  for (const rel of REQUIRED) {
    const file = join(args.outDir, rel);
    const bytes = readFileSync(file);
    rmSync(file);
    assert.deepEqual(await verify(args.outDir), [rel]);
    writeFileSync(file, bytes);
  }
  assert.deepEqual(await verify(args.outDir), []);
  rmSync(root, { recursive: true, force: true });
});

test('S-P3 referencedFiles returns the local references and no remote, fragment, mailto or absolute ones', () => {
  const local = fc.stringMatching(/^[a-z]{1,8}(\/[a-z]{1,8}){0,2}\.(js|css|png)$/);
  const other = fc.oneof(
    fc.stringMatching(/^[a-z]{1,8}$/).map((s) => `https://${s}.example/x`),
    fc.stringMatching(/^[a-z]{1,8}$/).map((s) => `#${s}`),
    fc.stringMatching(/^[a-z]{1,8}$/).map((s) => `mailto:${s}`),
    fc.stringMatching(/^[a-z]{1,8}$/).map((s) => `/${s}/`),
  );
  fc.assert(
    fc.property(fc.array(local, { maxLength: 6 }), fc.array(other, { maxLength: 6 }), (l, o) => {
      const html = [...l.map((v) => `<img src="./${v}?v=1#x">`), ...o.map((v) => `<a href="${v}">z</a>`)].join('\n');
      assert.deepEqual(referencedFiles(html), l.map((v) => `./${v}`));
    }),
  );
});
