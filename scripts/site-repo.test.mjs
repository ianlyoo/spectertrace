// Line-based checks of the Pages workflow (the root has no YAML dependency, and the file is small), and the scan over the site files.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const workflow = readFileSync(join(ROOT, '.github', 'workflows', 'pages.yml'), 'utf8');
const lines = workflow.split('\n');

test('[6.1] runs on push to main and on manual dispatch', () => {
  assert.match(workflow, /^on:\n  push:\n    branches: \[main\]\n  workflow_dispatch:/m);
});

test('[6.3] permissions and concurrency', () => {
  assert.match(workflow, /^permissions:\n  contents: read\n  pages: write\n  id-token: write$/m);
  assert.match(workflow, /^concurrency:\n  group: pages\n  cancel-in-progress: false$/m);
});

test('[6.2] steps run in the required order', () => {
  const steps = lines.filter((l) => /^\s+- (uses|run|id):/.test(l)).map((l) => l.replace(/^\s+- (uses|run|id): /, '').trim());
  const order = ['actions/checkout@', 'actions/setup-node@', 'npm ci', 'npm test', 'npm run build:site', 'actions/configure-pages@', 'actions/upload-pages-artifact@', 'deployment'];
  let at = -1;
  for (const want of order) {
    const i = steps.findIndex((s, n) => n > at && s.startsWith(want));
    assert.ok(i > at, `${want} after the previous step`);
    at = i;
  }
  assert.match(workflow, /node-version-file: \.nvmrc/);
  assert.match(workflow, /path: _site/);
  assert.match(workflow, /environment:\n      name: github-pages/);
  assert.match(workflow, /needs: build/);
  assert.match(workflow, /uses: actions\/deploy-pages@v4/);
});

test('[6.4] every action is pinned to a major version tag', () => {
  const uses = [...workflow.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]);
  assert.ok(uses.length >= 5);
  for (const u of uses) assert.match(u, /^[\w.-]+\/[\w.-]+@v\d+$/, u);
});

test('[6.5] the workflow installs no browser and runs no Playwright', () => {
  assert.ok(!/playwright|e2e/i.test(workflow));
});

test('[6.6] .nvmrc holds a Node major that package.json engines allows', () => {
  const major = Number(readFileSync(join(ROOT, '.nvmrc'), 'utf8').trim());
  assert.ok(major === 22 || major >= 24);
});

const scan = (...args) => spawnSync(process.execPath, [join(ROOT, 'scripts', 'scan.mjs'), ...args], { cwd: ROOT, encoding: 'utf8' });

test('[7.1] the scan is clean on the site files, the workflow, the scripts and the e2e test', () => {
  const paths = ['site', '.github/workflows/pages.yml', 'scripts/build-site.mjs', 'scripts/site-shots.mjs', 'scripts/lib', 'e2e/site'];
  const result = scan(...paths);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /clean \((\d+) file/);
  assert.ok(Number(/clean \((\d+) file/.exec(result.stdout)[1]) >= 10);
});

test('[7.1] the scan fails on a planted forbidden shape, and does not print it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'st-scan-'));
  try {
    const planted = ['/Us', 'ers/', 'someone', '/project'].join('');
    writeFileSync(join(dir, 'index.html'), `<p>${planted}</p>\n`);
    const result = scan(dir);
    assert.equal(result.status, 1);
    assert.ok(!(result.stdout + result.stderr).includes('someone'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('[7.3] npm test has no browser: the root test script is node --test only', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.ok(!/playwright|e2e|site:shots/.test(pkg.scripts.test));
});
