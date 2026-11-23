// Fixed test cases for scripts/scan.mjs. Run with: node --test "scripts/*.test.mjs"
// Every forbidden sample is built at run time from fragments, so this file contains no literal the scan flags.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const scanScript = join(repoRoot, 'scripts', 'scan.mjs');
const BS = '\\';

function runScan(lines) {
  const dir = mkdtempSync(join(tmpdir(), 'scan-test-'));
  try {
    const file = join(dir, 'sample.txt');
    writeFileSync(file, lines.join('\n') + '\n');
    const r = spawnSync(process.execPath, [scanScript, file], { encoding: 'utf8' });
    const findings = r.stdout
      .split('\n')
      .map((l) => /^.*sample\.txt:(\d+): (\S+)$/.exec(l))
      .filter(Boolean)
      .map((m) => ({ line: Number(m[1]), rule: m[2] }));
    return { status: r.status, findings, output: r.stdout + r.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function assertFlagged(line, rule, values) {
  const r = runScan(['harmless first line', line]);
  assert.equal(r.status, 1, `expected exit 1 for ${rule}`);
  assert.deepEqual(r.findings, [{ line: 2, rule }]);
  for (const v of values) assert.ok(!r.output.includes(v), `output must not contain the matched value (${rule})`);
}

function assertClean(line) {
  const r = runScan([line]);
  assert.equal(r.status, 0, `expected clean, got: ${r.output}`);
  assert.deepEqual(r.findings, []);
}

const vol = ['/Vol', 'umes'].join('');
const usersWin = ['Us', 'ers'].join('');

test('[11.1] a path under a mounted volume is flagged, and the value is not printed', () => {
  const name = ['Some', 'Disk'].join('');
  assertFlagged(`cwd is ${vol}/${name}/proj/file.txt`, 'mounted-volume-path', [name]);
  assertFlagged(`{"workspaceRoot":"${vol}/${name}/proj"}`, 'mounted-volume-path', [name]);
});

test('[11.2] a Windows home path with JSON-escaped backslashes is flagged', () => {
  const name = ['bo', 'bby'].join('');
  const escaped = `C:${BS}${BS}${usersWin}${BS}${BS}${name}${BS}${BS}proj`;
  assertFlagged(`{"path":"${escaped}"}`, 'home-path-windows', [name]);
});

test('[11.2] a Windows home path with single backslashes is still flagged', () => {
  const name = ['bo', 'bby'].join('');
  assertFlagged(`C:${BS}${usersWin}${BS}${name}${BS}proj`, 'home-path-windows', [name]);
});

test('[11.3] placeholder names are not flagged', () => {
  assertClean(`${vol}/<name>/proj`);
  assertClean(`${vol}/*/proj`);
  assertClean(`${vol}/$VOLUME/proj`);
  assertClean(`C:${BS}${usersWin}${BS}$USER${BS}proj`);
  assertClean(`C:${BS}${BS}${usersWin}${BS}${BS}<name>${BS}${BS}proj`);
  assertClean(`${vol}/{disk}/proj`);
});

test('[11.3] a mention of the volumes folder without a name is not flagged', () => {
  assertClean(`mounted volumes live under ${vol}/...`);
  assertClean(`the ${vol} folder`);
});

// [11.4] One case per detection that existed before this change.
const existing = [
  ['home-path-macos', () => ['/Us', 'ers/', 'bob', '/x'].join('')],
  ['home-path-linux', () => ['/ho', 'me/', 'bob', '/x'].join('')],
  ['email', () => ['bob', '@', 'example', '.com'].join('')],
  ['aws-access-key-id', () => ['AK', 'IA', 'A'.repeat(16)].join('')],
  ['github-token', () => ['gh', 'p_', 'a1'.repeat(20)].join('')],
  ['sk-key', () => ['sk', '-', 'a'.repeat(24)].join('')],
  ['private-key-block', () => ['-----BEGIN ', 'RSA PRIVATE', ' KEY-----'].join('')],
  ['high-entropy-secret', () => ['api_', 'key = "', 'aZ3kQ9xT7mP2wL5n', 'R8vB4cD6fG1hJ0sY', '"'].join('')],
  ['aws-account-id', () => ['aws acc', 'ount ', '123456', '789012'].join('')],
];

for (const [rule, make] of existing) {
  test(`[11.4] existing detection still works: ${rule}`, () => {
    const sample = make();
    const hidden = rule === 'high-entropy-secret' ? ['aZ3kQ9xT7mP2wL5n'] : [sample];
    assertFlagged(`value: ${sample}`, rule, hidden);
  });
}

test('[11.4] a GitHub noreply address is allowed', () => {
  assertClean(['bob', '@users.noreply.github.com'].join(''));
});

test('[11.4] the repository passes the scan with --all', () => {
  const r = spawnSync(process.execPath, [scanScript, '--all'], { cwd: repoRoot, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('[11.5] this test file contains no literal that the scan flags', () => {
  const r = spawnSync(process.execPath, [scanScript, fileURLToPath(import.meta.url)], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
