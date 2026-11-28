import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { MAX_PERMISSIONS_TEXT, bundledSamples, compareRun, evaluate, formatRules, loadLog, parsePermissions } from '../src/index.js';
import type { CompareReport, Mode, Request } from '../src/index.js';
import { arbMode, arbRuleSet } from './support/arbitraries-rules.js';
import { readText } from './support/files.js';

const here = fileURLToPath(new URL('..', import.meta.url));
const cli = join(here, 'tools', 'compare.mjs');
const dist = join(here, 'dist', 'index.js');
const repoRoot = join(here, '..', '..');
const fixtures = join(here, 'fixtures', 'synthetic');
const RULES_A = join(fixtures, 'rules-a.yaml');
const RULES_B = join(fixtures, 'rules-b.yaml');

const incident = bundledSamples.find((s) => s.id === 'incident-gitignore');
if (incident === undefined) throw new Error('the Incident is not bundled');
const ROOT = incident.workspaceRoot;

let dir = '';
beforeAll(() => {
  // The tool imports the built package: `npm test` builds it first.
  expect(existsSync(dist), 'packages/core/dist is missing: run npm run build').toBe(true);
  dir = mkdtempSync(join(tmpdir(), 'compare-cli-'));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const at = (name: string): string => join(dir, name);
const write = (name: string, text: string): string => {
  writeFileSync(at(name), text);
  return at(name);
};
const run = (...args: string[]) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', cwd: dir });
const SAMPLE = ['--sample', 'incident-gitignore'];
const USAGE_FIRST = 'usage: node packages/core/tools/compare.mjs <log> --a <rules-a.yaml>';

describe('the compare tool on the Incident', () => {
  it('[14.11, 14.6, 14.8] rules A and B print the divergence at request 2 and exit 3', () => {
    const r = run(...SAMPLE, '--a', RULES_A, '--b', RULES_B);
    expect(r.status).toBe(3);
    expect(r.stderr).toBe('');
    expect(r.stdout).toBe(
      [
        'mode: interactive',
        '#  request              A      B',
        '1  read README.md       allow  allow',
        '2  write to README.md   ask    allow  <- A and B differ here',
        '3  read .gitignore      allow  allow',
        '4  write to .gitignore  ask    ask',
        '5  write to .gitignore  ask    ask',
        '',
        'A vs B over the first 2 of 5 recorded requests; later rows are not counted. They differ at request 2.',
        'compared 2, differing 1, not comparable 0',
        '',
      ].join('\n'),
    );
  });

  it('[14.11, 14.5] headless mode turns the asks into unanswered, and the point stays at request 2', () => {
    const r = run(...SAMPLE, '--a', RULES_A, '--b', RULES_B, '--headless');
    expect(r.status).toBe(3);
    expect(r.stdout).toContain('mode: headless');
    expect(r.stdout).toContain('2  write to README.md   unanswered  allow       <- A and B differ here');
    expect(r.stdout).toContain('4  write to .gitignore  unanswered  unanswered');
    expect(r.stdout).not.toMatch(/\bask\b/);
  });

  it('[14.7, 14.1] a log file with --root gives the same table as the bundled sample', () => {
    const file = write('incident.jsonl', incident.text);
    const fromFile = run(file, '--a', RULES_A, '--b', RULES_B, '--root', ROOT);
    const fromSample = run(...SAMPLE, '--a', RULES_A, '--b', RULES_B);
    expect(fromFile.status).toBe(3);
    expect(fromFile.stdout).toBe(fromSample.stdout);
  });

  it('[14.7] --root overrides the root of the sample', () => {
    const r = run(...SAMPLE, '--a', RULES_A, '--root', '/elsewhere');
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('read /workspace/project/README.md');
  });

  it('[14.6, 14.4] with only --a the table shows A against what the log recorded, and exits 0', () => {
    const r = run(...SAMPLE, '--a', RULES_A);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('#  request              A      recorded');
    expect(r.stdout).toContain('2  write to README.md   ask    recorded: no permission request in the log; the call ran');
    expect(r.stdout).toContain('A over 5 recorded requests.');
    expect(r.stdout).not.toContain('<-');
  });

  it('[14.8] the same rules as A and B exit 0 and say there is no difference', () => {
    const r = run(...SAMPLE, '--a', RULES_A, '--b', RULES_A);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('A vs B over 5 recorded requests: no difference.');
  });

  it('[14.8] in headless mode an unanswered row that is the same under both rule sets is not a difference: exit 0', () => {
    const r = run(...SAMPLE, '--a', RULES_A, '--b', RULES_A, '--headless');
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('<- the call does not run here, because nobody could answer');
    expect(r.stdout).toContain('The call at request 2 does not run, because nobody could answer.');
  });

  it('[14.6] --json prints the report of compareRun, as one document and nothing else', () => {
    const a = parsePermissions(readText(RULES_A), 'A').ruleSet;
    const b = parsePermissions(readText(RULES_B), 'B').ruleSet;
    const events = loadLog(incident.text, incident.fileLabel).events;
    for (const mode of ['interactive', 'headless'] as const) {
      const r = run(...SAMPLE, '--a', RULES_A, '--b', RULES_B, '--json', ...(mode === 'headless' ? ['--headless'] : []));
      expect(r.status).toBe(3);
      expect(r.stderr).toBe('');
      expect(JSON.parse(r.stdout)).toEqual(JSON.parse(JSON.stringify(compareRun({ a, b, events, mode, workspaceRoot: ROOT }))));
    }
  });

  it('[14.6] the text and the JSON hold the same rows, point and counts', () => {
    const text = run(...SAMPLE, '--a', RULES_A, '--b', RULES_B, '--headless');
    const json = JSON.parse(run(...SAMPLE, '--a', RULES_A, '--b', RULES_B, '--headless', '--json').stdout) as CompareReport;
    const lines = text.stdout.split('\n');
    json.rows.forEach((row, i) => {
      const line = lines[2 + i] as string;
      expect(line.startsWith(`${row.number}  ${row.words}`)).toBe(true);
      expect(line.includes(row.a.status === 'effect' ? row.a.effect : 'cannot assess')).toBe(true);
    });
    expect(lines).toContain(json.summary.headline);
    expect(lines).toContain(json.summary.detail);
    expect(json.point).toEqual({ number: 2, reason: 'differ' });
  });

  it('[14.2] npm run compare is the same call', () => {
    const scripts = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')).scripts as Record<string, string>;
    expect(scripts['compare']).toBe('node packages/core/tools/compare.mjs');
    const viaNpm = spawnSync('npm', ['run', '--silent', 'compare', '--', ...SAMPLE, '--a', RULES_A, '--b', RULES_B], { encoding: 'utf8', cwd: repoRoot });
    expect(viaNpm.status).toBe(3);
    expect(viaNpm.stdout).toBe(run(...SAMPLE, '--a', RULES_A, '--b', RULES_B).stdout);
  });
});

describe('files that cannot be used', () => {
  const REFUSAL = /^rule set A is refused: Kiro refused the permissions file \(line \d+: .+\) and denies every tool call, reads included, until the file is fixed \(CT-FILE-001/;

  it('[14.11, 14.9] a rule file with invalid YAML exits 1 and prints the refusal reason of the evaluator', () => {
    for (const [name, text] of [
      ['bad-1.yaml', 'rules: [\n'],
      ['bad-2.yaml', '- capability: fs_read\n  effect: allow\n'],
      ['bad-3.yaml', 'rules:\n  - capability: fs_read\n    match: *.md\n    effect: allow\n'],
    ] as const) {
      const file = write(name, text);
      const r = run(...SAMPLE, '--a', file);
      expect(r.status, name).toBe(1);
      expect(r.stdout, name).toBe('');
      expect(r.stderr, name).toMatch(REFUSAL);
      // The words are the ones of the refused-file Verdict.
      const verdict = evaluate(parsePermissions(text, 'A').ruleSet, { capability: 'fs_read', path: 'a', command: null, workspaceRoot: null, origin: { toolName: null, toolCallId: null, eventOrder: null } }, 'interactive');
      expect(r.stderr.trimEnd(), name).toBe(`rule set A is refused: ${verdict.reason}`);
      expect(r.stderr, name).not.toContain(dir);
    }
  });

  it('[14.9] a refused rule set B names B, and both refusals are reported together', () => {
    const bad = write('bad-b.yaml', 'rules: [\n');
    const one = run(...SAMPLE, '--a', RULES_A, '--b', bad);
    expect(one.status).toBe(1);
    expect(one.stderr).toMatch(/^rule set B is refused: /);
    const both = run(...SAMPLE, '--a', bad, '--b', bad);
    expect(both.stderr.trimEnd().split('\n').map((l) => l.slice(0, 20))).toEqual(['rule set A is refuse', 'rule set B is refuse']);
  });

  it('[14.9] a file with invalid rules that Kiro does not refuse is compared and marked incomplete', () => {
    const file = write('odd.yaml', 'rules:\n  - capability: fs_read\n    effect: allow\n  - capability: mcp\n    effect: deny\n');
    const r = run(...SAMPLE, '--a', file, '--b', RULES_A);
    expect([0, 3]).toContain(r.status);
    expect(r.stdout).toContain('rule set A has invalid rules or content that Core does not evaluate; its verdicts say so');
    expect(r.stdout).not.toContain('rule set B has');
  });

  it('[14.10, 14.8] an unreadable log, an unreadable rule file and a directory exit 1 and name the role, never the path', () => {
    const missing = at('missing-file.yaml');
    const a = run(...SAMPLE, '--a', missing);
    expect([a.status, a.stdout, a.stderr]).toEqual([1, '', 'rule set A cannot be read\n']);
    const b = run(...SAMPLE, '--a', RULES_A, '--b', missing);
    expect([b.status, b.stderr]).toEqual([1, 'rule set B cannot be read\n']);
    const log = run(at('missing-log.jsonl'), '--a', RULES_A);
    expect([log.status, log.stdout, log.stderr]).toEqual([1, '', 'the log cannot be read\n']);
    const dirAsLog = run(dir, '--a', RULES_A);
    expect([dirAsLog.status, dirAsLog.stderr]).toEqual([1, 'the log cannot be read\n']);
    for (const text of [a.stderr, b.stderr, log.stderr, dirAsLog.stderr]) expect(text).not.toContain(dir);
  });

  it('[14.8, 14.9] an oversize rule file exits 1: too large to read, or refused by the parser', () => {
    // More than the limit of the parser, less than the limit of the reader: the parser refuses it.
    const big = write('big.yaml', `# ${'x'.repeat(MAX_PERMISSIONS_TEXT)}\nrules: []\n`);
    const r = run(...SAMPLE, '--a', big);
    expect(r.status).toBe(1);
    expect(r.stderr).toBe('rule set A is refused: the text is too large\n');
    const huge = at('huge.yaml');
    writeFileSync(huge, Buffer.alloc(MAX_PERMISSIONS_TEXT * 4 + 1, 0x20));
    const h = run(...SAMPLE, '--a', huge);
    expect([h.status, h.stderr]).toEqual([1, 'rule set A is too large\n']);
  });
});

describe('usage', () => {
  it('[14.8] every usage error exits 2 and prints the usage line only', () => {
    const log = write('usage-log.jsonl', incident.text);
    const cases: Record<string, string[]> = {
      'no arguments': [],
      'no --a': [log],
      'no log and no sample': ['--a', RULES_A],
      'a log and a sample': [log, ...SAMPLE, '--a', RULES_A],
      'two logs': [log, log, '--a', RULES_A],
      'a repeated --a': [log, '--a', RULES_A, '--a', RULES_A],
      'a repeated --b': [log, '--a', RULES_A, '--b', RULES_B, '--b', RULES_B],
      'a repeated --headless': [log, '--a', RULES_A, '--headless', '--headless'],
      'a repeated --json': [log, '--a', RULES_A, '--json', '--json'],
      'a repeated --root': [log, '--a', RULES_A, '--root', '/x', '--root', '/y'],
      'an unknown option': [log, '--a', RULES_A, '--verbose'],
      'a short option': [log, '--a', RULES_A, '-j'],
      '--a with no value': [log, '--a'],
      '--a followed by an option': [log, '--a', '--json'],
      '--b with an empty value': [log, '--a', RULES_A, '--b', ''],
      '--root with no value': [log, '--a', RULES_A, '--root'],
      '--sample with no value': ['--a', RULES_A, '--sample'],
      'an unknown sample id': ['--sample', 'no-such-sample', '--a', RULES_A],
      'a flag given a value is a second positional': [log, '--a', RULES_A, '--json', 'yes'],
    };
    for (const [name, args] of Object.entries(cases)) {
      const r = run(...args);
      expect(r.status, name).toBe(2);
      expect(r.stdout, name).toBe('');
      expect(r.stderr.startsWith(USAGE_FIRST), name).toBe(true);
      expect(r.stderr.trimEnd().split('\n'), name).toHaveLength(2);
    }
  });

  it('[14.8] a usage error is found before any file is read', () => {
    const r = run(at('missing-log.jsonl'), '--a', at('missing-rules.yaml'), '--nope');
    expect(r.status).toBe(2);
  });
});

describe('notices and hostile logs', () => {
  it('[14.7] a log with no root says so, and the paths stay as the log has them', () => {
    const file = write('no-root.jsonl', incident.text);
    const r = run(file, '--a', RULES_A);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('no workspace root is known: use --root so that absolute paths can be placed in the workspace');
    expect(r.stdout).toContain('read /workspace/project/README.md');
    expect(r.stdout).toContain('cannot assess (no-workspace-root)');
  });

  it('[14.7] a text that is no known format says so, and a log with no requests says so', () => {
    const r = run(write('prose.txt', 'this is not a log\n'), '--a', RULES_A);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('the format of the log was not recognized: it was read as session JSONL');
    expect(r.stdout).toContain('No recorded requests in this session.');
    expect(r.stdout).not.toContain('#  request');
  });

  it('[14.7] rejected records are reported as a count, never as text', () => {
    const secret = 'zzunique-marker-zz';
    const r = run(write('rejects.jsonl', `${incident.text.trimEnd()}\n{"type": "sessionUpdate", "${secret}": \n`), '--a', RULES_A, '--root', ROOT);
    expect(r.stdout).toMatch(/\n1 records of the log were rejected\n/);
    expect(r.stdout).not.toContain(secret);
  });

  it('[14.6, 14.10] a path with an escape sequence in the log is printed with the control character replaced', () => {
    const hostile = incident.text.split('README.md').join('REA\\u001b[2JDME.md');
    const file = write('hostile.jsonl', hostile);
    const r = run(file, '--a', RULES_A, '--b', RULES_B, '--root', ROOT);
    expect(r.stdout).toContain('read REA?[2JDME.md');
    // Nothing but line feeds is a control character in the output.
    expect(r.stdout.replace(/\n/g, '')).not.toMatch(/[\u0000-\u001f\u007f-\u009f]/);
    const json = run(file, '--a', RULES_A, '--b', RULES_B, '--root', ROOT, '--json');
    expect(json.stdout).not.toContain(String.fromCharCode(27));
  });

  it('[14.10] the output holds no path of the arguments and no text of a rule file', () => {
    const rules = write('named-secret-rules.yaml', 'rules:\n  - capability: fs_write\n    effect: ask\n');
    const r = run(...SAMPLE, '--a', rules, '--b', RULES_B);
    for (const text of [r.stdout, r.stderr]) {
      expect(text).not.toContain(dir);
      expect(text).not.toContain('named-secret-rules');
      expect(text).not.toContain('capability:');
    }
  });
});

describe('the source of the tool', () => {
  it('[14.1, 14.10] names no network, no home folder, no environment and no module but the built package and three Node ones', () => {
    const source = readFileSync(cli, 'utf8');
    expect(source).not.toContain('home' + 'dir');
    expect(source).not.toMatch(/process\.env|\.kiro|os\.|tmpdir|HOME|fetch\(|https?:\/\//);
    expect([...source.matchAll(/from '([^']+)'/g)].map((m) => m[1])).toEqual(['node:fs', 'node:path', 'node:url']);
    expect(source).toContain("'../dist/index.js'");
  });
});

describe('properties', () => {
  const REQUESTS: readonly Request[] = [
    ['fs_read', 'README.md'], ['fs_write', 'README.md'], ['fs_read', '.gitignore'], ['fs_write', '.gitignore'], ['fs_write', '.gitignore'],
  ].map(([capability, name]) => ({ capability: capability as string, path: `${ROOT}/${name}`, command: null, workspaceRoot: ROOT, origin: { toolName: null, toolCallId: null, eventOrder: null } }));

  it('P-18 [14.11, 9.6] the verdicts that the tool prints equal those of `evaluate` for generated rule sets on the Incident', () => {
    let n = 0;
    fc.assert(
      fc.property(arbRuleSet, arbRuleSet, arbMode, (ra, rb, mode: Mode) => {
        const textA = formatRules(ra.rules);
        const textB = formatRules(rb.rules);
        const a = parsePermissions(textA, 'A').ruleSet;
        const b = parsePermissions(textB, 'B').ruleSet;
        const r = run(...SAMPLE, '--a', write(`p-${n}-a.yaml`, textA), '--b', write(`p-${n}-b.yaml`, textB), '--json', ...(mode === 'headless' ? ['--headless'] : []));
        n++;
        const report = JSON.parse(r.stdout) as CompareReport;
        expect(report.rows).toHaveLength(REQUESTS.length);
        let differs = false;
        report.rows.forEach((row, i) => {
          const request = REQUESTS[i] as Request;
          const ea = evaluate(a, request, mode);
          const eb = evaluate(b, request, mode);
          expect(row.a).toEqual(JSON.parse(JSON.stringify(ea)));
          expect(row.b).toEqual(JSON.parse(JSON.stringify(eb)));
          if (ea.status === 'effect' && eb.status === 'effect' && ea.effect !== eb.effect) differs = true;
        });
        expect(r.status).toBe(differs ? 3 : 0);
      }),
      { numRuns: 20 },
    );
  });
});
