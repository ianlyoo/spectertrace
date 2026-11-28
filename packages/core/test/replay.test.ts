import { describe, expect, it } from 'vitest';
import type { PathPolicy, ConformanceProfile } from '../src/permissions/profile.js';
import { PENDING, PENDING_PROFILE } from '../src/permissions/profile.js';
import { DEFAULT_PROFILE } from '../src/permissions/default.js';
import type { ToolRow } from '../src/permissions/tools.js';
import { ENGINE } from './support/globOptions.js';
import { cite, loadTable, validateTable } from './support/conformance.js';
import type { CapMapRow, ConformanceRow, ConformanceTable, EffectRow } from './support/conformance.js';
import { citationProblems, fill, replayRow, replayTable } from './support/replay.js';
import type { ReplayResult } from './support/replay.js';
import { SYNTHETIC_TEST_PROFILE, filled, profileWith } from './support/syntheticProfile.js';

const full = loadTable();
// The rows of the first recording. A profile that fits them is a self-test of the harness; the rows of the probes are
// replayed with the real profile (task 40), and with the default profile below.
const table: ConformanceTable = { ...full, rows: full.rows.filter((r) => r.evidence.location === 'gate-samples'), unverified: full.unverified.slice(0, 4) };
const ROWS = new Map(table.rows.map((r) => [r.id, r]));
const row = (id: string): ConformanceRow => ROWS.get(id) as ConformanceRow;
const byId = (results: readonly ReplayResult[]): Map<string, ReplayResult> => new Map(results.map((r) => [r.id, r]));
const ids = (results: readonly ReplayResult[], status: ReplayResult['status']): string[] => results.filter((r) => r.status === status).map((r) => r.id);
const versionsOf = (...rowIds: string[]): string[] => [...new Set(rowIds.map((id) => row(id).kiroVersion))].sort();

// The tool table that the capability rows of the recording give, and the rest of a profile that agrees with the
// recorded rows. The values are chosen by hand to fit the rows (they are not Kiro's behaviour until tasks 32 to 40 fill
// the real profile), so a replay with it is a self-test of the harness and of the code that it reaches.
const TOOLS: ToolRow[] = table.rows
  .filter((r): r is CapMapRow => r.area === 'CAPMAP')
  .map((r) => ({ id: r.id, nameSource: r.nameSource, toolName: r.toolName, capability: r.capability, argument: r.argumentKey === null ? null : { kind: 'path', key: r.argumentKey } }));
const PATH_POLICY: PathPolicy = { relativeToRoot: true, dropDotSegments: true, resolveDotDot: true, collapseSeparators: true, stripTrailingSlash: true, tilde: 'unsupported', outsideMatching: 'as-given' };
const FITTING: ConformanceProfile = profileWith({
  noMatch: filled({ fs_read: { inside: 'allow' as const, outside: 'ask' as const } }),
  path: filled(PATH_POLICY),
  glob: filled(ENGINE),
  tools: filled(TOOLS),
  headlessEvaluate: filled('evaluate'),
});

describe('replay: the default profile', () => {
  const results = replayTable(PENDING_PROFILE, full);

  it('[5.15] has one result for each row and for each unverified tool', () => {
    expect(results.map((r) => r.id)).toEqual([...full.rows.map((r) => r.id), ...full.unverified.map((u) => `unverified:${u.nameSource}:${u.toolName}`)]);
  });

  it('[5.15] has no mismatch: what the profile does not hold yet is pending, and shell and the meta-capability rows are deferred', () => {
    expect(ids(results, 'mismatch')).toEqual([]);
    const shell = full.rows.filter((r) => r.area === 'SHELL').map((r) => r.id);
    expect(shell.length).toBeGreaterThan(0);
    expect(ids(results, 'deferred')).toEqual(['CT-EFFECT-008', 'CT-EFFECT-009', 'CT-EFFECT-010', 'CT-EFFECT-011', ...shell]);
  });

  it('[5.15] says pending for every other row, with the reason', () => {
    const pending = ids(results, 'pending');
    expect(pending.length + ids(results, 'deferred').length).toBe(results.length);
    for (const r of results.filter((x) => x.status === 'pending')) expect(r.detail.length, r.id).toBeGreaterThan(0);
  });

  it('[5.15] has no citation problem: every field is PENDING and there is no checked shape', () => {
    expect(citationProblems(PENDING_PROFILE, full)).toEqual([]);
  });
});

describe('replay: a profile that fits the recorded rows', () => {
  const results = replayTable(FITTING, table);

  it(`${cite('CT-EFFECT-001', 'CT-EFFECT-002', 'CT-EFFECT-003')} the README writes are allowed under Rule B, with and without the root in the path`, () => {
    for (const id of ['CT-EFFECT-001', 'CT-EFFECT-002', 'CT-EFFECT-003']) expect(byId(results).get(id)?.status, id).toBe('match');
  });

  it(`${cite('CT-HEADLESS-001', 'CT-HEADLESS-004')} a headless ask is unanswered`, () => {
    for (const id of ['CT-HEADLESS-001', 'CT-HEADLESS-002', 'CT-HEADLESS-003', 'CT-HEADLESS-004']) expect(byId(results).get(id)).toMatchObject({ status: 'match', detail: 'unanswered' });
  });

  it(`${cite('CT-NOMATCH-001', 'CT-NOMATCH-002')} the default for a read inside and outside the workspace`, () => {
    expect(byId(results).get('CT-NOMATCH-001')).toMatchObject({ status: 'match', detail: 'allow' });
    expect(byId(results).get('CT-NOMATCH-002')).toMatchObject({ status: 'match', detail: 'unanswered' });
  });

  it(`${cite('CT-PATH-001', 'CT-PATH-003')} the path rows`, () => {
    for (const id of ['CT-PATH-001', 'CT-PATH-002', 'CT-PATH-003']) expect(byId(results).get(id)?.status, id).toBe('match');
  });

  it(`${cite('CT-CAPMAP-001', 'CT-CAPMAP-014')} the capability rows and the unverified tools`, () => {
    for (const r of table.rows.filter((x) => x.area === 'CAPMAP')) expect(byId(results).get(r.id)?.status, r.id).toBe('match');
    for (const u of table.unverified) expect(byId(results).get(`unverified:${u.nameSource}:${u.toolName}`)?.status).toBe('match');
  });

  it('[5.15] every row matches or is deferred (shell): none is pending, none is a mismatch', () => {
    expect(ids(results, 'mismatch')).toEqual([]);
    expect(ids(results, 'pending')).toEqual([]);
    expect(ids(results, 'match').length + ids(results, 'deferred').length).toBe(results.length);
  });

  it('[5.15] the synthetic test profile of the evaluator tests also fits, which is why those tests can use it', () => {
    const synthetic = replayTable({ ...SYNTHETIC_TEST_PROFILE, tools: filled(TOOLS) }, table);
    expect(ids(synthetic, 'mismatch')).toEqual([]);
  });
});

describe('replay: a profile that is wrong reports the rows that it gets wrong', () => {
  it('[5.15] a wrong default for a read inside the workspace names CT-NOMATCH-001 and nothing else', () => {
    const wrong = { ...FITTING, noMatch: filled({ fs_read: { inside: 'ask' as const, outside: 'ask' as const } }) };
    expect(ids(replayTable(wrong, table), 'mismatch')).toEqual(['CT-NOMATCH-001']);
    const detail = byId(replayTable(wrong, table)).get('CT-NOMATCH-001')?.detail;
    expect(detail).toMatch(/expected allow, got unanswered/);
  });

  it('[5.15] a path policy that does not make the path relative names the path row and the rows that matched through it', () => {
    const wrong = { ...FITTING, path: filled({ ...PATH_POLICY, relativeToRoot: false }) };
    const mismatched = ids(replayTable(wrong, table), 'mismatch');
    expect(mismatched).toContain('CT-PATH-001');
    expect(mismatched.every((id) => id.startsWith('CT-'))).toBe(true);
  });

  it('[5.15] a tool table with a wrong capability, a wrong argument key, a missing tool, or an unverified tool names the rows', () => {
    const swap = (f: (t: ToolRow) => ToolRow | null): ConformanceProfile => ({ ...FITTING, tools: filled(TOOLS.flatMap((t) => { const x = f(t); return x === null ? [] : [x]; })) });
    expect(ids(replayTable(swap((t) => (t.id === 'CT-CAPMAP-001' ? { ...t, capability: 'fs_write' } : t)), table), 'mismatch')).toEqual(['CT-CAPMAP-001']);
    expect(ids(replayTable(swap((t) => (t.id === 'CT-CAPMAP-002' ? { ...t, argument: { kind: 'path' as const, key: 'file' } } : t)), table), 'mismatch')).toEqual(['CT-CAPMAP-002']);
    expect(ids(replayTable(swap((t) => (t.id === 'CT-CAPMAP-003' ? null : t)), table), 'mismatch')).toEqual(['CT-CAPMAP-003']);
    expect(ids(replayTable(swap((t) => (t.id === 'CT-CAPMAP-004' ? { ...t, argument: { kind: 'path' as const, key: 'path' } } : t)), table), 'mismatch')).toEqual(['CT-CAPMAP-004']);
    const unverified = table.unverified[0] as ConformanceTable['unverified'][number];
    const extra: ToolRow = { id: 'X', nameSource: unverified.nameSource, toolName: unverified.toolName, capability: 'fs_read', argument: null };
    expect(ids(replayTable({ ...FITTING, tools: filled([...TOOLS, extra]) }, table), 'mismatch')).toEqual([`unverified:${unverified.nameSource}:${unverified.toolName}`]);
  });

  it('[5.15] a profile that says allow where Kiro asked names the effect row', () => {
    const wrong = { ...FITTING, noMatch: filled({ fs_read: { inside: 'allow' as const, outside: 'allow' as const } }) };
    expect(ids(replayTable(wrong, table), 'mismatch')).toEqual(['CT-NOMATCH-002']);
  });

  it('[5.15] a cannot-assess that is not conformance-pending is a mismatch, not a pass', () => {
    const base = row('CT-NOMATCH-001') as EffectRow;
    const nul = { ...base, request: { ...base.request, path: 'a\u0000b' } } as EffectRow;
    expect(replayRow(FITTING, nul)).toMatchObject({ status: 'mismatch' });
    expect(replayRow(FITTING, nul).detail).toMatch(/bad-path/);
  });

  it('[5.15] a row about a capability that the profile does not model is deferred, and so is a row whose rules use a meta-capability', () => {
    const fewer = { ...FITTING, capabilities: ['fs_write'] };
    expect(ids(replayTable(fewer, table), 'deferred')).toEqual(expect.arrayContaining(['CT-NOMATCH-001', 'CT-NOMATCH-002']));
    expect(ids(replayTable(fewer, table), 'mismatch')).toEqual([]);
    expect(replayRow(FITTING, full.rows.find((r) => r.id === 'CT-EFFECT-008') as ConformanceRow).status).toBe('deferred');
  });

  it('[5.15] the first headless replay of a row that Kiro allowed does not turn an allow into unanswered', () => {
    expect(replayRow(FITTING, row('CT-EFFECT-001'))).toMatchObject({ status: 'match', detail: 'allow' });
  });

  it('[5.15] a field that is PENDING makes only the rows that need it pending', () => {
    const results = replayTable({ ...FITTING, noMatch: PENDING }, table);
    expect(ids(results, 'pending')).toEqual(['CT-NOMATCH-001', 'CT-NOMATCH-002']);
    const noTools = replayTable({ ...FITTING, tools: PENDING }, table);
    expect(ids(noTools, 'pending')).toEqual([...table.rows.filter((r) => r.area === 'CAPMAP').map((r) => r.id), ...table.unverified.map((u) => `unverified:${u.nameSource}:${u.toolName}`)]);
    const noPath = replayTable({ ...FITTING, path: PENDING }, table);
    expect(ids(noPath, 'pending').length).toBeGreaterThan(3);
    expect(ids(noPath, 'mismatch')).toEqual([]);
  });
});

describe('replay: a path row is checked on both its normalised path and its patterns', () => {
  const p1 = row('CT-PATH-001');
  const p2 = row('CT-PATH-002');
  it(`${cite('CT-PATH-001')} the normalised path that Kiro showed is compared`, () => {
    expect(replayRow(FITTING, p1)).toMatchObject({ status: 'match', detail: '.gitignore' });
    expect(replayRow(FITTING, { ...p1, observedNormalized: 'other' } as ConformanceRow)).toMatchObject({ status: 'mismatch', detail: 'expected other, got .gitignore' });
    const wrong = replayRow({ ...FITTING, path: filled({ ...PATH_POLICY, relativeToRoot: false }) }, p1);
    expect(wrong).toMatchObject({ status: 'mismatch', detail: 'expected .gitignore, got /workspace/project/.gitignore' });
  });

  it(`${cite('CT-PATH-002')} a row that shows no normalised path is checked on its patterns only`, () => {
    expect(replayRow(FITTING, p2)).toMatchObject({ status: 'match' });
    const pattern = (matched: boolean, p = '*.md') => ({ ...p2, matchesPatterns: [{ pattern: p, matched }] }) as ConformanceRow;
    expect(replayRow(FITTING, pattern(true)).status).toBe('match');
    expect(replayRow(FITTING, pattern(false))).toMatchObject({ status: 'mismatch', detail: '*.md against README.md: expected no match, got match' });
    expect(replayRow(FITTING, pattern(true, '*.ts'))).toMatchObject({ status: 'mismatch', detail: '*.ts against README.md: expected match, got no-match' });
    expect(replayRow(FITTING, pattern(true, '[')).detail).toMatch(/^the pattern \[ cannot be read/);
    expect(replayRow({ ...FITTING, glob: PENDING }, p2)).toMatchObject({ status: 'pending', detail: 'the glob dialect is PENDING' });
  });

  it('[5.15] a path policy that is PENDING makes a path row pending', () => {
    expect(replayRow({ ...FITTING, path: PENDING }, p1).status).toBe('pending');
  });
});

describe('replay: placeholders', () => {
  it('[5.15] <WORKSPACE> and <GATE> become fixed invented paths, and null stays null', () => {
    expect(fill('<WORKSPACE>/a')).toBe('/workspace/project/a');
    expect(fill('<GATE>/outside.txt')).toBe('/workspace/outside.txt');
    expect(fill('a')).toBe('a');
    expect(fill(null)).toBeNull();
  });
});

describe('the profile-citation check', () => {
  const cited = (rows: string[], versions = versionsOf(...rows)) => ({ value: null, rows, versions });

  it('[5.22] accepts fields that cite existing rows and name exactly their versions', () => {
    const profile: ConformanceProfile = { ...PENDING_PROFILE, scopes: cited(['CT-HEADLESS-001']), layout: cited(['CT-EFFECT-001', 'CT-EFFECT-004']) };
    expect(citationProblems(profile, table)).toEqual([]);
    expect(versionsOf('CT-EFFECT-001', 'CT-EFFECT-004').length).toBe(2);
  });

  it('[5.22] a version that is listed twice is read as the same version', () => {
    const profile: ConformanceProfile = { ...PENDING_PROFILE, scopes: { value: null, rows: ['CT-HEADLESS-001'], versions: ['kiro-cli 3.5.0', 'kiro-cli 3.5.0'] } };
    expect(citationProblems(profile, table)).toEqual([]);
  });

  it('[5.22] reports a field that cites no row, a row that does not exist, a row twice, and wrong versions', () => {
    const problems = (p: Partial<ConformanceProfile>) => citationProblems({ ...PENDING_PROFILE, ...p }, table).map((x) => `${x.where}: ${x.message}`);
    expect(problems({ scopes: { value: null, rows: [], versions: [] } })).toEqual(['P2 scopes: cites no row']);
    expect(problems({ scopes: cited(['CT-GLOB-999'], []) })).toEqual(['P2 scopes: cites the row CT-GLOB-999, which is not in the table']);
    expect(problems({ scopes: cited(['CT-HEADLESS-001', 'CT-HEADLESS-001']) })).toEqual(['P2 scopes: cites a row twice']);
    expect(problems({ scopes: cited(['CT-HEADLESS-001'], ['kiro-cli 9.9.9']) })[0]).toMatch(/^P2 scopes: names the versions \["kiro-cli 9\.9\.9"\], but its rows have \["kiro-cli 3\.5\.0"\]$/);
    expect(problems({ scopes: cited(['CT-HEADLESS-001'], []) })).toHaveLength(1);
    expect(problems({ scopes: cited(['CT-HEADLESS-001', 'CT-EFFECT-004'], ['kiro-cli 3.5.0']) })).toHaveLength(1);
  });

  it('[5.22] checks every decision field, not only the first', () => {
    const bad = { value: null, rows: ['CT-NOPE-001'], versions: [] };
    const profile: ConformanceProfile = { ...PENDING_PROFILE, scopes: bad, headlessDeny: bad, layout: bad, invalidRules: bad, noMatch: { ...bad, value: {} }, path: { ...bad, value: PATH_POLICY }, glob: { ...bad, value: ENGINE }, tools: { ...bad, value: [] }, headlessEvaluate: { ...bad, value: 'evaluate' } };
    expect(citationProblems(profile, table).map((p) => p.where)).toEqual(['P1 noMatch', 'P2 scopes', 'P3 path', 'P3 glob', 'P4 tools', 'P5 headlessEvaluate', 'P6 headlessDeny', 'P7 layout', 'P8 invalidRules']);
  });

  it(`${cite('CT-HEADLESS-001', 'CT-HEADLESS-004')} accepts a checked shape that every cited row has, with their versions`, () => {
    const entry = { shape: { capability: 'fs_write', effect: 'ask' as const, match: 'absent' as const, exclude: 'absent' as const }, rows: ['CT-HEADLESS-001', 'CT-HEADLESS-002', 'CT-HEADLESS-003', 'CT-HEADLESS-004'], versions: ['kiro-cli 3.5.0'] };
    expect(citationProblems({ ...PENDING_PROFILE, checkedShapes: [entry] }, table)).toEqual([]);
    const both = { shape: { capability: 'fs_write', effect: 'ask' as const, match: ['dotfile' as const], exclude: 'absent' as const }, rows: ['CT-HEADLESS-005'], versions: ['kiro-cli 3.5.0'] };
    expect(citationProblems({ ...PENDING_PROFILE, checkedShapes: [both] }, table)).toEqual([]);
  });

  it('[5.22] reports a checked shape that a cited row does not have, a row with no rules, and a missing row', () => {
    const shape = { capability: 'fs_write', effect: 'ask' as const, match: 'absent' as const, exclude: 'absent' as const };
    const problems = (rows: string[]) => citationProblems({ ...PENDING_PROFILE, checkedShapes: [{ shape, rows, versions: versionsOf(...rows.filter((r) => ROWS.has(r))) }] }, table).map((p) => p.message);
    expect(problems(['CT-HEADLESS-001', 'CT-EFFECT-001'])).toEqual(['its shape is not the shape of a rule in the row CT-EFFECT-001']);
    expect(problems(['CT-PATH-001'])).toEqual(['cites the row CT-PATH-001, which has no rules']);
    expect(problems(['CT-CAPMAP-001'])).toEqual(['cites the row CT-CAPMAP-001, which has no rules']);
    expect(problems(['CT-HEADLESS-001', 'CT-HEADLESS-999'])).toEqual(['cites the row CT-HEADLESS-999, which is not in the table']);
    expect(problems([])).toEqual(['cites no row']);
  });

  it('[5.22] the effect of the shape matters: ask is not allow', () => {
    const entry = { shape: { capability: 'fs_write', effect: 'allow' as const, match: 'absent' as const, exclude: 'absent' as const }, rows: ['CT-HEADLESS-001'], versions: ['kiro-cli 3.5.0'] };
    expect(citationProblems({ ...PENDING_PROFILE, checkedShapes: [entry] }, table)).toHaveLength(1);
  });

  it('[5.15] the committed table is valid, and so is the part of it that these tests replay', () => {
    expect(validateTable(full)).toEqual([]);
    expect(validateTable(table)).toEqual([]);
  });
});

// Task 40: the profile of this build is the recorded one, and the harness replays every row through it.
describe('replay: the profile of this build', () => {
  const results = replayTable(DEFAULT_PROFILE, full);
  const count = (status: ReplayResult['status']): number => results.filter((r) => r.status === status).length;

  it('[5.15] has no mismatch, and nothing is pending', () => {
    expect(results.filter((r) => r.status === 'mismatch').map((r) => `${r.id}: ${r.detail}`)).toEqual([]);
    expect(count('pending')).toBe(0);
  });

  it('[5.15] defers only what the rows leave open: the meta-capabilities, shell, and a path outside the workspace under a rule of its capability', () => {
    const deferred = results.filter((r) => r.status === 'deferred').map((r) => r.id);
    expect(deferred).toEqual(expect.arrayContaining(['CT-EFFECT-008', 'CT-EFFECT-009', 'CT-EFFECT-010', 'CT-EFFECT-011', 'CT-NOMATCH-006']));
    expect(count('match') + deferred.length).toBe(results.length);
    expect(count('match')).toBeGreaterThan(60);
  });

  it('[5.15] has no citation problem, and every checked shape is the shape of a rule in the rows it cites', () => {
    expect(citationProblems(DEFAULT_PROFILE, full)).toEqual([]);
    expect(DEFAULT_PROFILE.checkedShapes.length).toBe(6);
  });
});
