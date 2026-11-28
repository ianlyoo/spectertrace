import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { createStaticServer, listen } from './lib/static-server.mjs';

let root;
let origin;
let server;

before(async () => {
  root = mkdtempSync(join(tmpdir(), 'st-static-'));
  mkdirSync(join(root, 'a', 'sub'), { recursive: true });
  writeFileSync(join(root, 'a', 'index.html'), '<p>a</p>');
  writeFileSync(join(root, 'a', 'sub', 'index.html'), '<p>sub</p>');
  writeFileSync(join(root, 'a', 'x.css'), 'body{}');
  writeFileSync(join(root, 'secret.txt'), 'no');
  writeFileSync(join(root, 'nf.html'), '<p>nf</p>');
  ({ server, origin } = await listen(createStaticServer([{ prefix: '/p/', dir: join(root, 'a') }], { notFound: join(root, 'nf.html') })));
});

after(() => {
  server.close();
  rmSync(root, { recursive: true, force: true });
});

test('serves a file under its prefix with a content type', async () => {
  const res = await fetch(`${origin}/p/x.css`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/css/);
  assert.equal(await res.text(), 'body{}');
});

test('a trailing slash and the bare prefix serve index.html', async () => {
  assert.equal(await (await fetch(`${origin}/p/`)).text(), '<p>a</p>');
  assert.equal(await (await fetch(`${origin}/p/sub/`)).text(), '<p>sub</p>');
});

test('a path outside every prefix, or a missing file, gets 404 with the notFound body', async () => {
  for (const path of ['/other/', '/p/none.html']) {
    const res = await fetch(`${origin}${path}`);
    assert.equal(res.status, 404);
    assert.equal(await res.text(), '<p>nf</p>');
  }
});

test('a path that escapes the folder is not read', async () => {
  const res = await fetch(`${origin}/p/%2e%2e/secret.txt`);
  assert.notEqual(res.status, 200);
  const raw = await fetch(`${origin}/p/..%2Fsecret.txt`);
  assert.notEqual(raw.status, 200);
});

test('HEAD has no body and other methods are refused', async () => {
  const head = await fetch(`${origin}/p/`, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.equal((await fetch(`${origin}/p/`, { method: 'POST' })).status, 405);
});
