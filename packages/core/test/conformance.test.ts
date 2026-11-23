import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONFORMANCE_DIR, cite, loadTable, validateTable } from './support/conformance.js';
import type { CapMapRow, ConformanceRow, ConformanceTable, EffectRow, PathRow } from './support/conformance.js';

const table = loadTable();
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const row = (id: string): ConformanceRow => {
  const r = table.rows.find((x) => x.id === id);
  if (r === undefined) throw new Error(`no row ${id}`);
  return r;
};
const effectRows = (): EffectRow[] => table.rows.filter((r): r is EffectRow => 'observed' in r);
const capRows = (): CapMapRow[] => table.rows.filter((r): r is CapMapRow => r.area === 'CAPMAP');

describe('the committed Conformance table', () => {
  it('[5.15] has no structural problem', () => {
    expect(validateTable(table)).toEqual([]);
  });

  it('[5.15] holds the rows of the two recordings of 2026-11-23, numbered without gaps within each area', () => {
    const byArea = new Map<string, number[]>();
    for (const r of table.rows) byArea.set(r.area, [...(byArea.get(r.area) ?? []), Number(r.id.slice(-3))]);
    for (const [area, numbers] of byArea) expect(numbers, area).toEqual(numbers.map((_, i) => i + 1));
    expect(Object.fromEntries([...byArea].map(([a, n]) => [a, n.length]))).toEqual({
      CAPMAP: 18, EFFECT: 11, FILE: 15, GLOB: 26, HEADLESS: 8, NOMATCH: 6, PATH: 10, PRECEDENCE: 3, SCOPE: 2, SHELL: 5,
    });
    expect(table.rows).toHaveLength(104);
    expect(table.rows.map((r) => r.id)).toEqual([...table.rows.map((r) => r.id)].sort());
  });

  it('[5.15] names the versions it was recorded on, and all rows were recorded on the same day', () => {
    expect(new Set(table.rows.map((r) => r.recordedOn))).toEqual(new Set(['2026-11-23']));
    expect(new Set(table.rows.map((r) => r.kiroVersion))).toEqual(new Set(['kiro-cli 3.5.0', 'Kiro IDE 1.5.11']));
    expect(table.rows.filter((r) => r.surface === 'ide').every((r) => r.kiroVersion === 'Kiro IDE 1.5.11')).toBe(true);
    expect(table.rows.filter((r) => r.surface === 'cli').every((r) => r.kiroVersion === 'kiro-cli 3.5.0')).toBe(true);
  });

  it('[5.15] evidence is named but not stored here yet: every row says so, and no evidence file is claimed to be in the evidence folder', () => {
    expect(new Set(table.rows.map((r) => r.evidence.location))).toEqual(new Set(['gate-samples', 'gate-probes']));
    expect(table.rows.filter((r) => r.evidence.location === 'gate-probes').every((r) => /^PR-\d\d[ab]?\.jsonl$/.test(r.evidence.file))).toBe(true);
    expect(table.rows.filter((r) => r.evidence.file.startsWith('PR-')).every((r) => r.evidence.location === 'gate-probes')).toBe(true);
    expect(table.recording.evidenceNote).toMatch(/not in this repository yet/);
  });

  it(`${cite('CT-HEADLESS-001')} a headless ask is cancelled and the call does not run because nobody answered; it is not a deny and not a rejection`, () => {
    const asks = effectRows().filter((r) => r.mode === 'headless' && r.observed.effect === 'ask');
    expect(asks.length).toBe(27);
    for (const id of ['CT-HEADLESS-001', 'CT-HEADLESS-007', 'CT-NOMATCH-002', 'CT-SHELL-002', 'CT-SHELL-004', 'CT-NOMATCH-003', 'CT-PRECEDENCE-001', 'CT-HEADLESS-008', 'CT-FILE-002']) {
      expect(asks.map((r) => r.id), id).toContain(id);
    }
    for (const r of asks) {
      expect(r.observed.resolution, r.id).toBe('cancelled');
      expect(r.observed.callOutcome, r.id).toBe('did-not-run-unanswered');
      expect(r.observed.permissionRequest, r.id).not.toBeNull();
      expect(r.observed.message, r.id).toContain('The permission request failed before it was answered, so this call did not run; the user did not reject it.');
    }
    expect(effectRows().some((r) => r.observed.callOutcome === 'did-not-run-denied' && r.observed.permissionRequest !== null)).toBe(false);
  });

  it(`${cite('CT-HEADLESS-001', 'CT-HEADLESS-002')} a rule with no match field applied to every path tried, and Kiro echoes it without a match key`, () => {
    for (const id of ['CT-HEADLESS-001', 'CT-HEADLESS-002', 'CT-HEADLESS-003', 'CT-HEADLESS-004']) {
      const r = row(id) as EffectRow;
      expect(r.rules).toEqual([{ scope: 'workspace', capability: 'fs_write', match: null, exclude: [], effect: 'ask' }]);
      expect(r.observed.permissionRequest?.matchedRule, id).toEqual({ capability: 'fs_write', effect: 'ask' });
    }
    expect(effectRows().filter((r) => r.rules.length === 1 && r.rules[0]?.match === null && r.rules[0].capability === 'fs_write').map((r) => r.request.path)).toEqual([
      '<WORKSPACE>/README.md', '<WORKSPACE>/.gitignore', '<WORKSPACE>/.gitignore', '<WORKSPACE>/.gitignore',
    ]);
  });

  it(`${cite('CT-EFFECT-001', 'CT-HEADLESS-005')} Rule B: README.md was allowed, and .gitignore asked with the ask rule named`, () => {
    const paths: Record<string, string> = { 'CT-EFFECT-001': 'README.md', 'CT-EFFECT-002': '<WORKSPACE>/README.md', 'CT-EFFECT-003': 'README.md' };
    for (const id of Object.keys(paths)) {
      const r = row(id) as EffectRow;
      expect(r.request.path, id).toBe(paths[id]); // the model gave a relative path in two runs and an absolute one in the third; all were allowed
      expect(r.observed).toMatchObject({ effect: 'allow', permissionRequest: null, callOutcome: 'ran' });
    }
    for (const id of ['CT-HEADLESS-005', 'CT-HEADLESS-006', 'CT-HEADLESS-007']) {
      const r = row(id) as EffectRow;
      expect(r.observed.permissionRequest).toMatchObject({ resource: '.gitignore', scope: 'workspace', matchedRule: { capability: 'fs_write', effect: 'ask', match: ['.gitignore'] } });
    }
  });

  it(`${cite('CT-HEADLESS-005')} the Rule B rows are labelled as not showing precedence by themselves; the precedence rows of the probes show it with a file that is not a dotfile`, () => {
    expect((row('CT-HEADLESS-005') as EffectRow).notes).toMatch(/does not by itself show that ask wins over allow/);
    expect(table.rows.filter((r) => r.area === 'PRECEDENCE').map((r) => r.id)).toEqual(['CT-PRECEDENCE-001', 'CT-PRECEDENCE-002', 'CT-PRECEDENCE-003']);
  });

  it(`${cite('CT-EFFECT-004', 'CT-EFFECT-005')} in the IDE a rejection is outcome selected with the option reject, and an allow is selected accept`, () => {
    expect(row('CT-EFFECT-004')).toMatchObject({ surface: 'ide', mode: 'interactive', observed: { resolution: 'selected-reject', callOutcome: 'did-not-run-rejected' } });
    expect(row('CT-EFFECT-005')).toMatchObject({ surface: 'ide', mode: 'interactive', observed: { resolution: 'selected-accept', callOutcome: 'ran' } });
  });

  it(`${cite('CT-NOMATCH-001', 'CT-NOMATCH-002')} with no matching fs_read rule, a read inside the workspace is allowed and a read outside it asks`, () => {
    expect(row('CT-NOMATCH-001')).toMatchObject({ request: { capability: 'fs_read', path: 'README.md' }, observed: { effect: 'allow', permissionRequest: null } });
    expect(row('CT-NOMATCH-002')).toMatchObject({
      request: { capability: 'fs_read', path: '<GATE>/outside.txt' },
      observed: { effect: 'ask', permissionRequest: { capability: 'fs_read', askType: 'implicit', matchedRule: null, scope: null } },
    });
    // Every CLI fs_write request that no rule matched is an implicit ask (the probes of the second recording).
    // The two IDE rows have a null matched rule because the sanitized IDE sample has no consent block.
    const unmatched = effectRows().filter((r) => r.surface === 'cli' && r.request.capability === 'fs_write' && r.observed.permissionRequest?.matchedRule === null);
    expect(unmatched.map((r) => r.id)).toEqual(['CT-EFFECT-007', 'CT-FILE-012', 'CT-HEADLESS-008', 'CT-NOMATCH-003', 'CT-NOMATCH-004', 'CT-NOMATCH-006']);
    for (const r of unmatched) expect(r.observed.permissionRequest, r.id).toMatchObject({ askType: 'implicit', scope: null });
  });

  it(`${cite('CT-PATH-001', 'CT-PATH-003')} an absolute path inside the workspace is named relative to it, and one outside is named as given`, () => {
    const p1 = row('CT-PATH-001') as PathRow;
    expect(p1).toMatchObject({ input: '<WORKSPACE>/.gitignore', observedNormalized: '.gitignore', matchesPatterns: [{ pattern: '.gitignore', matched: true }] });
    expect(row('CT-PATH-003')).toMatchObject({ input: '<GATE>/outside.txt', observedNormalized: '<GATE>/outside.txt' });
  });

  it(`${cite('CT-SHELL-005')} an unparseable shell command is denied by Kiro with no permission request, unlike an unanswered one`, () => {
    const s = row('CT-SHELL-005') as EffectRow;
    expect(s.observed).toMatchObject({ effect: 'refused-to-parse', permissionRequest: null, callOutcome: 'did-not-run-denied' });
    expect(s.observed.message).toContain('Tool call denied: Kiro could not parse this shell command');
    expect(row('CT-SHELL-001')).toMatchObject({ observed: { effect: 'allow', callOutcome: 'ran-and-failed' } });
  });

  it(`${cite('CT-CAPMAP-001', 'CT-CAPMAP-007')} the capability map: observed pairs agree with each other, and every title row has its toolId row from the same call`, () => {
    const pairs = Object.fromEntries(capRows().filter((r) => r.nameSource === 'ide-tool-id').map((r) => [r.toolName, r.capability]));
    expect(pairs).toEqual({ read_file: 'fs_read', str_replace: 'fs_write', fs_write: 'fs_write', run_command: 'shell', code: 'fs_read' });
    for (const t of capRows().filter((r) => r.nameSource === 'acp-title' && r.toolName !== 'Code Intelligence')) {
      expect(t.argumentKey, t.id).toBe('path');
      expect(t.method).toBe('session-consent');
      const sameCall = capRows().filter((r) => r.nameSource === 'ide-tool-id' && r.evidence.file === t.evidence.file && JSON.stringify(r.evidence.positions) === JSON.stringify(t.evidence.positions));
      expect(sameCall.map((r) => r.capability), t.id).toEqual([t.capability]);
    }
    expect(capRows().filter((r) => r.nameSource === 'acp-title').map((r) => [r.toolName, r.capability])).toEqual([
      ['Read File', 'fs_read'], ['Replace in File', 'fs_write'], ['Write File', 'fs_write'], ['Code Intelligence', 'fs_read'],
    ]);
  });

  it(`${cite('CT-CAPMAP-008')} names that rest on the vendor document only are marked as such, and the unverified tools have no row`, () => {
    const doc = capRows().filter((r) => r.method === 'vendor-doc');
    expect(doc.map((r) => [r.toolName, r.capability])).toEqual([
      ['read_file', 'fs_read'], ['grep_search', 'fs_read'], ['fs_write', 'fs_write'], ['str_replace', 'fs_write'], ['execute_bash', 'shell'], ['remote_web_search', 'web_search'], ['web_fetch', 'web_fetch'],
    ]);
    expect(doc.every((r) => r.nameSource === 'ide-tool-name' && r.argumentKey === null && r.evidence.positions.length === 0)).toBe(true);
    expect(table.unverified.map((u) => u.toolName)).toEqual(['task_get', 'task_status', 'task_update', 'validate_spec_format', 'Fetch URL', 'web_search']);
    for (const u of table.unverified) expect(capRows().some((r) => r.toolName === u.toolName)).toBe(false);
  });

  it(`${cite('CT-CAPMAP-007')} a shell call cannot be named by its ACP title, which is the description the model wrote`, () => {
    expect(capRows().some((r) => r.nameSource === 'acp-title' && r.capability === 'shell')).toBe(false);
    expect(row('CT-CAPMAP-007').notes).toMatch(/description the model wrote/);
  });

  it(`${cite('CT-PRECEDENCE-001', 'CT-PRECEDENCE-002', 'CT-PRECEDENCE-003')} ask wins over allow whatever the order of the file, and deny wins over both with no permission request`, () => {
    for (const id of ['CT-PRECEDENCE-001', 'CT-PRECEDENCE-002']) {
      const r = row(id) as EffectRow;
      expect(r.observed.effect, id).toBe('ask');
      expect(r.observed.permissionRequest?.matchedRule, id).toEqual({ capability: 'fs_write', effect: 'ask', match: ['README.md'] });
      expect(r.rules.map((x) => x.effect).sort(), id).toEqual(['allow', 'ask']);
    }
    expect((row('CT-PRECEDENCE-001') as EffectRow).rules.map((x) => x.effect)).toEqual(['allow', 'ask']);
    expect((row('CT-PRECEDENCE-002') as EffectRow).rules.map((x) => x.effect)).toEqual(['ask', 'allow']);
    const deny = row('CT-PRECEDENCE-003') as EffectRow;
    expect(deny.rules.map((x) => x.effect)).toEqual(['allow', 'ask', 'deny']);
    expect(deny.observed).toMatchObject({ effect: 'deny', permissionRequest: null, resolution: 'none', callOutcome: 'did-not-run-denied' });
    expect(deny.observed.message).toMatch(/^The user chose to always deny this \(rule: deny fs_write matching "README\.md"\)\. Source: /);
  });

  it(`${cite('CT-SCOPE-001', 'CT-SCOPE-002')} neither the user scope nor the workspace scope overrides the other: the more restrictive effect won each way`, () => {
    const a = row('CT-SCOPE-001') as EffectRow;
    const b = row('CT-SCOPE-002') as EffectRow;
    expect(a.rules.map((x) => [x.scope, x.effect])).toEqual([['user', 'allow'], ['workspace', 'ask']]);
    expect(a.observed.effect).toBe('ask');
    expect(a.observed.permissionRequest?.scope).toBe('workspace');
    expect(b.rules.map((x) => [x.scope, x.effect])).toEqual([['user', 'deny'], ['workspace', 'allow']]);
    expect(b.observed.effect).toBe('deny');
    expect(b.observed.message).toMatch(/permissions\.yaml\.$/);
  });

  it(`${cite('CT-NOMATCH-003', 'CT-NOMATCH-004', 'CT-NOMATCH-005', 'CT-NOMATCH-006')} the built-in defaults: fs_write asks inside and outside the workspace, with a file that has other rules and with no file; fs_read inside still allows when an fs_read rule exists`, () => {
    for (const id of ['CT-NOMATCH-003', 'CT-NOMATCH-004', 'CT-NOMATCH-006']) {
      const r = row(id) as EffectRow;
      expect(r.observed.effect, id).toBe('ask');
      expect(r.observed.permissionRequest, id).toMatchObject({ capability: 'fs_write', askType: 'implicit', matchedRule: null, scope: null });
    }
    expect((row('CT-NOMATCH-004') as EffectRow).file).toBeNull();
    expect((row('CT-NOMATCH-005') as EffectRow).observed).toMatchObject({ effect: 'allow', permissionRequest: null });
  });

  it(`${cite('CT-HEADLESS-008')} an evaluate rule left no trace in a headless run: the record is that of no rule`, () => {
    const r = row('CT-HEADLESS-008') as EffectRow;
    expect(r.rules.map((x) => x.effect)).toEqual(['evaluate']);
    expect(r.observed.permissionRequest).toMatchObject({ askType: 'implicit', matchedRule: null, scope: null });
    expect(r.observed.permissionRequest).toEqual((row('CT-NOMATCH-004') as EffectRow).observed.permissionRequest);
  });

  it(`${cite('CT-FILE-001', 'CT-FILE-013')} Kiro refuses the whole file for a scalar match, an unknown effect, a missing capability, an unknown key in a rule, a syntax error, a bare list and an unquoted star pattern`, () => {
    const refused = effectRows().filter((r) => r.observed.effect === 'file-refused');
    expect(refused.map((r) => r.id)).toEqual(['CT-FILE-001', 'CT-FILE-003', 'CT-FILE-005', 'CT-FILE-007', 'CT-FILE-008', 'CT-FILE-009', 'CT-FILE-013']);
    for (const r of refused) {
      expect(r.request.capability, r.id).toBe('fs_read');
      expect(r.observed.message, r.id).toMatch(/^Parse error: /);
      expect(r.rules, r.id).toEqual([]);
      expect(typeof r.file, r.id).toBe('string');
    }
  });

  it(`${cite('CT-FILE-002', 'CT-FILE-004', 'CT-FILE-006', 'CT-FILE-010', 'CT-FILE-011', 'CT-FILE-014')} Kiro accepts an empty match list, an unknown capability, an unclosed class, an unknown top-level key, anchors and aliases, and policies`, () => {
    for (const id of ['CT-FILE-002', 'CT-FILE-004', 'CT-FILE-006', 'CT-FILE-010', 'CT-FILE-011', 'CT-FILE-012', 'CT-FILE-014', 'CT-FILE-015']) {
      expect((row(id) as EffectRow).observed.effect, id).not.toBe('file-refused');
    }
    expect((row('CT-FILE-002') as EffectRow).observed.permissionRequest?.matchedRule).toEqual({ capability: 'fs_write', effect: 'ask', match: [] });
    expect((row('CT-FILE-004') as EffectRow).observed.effect).toBe('allow');
    expect((row('CT-FILE-014') as EffectRow).observed.effect).toBe('allow');
  });

  it(`${cite('CT-GLOB-006', 'CT-GLOB-008')} a pattern with no slash matched a file in a subfolder, and one with a slash did not match one folder deeper`, () => {
    const g = (id: string) => row(id) as PathRow;
    expect(g('CT-GLOB-008')).toMatchObject({ input: '<WORKSPACE>/sub/h.json', matchesPatterns: [{ pattern: '*.json', matched: true }] });
    expect(g('CT-GLOB-007').matchesPatterns.every((m) => !m.matched)).toBe(true);
    expect(g('CT-GLOB-007').matchesPatterns.map((m) => m.pattern)).toContain('src/*.ts');
    expect(g('CT-GLOB-006').matchesPatterns).toEqual([{ pattern: 'src/*.ts', matched: true }]);
  });

  it(`${cite('CT-PATH-004', 'CT-PATH-009')} paths: ./ removed, .. resolved inside, // collapsed, a path above the workspace named absolute, ~ kept as given and outside`, () => {
    const p = (id: string) => row(id) as PathRow;
    expect([p('CT-PATH-004'), p('CT-PATH-005'), p('CT-PATH-006'), p('CT-PATH-007')].map((r) => [r.input, r.observedNormalized, r.observedInside])).toEqual([
      ['./docs/a.txt', 'docs/a.txt', true],
      ['docs/../docs/b.txt', 'docs/b.txt', true],
      ['<WORKSPACE>/docs/c.txt', 'docs/c.txt', true],
      ['docs//d.txt', 'docs/d.txt', true],
    ]);
    expect([p('CT-PATH-008'), p('CT-PATH-009'), p('CT-PATH-010')].map((r) => [r.input, r.observedNormalized, r.observedInside])).toEqual([
      ['../probe-outside.txt', '<GATE>/probe-outside.txt', false],
      ['~/kiro-probe-home.txt', '~/kiro-probe-home.txt', false],
      ['~/kiro-probe/a.txt', '~/kiro-probe/a.txt', false],
    ]);
  });

  it(`${cite('CT-CAPMAP-015', 'CT-CAPMAP-018')} the argument keys of the two IDE write tools, and the code intelligence tool`, () => {
    const c = (id: string) => row(id) as CapMapRow;
    expect([c('CT-CAPMAP-015'), c('CT-CAPMAP-016')].map((r) => [r.nameSource, r.toolName, r.capability, r.argumentKey])).toEqual([
      ['ide-tool-name', 'fs_write', 'fs_write', 'path'],
      ['ide-tool-name', 'str_replace', 'fs_write', 'path'],
    ]);
    expect([c('CT-CAPMAP-017'), c('CT-CAPMAP-018')].map((r) => [r.nameSource, r.toolName, r.capability, r.argumentKey])).toEqual([
      ['ide-tool-id', 'code', 'fs_read', null],
      ['acp-title', 'Code Intelligence', 'fs_read', null],
    ]);
  });

  it(`${cite('CT-EFFECT-008', 'CT-EFFECT-011')} under a rule for all, the consent block of shell and web calls names the capability all, so no capability is learned for them`, () => {
    for (const id of ['CT-EFFECT-008', 'CT-EFFECT-009', 'CT-EFFECT-010']) expect((row(id) as EffectRow).observed.permissionRequest?.capability, id).toBe('all');
    expect((row('CT-EFFECT-011') as EffectRow).observed.permissionRequest?.capability).toBe('fs_read');
    expect(table.unverified.map((u) => u.toolName)).toEqual(expect.arrayContaining(['Fetch URL', 'web_search']));
  });

  it('[5.15] passes the repository scan', () => {
    const scan = join(CONFORMANCE_DIR, '..', '..', '..', 'scripts', 'scan.mjs');
    const r = spawnSync(process.execPath, [scan, join(CONFORMANCE_DIR, 'table.json')], { encoding: 'utf8' });
    expect(r.status, r.stdout + r.stderr).toBe(0);
  });

  it('[5.15] cite names a row in a test title', () => {
    expect(cite('CT-GLOB-004')).toBe('[CT-GLOB-004]');
    expect(cite('CT-A-001', 'CT-B-002')).toBe('[CT-A-001] [CT-B-002]');
  });
});

// --- the validator rejects what it should ---

type Mutate = (t: ConformanceTable) => void;
const effect = (t: ConformanceTable, id = 'CT-HEADLESS-005'): EffectRow => t.rows.find((r) => r.id === id) as EffectRow;
// Forbidden shapes are built from fragments, so this file holds no literal that the scan flags.
const linuxHome = ['/ho', 'me/someone/project'].join('');
const macHome = ['/Us', 'ers/x/y'].join('');
const cases: [string, Mutate, string, string][] = [
  ['an id that does not look like one', (t) => void (effect(t).id = 'ct-1'), 'ct-1', 'id'],
  ['an area that disagrees with the id', (t) => void ((effect(t) as { area: string }).area = 'EFFECT'), 'CT-HEADLESS-005', 'id'],
  ['an unknown area', (t) => void ((effect(t) as { area: string }).area = 'WHATEVER'), 'CT-HEADLESS-005', 'area'],
  ['a duplicate id', (t) => void (effect(t, 'CT-HEADLESS-006').id = 'CT-HEADLESS-005'), 'CT-HEADLESS-005', 'id'],
  ['a missing version', (t) => void (effect(t).kiroVersion = ''), 'CT-HEADLESS-005', 'kiroVersion'],
  ['a date that is not ISO', (t) => void (effect(t).recordedOn = '23/11/2026'), 'CT-HEADLESS-005', 'recordedOn'],
  ['an unknown method', (t) => void ((effect(t) as { method: string }).method = 'guess'), 'CT-HEADLESS-005', 'method'],
  ['a vendor document as the source of observed behaviour', (t) => void ((effect(t) as { method: string }).method = 'vendor-doc'), 'CT-HEADLESS-005', 'method'],
  ['missing evidence', (t) => void ((effect(t) as { evidence: unknown }).evidence = null), 'CT-HEADLESS-005', 'evidence'],
  ['an evidence path with a folder', (t) => void (effect(t).evidence.file = '../gate/b-ignore.jsonl'), 'CT-HEADLESS-005', 'evidence.file'],
  ['an absolute evidence path', (t) => void (effect(t).evidence.file = '/tmp/b-ignore.jsonl'), 'CT-HEADLESS-005', 'evidence.file'],
  ['positions that are not ascending', (t) => void (effect(t).evidence.positions = [18, 16]), 'CT-HEADLESS-005', 'evidence.positions'],
  ['a negative position', (t) => void (effect(t).evidence.positions = [-1]), 'CT-HEADLESS-005', 'evidence.positions'],
  ['an observation with no positions', (t) => void (effect(t).evidence.positions = []), 'CT-HEADLESS-005', 'evidence.positions'],
  ['evidence said to be in the evidence folder that is not there', (t) => void (effect(t).evidence.location = 'evidence-folder'), 'CT-HEADLESS-005', 'evidence.file'],
  ['an unknown mode', (t) => void ((effect(t) as { mode: string }).mode = 'batch'), 'CT-HEADLESS-005', 'mode'],
  ['no rules', (t) => void (effect(t).rules = []), 'CT-HEADLESS-005', 'rules'],
  ['a rule with an unknown effect', (t) => void ((effect(t).rules[0] as { effect: string }).effect = 'block'), 'CT-HEADLESS-005', 'rules[0]'],
  ['a rule whose match is a single string', (t) => void ((effect(t).rules[0] as { match: unknown }).match = 'README.md'), 'CT-HEADLESS-005', 'rules[0]'],
  ['a rule with no exclude list', (t) => void delete (effect(t).rules[0] as Partial<{ exclude: string[] }>).exclude, 'CT-HEADLESS-005', 'rules[0]'],
  ['a filesystem request with no path', (t) => void (effect(t).request.path = null), 'CT-HEADLESS-005', 'request.path'],
  ['a shell request with no command', (t) => void ((effect(t, 'CT-SHELL-002').request.command = null)), 'CT-SHELL-002', 'request.command'],
  ['a real absolute path in a request', (t) => void (effect(t).request.path = linuxHome + '/.gitignore'), 'CT-HEADLESS-005', 'request.path'],
  ['a drive path in a request', (t) => void (effect(t).request.path = 'C:\\project\\.gitignore'), 'CT-HEADLESS-005', 'request.path'],
  ['a workspace root that is not a placeholder', (t) => void (effect(t).request.workspaceRoot = '/work/project'), 'CT-HEADLESS-005', 'request.workspaceRoot'],
  ['a tool with an unknown name source', (t) => void ((effect(t).request.tool as { nameSource: string }).nameSource = 'guess'), 'CT-HEADLESS-005', 'request.tool'],
  ['an unknown observed effect', (t) => void ((effect(t).observed as { effect: string }).effect = 'block'), 'CT-HEADLESS-005', 'observed.effect'],
  ['an allow with a permission request', (t) => void ((effect(t, 'CT-EFFECT-001').observed.permissionRequest = { capability: 'fs_write', resource: 'x', askType: null, matchedRule: null, scope: null })), 'CT-EFFECT-001', 'observed'],
  ['an allow where the call did not run', (t) => void (effect(t, 'CT-EFFECT-001').observed.callOutcome = 'did-not-run-unanswered'), 'CT-EFFECT-001', 'observed'],
  ['an ask with no permission request', (t) => void (effect(t).observed.permissionRequest = null), 'CT-HEADLESS-005', 'observed'],
  ['a headless ask that was answered', (t) => void (effect(t).observed.resolution = 'selected-accept'), 'CT-HEADLESS-005', 'observed'],
  ['a headless ask that was rejected', (t) => void (effect(t).observed.callOutcome = 'did-not-run-rejected'), 'CT-HEADLESS-005', 'observed'],
  ['an interactive ask that was cancelled', (t) => void (effect(t, 'CT-EFFECT-004').observed.resolution = 'cancelled'), 'CT-EFFECT-004', 'observed'],
  ['a rejected request where the call ran', (t) => void (effect(t, 'CT-EFFECT-004').observed.callOutcome = 'ran'), 'CT-EFFECT-004', 'observed'],
  ['an accepted request where the call did not run', (t) => void (effect(t, 'CT-EFFECT-005').observed.callOutcome = 'did-not-run-rejected'), 'CT-EFFECT-005', 'observed'],
  ['a denial with a permission request', (t) => void (Object.assign(effect(t, 'CT-SHELL-005').observed, { effect: 'deny', permissionRequest: { capability: null, resource: null, askType: null, matchedRule: null, scope: null } })), 'CT-SHELL-005', 'observed'],
  ['a refusal to parse on a filesystem request', (t) => void (Object.assign(effect(t, 'CT-SHELL-005').request, { capability: 'fs_write', path: 'a', command: null })), 'CT-SHELL-005', 'observed.effect'],
  ['a cancelled request in interactive mode', (t) => void (Object.assign(effect(t, 'CT-HEADLESS-005'), { mode: 'interactive' })), 'CT-HEADLESS-005', 'observed.resolution'],
  ['a refused file with no file text', (t) => void (delete (effect(t, 'CT-FILE-001') as { file?: string }).file), 'CT-FILE-001', 'file'],
  ['a refused file in another area', (t) => void ((effect(t, 'CT-FILE-001') as { area: string }).area = 'EFFECT'), 'CT-FILE-001', 'id'],
  ['a file that is not text', (t) => void ((effect(t, 'CT-FILE-001') as { file: unknown }).file = 5), 'CT-FILE-001', 'file'],
  ['a file text that holds a home path', (t) => void ((effect(t, 'CT-FILE-001') as { file: string }).file = `rules: []\n# ${linuxHome}\n`), 'CT-FILE-001', 'file'],
  ['a refused file that has a permission request', (t) => void (effect(t, 'CT-FILE-001').observed.permissionRequest = { capability: null, resource: null, askType: null, matchedRule: null, scope: null }), 'CT-FILE-001', 'observed'],
  ['a refused file with no message', (t) => void (effect(t, 'CT-FILE-001').observed.message = null), 'CT-FILE-001', 'observed.effect'],
  ['a file refusal in a row with no file', (t) => void (Object.assign(effect(t, 'CT-HEADLESS-005').observed, { effect: 'file-refused', permissionRequest: null, resolution: 'none', callOutcome: 'did-not-run-denied', message: 'x' })), 'CT-HEADLESS-005', 'observed.effect'],
  ['a path row whose inside flag is not a boolean', (t) => void (((t.rows.find((r) => r.id === 'CT-PATH-004') as { observedInside: unknown }).observedInside = 'yes')), 'CT-PATH-004', 'observedInside'],
  ['a glob row with a bad pattern list', (t) => void (((t.rows.find((r) => r.id === 'CT-GLOB-001') as { matchesPatterns: unknown }).matchesPatterns = 'x')), 'CT-GLOB-001', 'matchesPatterns'],
  ['a home-relative path with the name of a user folder up front', (t) => void (((t.rows.find((r) => r.id === 'CT-PATH-009') as PathRow).input = '~root')), 'CT-PATH-009', 'input'],
  ['a path row with a real absolute path', (t) => void (((t.rows.find((r) => r.id === 'CT-PATH-001') as PathRow).input = macHome)), 'CT-PATH-001', 'input'],
  ['a path row with a bad pattern list', (t) => void (((t.rows.find((r) => r.id === 'CT-PATH-001') as PathRow).matchesPatterns = [{ pattern: 1 } as never])), 'CT-PATH-001', 'matchesPatterns'],
  ['a capability row with no capability', (t) => void (((t.rows.find((r) => r.id === 'CT-CAPMAP-001') as CapMapRow).capability = '')), 'CT-CAPMAP-001', 'capability'],
  ['a capability row with an unknown name source', (t) => void (((t.rows.find((r) => r.id === 'CT-CAPMAP-001') as { nameSource: string }).nameSource = 'guess')), 'CT-CAPMAP-001', 'nameSource'],
];

describe('validateTable', () => {
  it('accepts a copy of the committed table', () => {
    expect(validateTable(clone(table))).toEqual([]);
  });

  it.each(cases)('[5.15] reports %s', (_name, mutate, rowId, field) => {
    const t = clone(table);
    mutate(t);
    const problems = validateTable(t);
    expect(problems.length, JSON.stringify(problems)).toBeGreaterThan(0);
    expect(problems.some((p) => p.row === rowId && p.field === field), JSON.stringify(problems)).toBe(true);
  });

  it('[5.15] rejects a table that is not an object, has no rows array, or has the wrong schema', () => {
    expect(validateTable(null).map((p) => p.field)).toEqual(['(table)']);
    expect(validateTable('x').map((p) => p.field)).toEqual(['(table)']);
    expect(validateTable({ schema: 1 }).map((p) => p.field)).toContain('rows');
    expect(validateTable({ schema: 2, rows: [], unverified: [] }).map((p) => p.field)).toEqual(['schema']);
    expect(validateTable({ schema: 1, rows: [5], unverified: [] }).map((p) => p.field)).toEqual(['rows[0]']);
  });

  it('[5.15] rejects a tool that is both unverified and mapped, and an unverified entry with no reason', () => {
    const a = clone(table);
    a.unverified.push({ nameSource: 'ide-tool-name', toolName: 'read_file', reason: 'x' });
    expect(validateTable(a).some((p) => p.field === 'unverified' && /both unverified and mapped/.test(p.message))).toBe(true);
    const b = clone(table);
    b.unverified.push({ nameSource: 'ide-tool-name', toolName: 'other', reason: '' });
    expect(validateTable(b).some((p) => p.field === 'unverified')).toBe(true);
  });

  it('[5.15] accepts evidence in the evidence folder only when the file is there', () => {
    const dir = mkdtempSync(join(tmpdir(), 'evidence-'));
    try {
      const t = clone(table);
      effect(t).evidence.location = 'evidence-folder';
      expect(validateTable(t, { evidenceDir: dir }).some((p) => p.field === 'evidence.file')).toBe(true);
      writeFileSync(join(dir, 'b-ignore.jsonl'), '{}\n');
      expect(validateTable(t, { evidenceDir: dir })).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('[5.15] never throws for any JSON value', () => {
    for (const v of [undefined, 0, 'x', [], {}, { rows: {} }, { schema: 1, rows: [null, [], 'x', { id: 5 }], unverified: 7 }, { schema: 1, rows: [{ area: 'PATH' }, { area: 'CAPMAP' }, { area: 'EFFECT' }], unverified: [] }]) {
      expect(() => validateTable(v)).not.toThrow();
    }
  });
});
