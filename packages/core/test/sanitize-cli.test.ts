import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sanitize } from '../src/index.js';
import { entryProblems, manifestProblems } from './support/fixtureManifest.js';
import { accountId, apiKey, email, githubToken, macPath, windowsPath } from './support/secrets.js';

const here = fileURLToPath(new URL('..', import.meta.url));
const cli = join(here, 'tools', 'sanitize-file.mjs');
const dist = join(here, 'dist', 'index.js');
const scan = join(here, '..', '..', 'scripts', 'scan.mjs');

let dir = '';
beforeAll(() => {
  // The tool imports the built package: `npm test` builds it first.
  expect(existsSync(dist), 'packages/core/dist is missing: run npm run build').toBe(true);
  dir = mkdtempSync(join(tmpdir(), 'sanitize-cli-'));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const run = (...args: string[]) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', cwd: dir });
const at = (name: string) => join(dir, name);
const write = (name: string, text: string): string => {
  writeFileSync(at(name), text);
  return at(name);
};

const ROOT = macPath('rootuser', 'ci/app').replace(/\/$/, '');
const SECRETS = { token: githubToken('cli1'), key: apiKey('cli2'), mail: email('cli3'), acct: accountId('cli4'), win: windowsPath('cliuser') };
const INPUT =
  [
    JSON.stringify({ id: '1', payload: { type: 'session_start', workspaceRoot: ROOT, content: `in ${ROOT}/src` } }),
    JSON.stringify({ id: '2', payload: { type: 'user', content: `use ${SECRETS.token} and ${SECRETS.key}, write ${SECRETS.mail}, ${SECRETS.win}` } }),
    JSON.stringify({ id: '3', payload: { account: SECRETS.acct } }),
    `[INFO] opened ${macPath('plainuser', 'f')}`,
  ].join('\n') + '\n';

describe('the sanitize tool: a run', () => {
  const input = () => write('in-1.jsonl', INPUT);

  it('[7.1] writes the sanitized text to the output, and the text equals what `sanitize` returns', () => {
    const r = run(input(), at('out-1.jsonl'));
    expect(r.status).toBe(0);
    expect(readFileSync(at('out-1.jsonl'), 'utf8')).toBe(sanitize(INPUT).text);
  });

  it('[7.1] the output passes the scan, and the input does not (the setup is real)', () => {
    const before = spawnSync(process.execPath, [scan, at('in-1.jsonl')], { encoding: 'utf8' });
    expect(before.status).toBe(1);
    run(input(), at('out-2.jsonl'));
    const after = spawnSync(process.execPath, [scan, at('out-2.jsonl')], { encoding: 'utf8' });
    expect(after.stdout + after.stderr).toMatch(/clean/);
    expect(after.status).toBe(0);
  });

  it('[7.8] prints numbers only: the version and the report, and no value from the input, no root and no path', () => {
    const r = run(input(), at('out-3.jsonl'));
    const printed = JSON.parse(r.stdout) as { sanitizedWith: string; report: Record<string, unknown> };
    expect(Object.keys(printed).sort()).toEqual(['report', 'sanitizedWith']);
    expect(printed.sanitizedWith).toBe((JSON.parse(readFileSync(join(here, 'package.json'), 'utf8')) as { version: string }).version);
    expect(Object.keys(printed.report).sort()).toEqual(['categories', 'distinctValues', 'linesChanged', 'linesTotal']);
    expect(printed.report).toEqual(JSON.parse(JSON.stringify(sanitize(INPUT).report)));
    const all = r.stdout + r.stderr;
    for (const value of [...Object.values(SECRETS), ROOT, 'rootuser', 'plainuser', 'cliuser', dir, 'in-1.jsonl', 'out-3.jsonl']) expect(all.includes(value), value).toBe(false);
    expect(r.stderr).toBe('');
  });

  it('[7.11] --root names a root that the file does not name itself, once for each root', () => {
    const known = macPath('otheruser', 'ci/two').replace(/\/$/, '');
    write('in-4.jsonl', `${JSON.stringify({ a: `${known}/x ${ROOT}/y` })}\n`);
    const r = run(at('in-4.jsonl'), at('out-4.jsonl'), '--root', known, '--root', ROOT);
    expect(r.status).toBe(0);
    expect(JSON.parse(readFileSync(at('out-4.jsonl'), 'utf8'))).toEqual({ a: '/workspace/project/x /workspace/project-2/y' });
    expect(r.stdout.includes('otheruser')).toBe(false);
    const flagFirst = run('--root', known, at('in-4.jsonl'), at('out-4b.jsonl'));
    expect(flagFirst.status).toBe(0);
    expect(JSON.parse(readFileSync(at('out-4b.jsonl'), 'utf8'))).toEqual({ a: '/workspace/project/x <HOME_1>/ci/app/y' });
  });

  it('[7.8] the input is not changed', () => {
    const before = readFileSync(input(), 'utf8');
    run(at('in-1.jsonl'), at('out-5.jsonl'));
    expect(readFileSync(at('in-1.jsonl'), 'utf8')).toBe(before);
  });
});

describe('the sanitize tool: refusals', () => {
  it('[7.10] an output that exists is refused, and the file is left exactly as it was', () => {
    write('in-6.jsonl', INPUT);
    const out = write('out-6.jsonl', 'precious');
    const stat = statSync(out);
    const r = run(at('in-6.jsonl'), out);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/already exists/);
    expect(r.stdout).toBe('');
    expect(readFileSync(out, 'utf8')).toBe('precious');
    expect(statSync(out).mtimeMs).toBe(stat.mtimeMs);
  });

  it('[7.10] a second run onto the output of the first is refused, and the first output stays', () => {
    write('in-7.jsonl', INPUT);
    expect(run(at('in-7.jsonl'), at('out-7.jsonl')).status).toBe(0);
    const first = readFileSync(at('out-7.jsonl'), 'utf8');
    const again = run(at('in-7.jsonl'), at('out-7.jsonl'));
    expect(again.status).toBe(1);
    expect(readFileSync(at('out-7.jsonl'), 'utf8')).toBe(first);
  });

  it('[7.10] the input and the output may not be the same file, even when spelled differently', () => {
    const path = write('in-8.jsonl', INPUT);
    for (const out of [path, join(dir, '.', 'in-8.jsonl'), join(dir, 'x', '..', 'in-8.jsonl')]) {
      const r = run(path, out);
      expect(r.status, out).toBe(1);
      expect(r.stderr).toMatch(/same file/);
    }
    expect(readFileSync(path, 'utf8')).toBe(INPUT);
  });

  it('[7.10] an input that is missing, or a folder, is refused and no output is created', () => {
    expect(run(at('no-such-file'), at('out-9.jsonl')).status).toBe(1);
    expect(existsSync(at('out-9.jsonl'))).toBe(false);
    const r = run(dir, at('out-9b.jsonl'));
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/not a file/);
    expect(existsSync(at('out-9b.jsonl'))).toBe(false);
  });

  it('[7.10] an input over 200 MB is refused, and no output is created', () => {
    const big = write('in-big.jsonl', '');
    truncateSync(big, 201 * 1024 * 1024);
    const r = run(big, at('out-big.jsonl'));
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/too large/);
    expect(existsSync(at('out-big.jsonl'))).toBe(false);
  });

  it('[7.10] an output whose folder does not exist is refused', () => {
    write('in-10.jsonl', INPUT);
    const r = run(at('in-10.jsonl'), join(dir, 'missing-folder', 'out.jsonl'));
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/cannot be written/);
    expect(r.stderr.includes(dir)).toBe(false);
  });
});

describe('the sanitize tool: usage', () => {
  const before = () => readdirSync(dir).sort();

  it('[7.10] with no argument, one argument, three paths or a flag it does not know, it prints the usage and exits 2, and creates nothing', () => {
    write('in-11.jsonl', INPUT);
    const files = before();
    for (const args of [[], [at('in-11.jsonl')], [at('in-11.jsonl'), at('o1'), at('o2')], [at('in-11.jsonl'), at('o3'), '--force'], ['--help']]) {
      const r = run(...args);
      expect(r.status, args.join(' ')).toBe(2);
      expect(r.stderr).toMatch(/^usage: node tools\/sanitize-file\.mjs <input> <output>/);
      expect(r.stdout).toBe('');
    }
    expect(before()).toEqual(files);
  });

  it('[7.10] a flag that the tool does not know is never taken for a path: no file is written under its name', () => {
    write('in-13.jsonl', INPUT);
    const files = before();
    for (const args of [['--force', at('in-13.jsonl')], [at('in-13.jsonl'), '--force'], ['--out', at('in-13.jsonl')]]) {
      expect(run(...args).status, args.join(' ')).toBe(2);
    }
    expect(before()).toEqual(files);
  });

  it('[7.10] --root with no value, or with another flag as its value, is a usage error', () => {
    write('in-12.jsonl', INPUT);
    for (const args of [[at('in-12.jsonl'), at('o4'), '--root'], [at('in-12.jsonl'), at('o5'), '--root', '--root', 'x'], [at('in-12.jsonl'), at('o6'), '--root', '']]) {
      expect(run(...args).status, args.join(' ')).toBe(2);
    }
    expect(existsSync(at('o4')) || existsSync(at('o5')) || existsSync(at('o6'))).toBe(false);
  });

  it('[7.10] the tool has no default path: nothing is read or written when it is given none', () => {
    const files = before();
    const r = run();
    expect(r.status).toBe(2);
    expect(before()).toEqual(files);
  });

  it('[7.10] the source of the tool names no home folder, no default path and no other module than the built package', () => {
    const source = readFileSync(cli, 'utf8');
    expect(source).not.toMatch(/homedir|process\.env|\.kiro|os\.|tmpdir|HOME/);
    expect([...source.matchAll(/from '([^']+)'/g)].map((m) => m[1])).toEqual(['node:fs', 'node:path', 'node:url']);
    expect(source).toContain("flag: 'wx'");
  });
});

describe('the manifest check for sanitized fixtures', () => {
  const sanitized = {
    path: 'sanitized/run-1.jsonl',
    kind: 'sanitized',
    description: 'A headless run with a write to .gitignore.',
    sanitizedWith: '0.0.0',
    report: { linesTotal: 12, linesChanged: 3, categories: { email: 1 }, distinctValues: { email: 1 } },
    reviewer: { note: 'Read every line; nothing personal left.', reviewedOn: '2026-12-01' },
  };
  const synthetic = { path: 'synthetic/a.jsonl', kind: 'synthetic', description: 'A hand written stream with invented values.' };

  it('[7.10] a complete sanitized entry and a synthetic entry pass', () => {
    expect(entryProblems(sanitized)).toEqual([]);
    expect(entryProblems(synthetic)).toEqual([]);
    expect(manifestProblems({ files: [sanitized, synthetic] })).toEqual([]);
  });

  it('[7.10] a sanitized entry without the version, the report or the reviewer note is refused, each with its own message', () => {
    const without = (key: string) => Object.fromEntries(Object.entries(sanitized).filter(([k]) => k !== key));
    expect(entryProblems(without('sanitizedWith'))).toEqual(['sanitized/run-1.jsonl: a sanitized entry needs sanitizedWith (the version the tool printed)']);
    expect(entryProblems(without('report'))).toEqual(['sanitized/run-1.jsonl: a sanitized entry needs the report that the tool printed']);
    expect(entryProblems(without('reviewer'))).toEqual(['sanitized/run-1.jsonl: a sanitized entry needs a reviewer note']);
  });

  it('[7.10] a report with a value in it, a count that is not a count, or a reviewer note that is empty or has a bad date is refused', () => {
    const bad = (patch: object) => entryProblems({ ...sanitized, ...patch }).length;
    expect(bad({ report: { ...sanitized.report, extra: 'x' } })).toBe(1);
    expect(bad({ report: { ...sanitized.report, linesTotal: -1 } })).toBe(1);
    expect(bad({ report: { ...sanitized.report, categories: { email: 'one' } } })).toBe(1);
    expect(bad({ report: { ...sanitized.report, distinctValues: [] } })).toBe(1);
    expect(bad({ reviewer: { note: '', reviewedOn: '2026-12-01' } })).toBe(1);
    expect(bad({ reviewer: { note: 'Read every line; fine.', reviewedOn: 'yesterday' } })).toBe(1);
    expect(bad({ sanitizedWith: '' })).toBe(1);
  });

  it('[7.10] a synthetic entry may not carry the sanitizer fields, and the folder has to fit the kind', () => {
    expect(entryProblems({ ...synthetic, report: sanitized.report }).length).toBe(1);
    expect(entryProblems({ ...synthetic, reviewer: sanitized.reviewer, sanitizedWith: 'x' }).length).toBe(2);
    expect(entryProblems({ ...synthetic, path: 'sanitized/a.jsonl' }).length).toBe(1);
    expect(entryProblems({ ...sanitized, path: 'synthetic/a.jsonl' }).length).toBe(1);
    expect(entryProblems({ ...synthetic, kind: 'real' }).length).toBe(1);
  });

  it('[7.10] the manifest as a whole: a path listed twice, a path out of order, files that are not an array, an entry that is not an object', () => {
    expect(manifestProblems({ files: [synthetic, synthetic] })).toContain('(manifest): a path is listed twice');
    expect(manifestProblems({ files: [synthetic, sanitized] })).toContain('(manifest): paths are not in sorted order');
    expect(manifestProblems({ files: 'x' })).toEqual(['(manifest): files must be an array']);
    expect(manifestProblems(null)).toEqual(['(manifest): files must be an array']);
    expect(manifestProblems({ files: [5] })).toEqual(['(entry): not an object']);
  });
});
