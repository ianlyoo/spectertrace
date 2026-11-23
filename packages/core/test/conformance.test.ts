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

  it('[5.15] holds every row of the 2026-11-23 recording, numbered without gaps within each area', () => {
    const byArea = new Map<string, number[]>();
    for (const r of table.rows) byArea.set(r.area, [...(byArea.get(r.area) ?? []), Number(r.id.slice(-3))]);
    for (const [area, numbers] of byArea) expect(numbers, area).toEqual(numbers.map((_, i) => i + 1));
    expect(Object.fromEntries([...byArea].map(([a, n]) => [a, n.length]))).toEqual({ CAPMAP: 14, EFFECT: 5, HEADLESS: 7, NOMATCH: 2, PATH: 3, SHELL: 5 });
    expect(table.rows.map((r) => r.id)).toEqual([...table.rows.map((r) => r.id)].sort());
  });

  it('[5.15] names the versions it was recorded on, and all rows were recorded on the same day', () => {
    expect(new Set(table.rows.map((r) => r.recordedOn))).toEqual(new Set(['2026-11-23']));
    expect(new Set(table.rows.map((r) => r.kiroVersion))).toEqual(new Set(['kiro-cli 3.5.0', 'Kiro IDE 1.5.11']));
    expect(table.rows.filter((r) => r.surface === 'ide').every((r) => r.kiroVersion === 'Kiro IDE 1.5.11')).toBe(true);
    expect(table.rows.filter((r) => r.surface === 'cli').every((r) => r.kiroVersion === 'kiro-cli 3.5.0')).toBe(true);
  });

  it('[5.15] evidence is named but not stored here yet: every row says so, and no evidence file is claimed to be in the evidence folder', () => {
    expect(new Set(table.rows.map((r) => r.evidence.location))).toEqual(new Set(['gate-samples']));
    expect(table.recording.evidenceNote).toMatch(/not in this repository yet/);
  });

  it(`${cite('CT-HEADLESS-001')} a headless ask is cancelled and the call does not run because nobody answered; it is not a deny and not a rejection`, () => {
    const asks = effectRows().filter((r) => r.mode === 'headless' && r.observed.effect === 'ask');
    expect(asks.map((r) => r.id)).toEqual([
      'CT-HEADLESS-001', 'CT-HEADLESS-002', 'CT-HEADLESS-003', 'CT-HEADLESS-004', 'CT-HEADLESS-005', 'CT-HEADLESS-006', 'CT-HEADLESS-007',
      'CT-NOMATCH-002', 'CT-SHELL-002', 'CT-SHELL-003', 'CT-SHELL-004',
    ]);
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
    expect(effectRows().filter((r) => r.rules.length === 1 && r.rules[0]?.match === null).map((r) => r.request.path)).toEqual([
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

  it(`${cite('CT-HEADLESS-005')} the Rule B rows are labelled as not showing precedence, because the dotfile question is open`, () => {
    expect((row('CT-HEADLESS-005') as EffectRow).notes).toMatch(/does not by itself show that ask wins over allow/);
    expect(table.rows.filter((r) => r.area === 'PRECEDENCE')).toEqual([]);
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
    // No fs_write row shows a request that no rule matched (nor a file with no rule at all): that case is not recorded.
    // The two IDE rows have a null matched rule because the sanitized IDE sample has no consent block.
    expect(effectRows().filter((r) => r.surface === 'cli' && r.request.capability === 'fs_write' && r.observed.permissionRequest?.matchedRule === null)).toEqual([]);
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
    expect(pairs).toEqual({ read_file: 'fs_read', str_replace: 'fs_write', fs_write: 'fs_write', run_command: 'shell' });
    for (const t of capRows().filter((r) => r.nameSource === 'acp-title')) {
      expect(t.argumentKey, t.id).toBe('path');
      expect(t.method).toBe('session-consent');
      const sameCall = capRows().filter((r) => r.nameSource === 'ide-tool-id' && r.evidence.file === t.evidence.file && JSON.stringify(r.evidence.positions) === JSON.stringify(t.evidence.positions));
      expect(sameCall.map((r) => r.capability), t.id).toEqual([t.capability]);
    }
    expect(capRows().filter((r) => r.nameSource === 'acp-title').map((r) => [r.toolName, r.capability])).toEqual([
      ['Read File', 'fs_read'], ['Replace in File', 'fs_write'], ['Write File', 'fs_write'],
    ]);
  });

  it(`${cite('CT-CAPMAP-008')} names that rest on the vendor document only are marked as such, and the four unverified tools have no row`, () => {
    const doc = capRows().filter((r) => r.method === 'vendor-doc');
    expect(doc.map((r) => [r.toolName, r.capability])).toEqual([
      ['read_file', 'fs_read'], ['grep_search', 'fs_read'], ['fs_write', 'fs_write'], ['str_replace', 'fs_write'], ['execute_bash', 'shell'], ['remote_web_search', 'web_search'], ['web_fetch', 'web_fetch'],
    ]);
    expect(doc.every((r) => r.nameSource === 'ide-tool-name' && r.argumentKey === null && r.evidence.positions.length === 0)).toBe(true);
    expect(table.unverified.map((u) => u.toolName)).toEqual(['task_get', 'task_status', 'task_update', 'validate_spec_format']);
    for (const u of table.unverified) expect(capRows().some((r) => r.toolName === u.toolName)).toBe(false);
  });

  it(`${cite('CT-CAPMAP-007')} a shell call cannot be named by its ACP title, which is the description the model wrote`, () => {
    expect(capRows().some((r) => r.nameSource === 'acp-title' && r.capability === 'shell')).toBe(false);
    expect(row('CT-CAPMAP-007').notes).toMatch(/description the model wrote/);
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
  ['a rule with an empty match list', (t) => void (effect(t).rules[0]!.match = []), 'CT-HEADLESS-005', 'rules[0]'],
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
