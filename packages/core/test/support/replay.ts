// The replay harness and the profile-citation check (design 8.1). Private to tests.
//
// The Conformance rows are the oracle. `replayTable` runs every row through the code that the profile feeds (the
// evaluator, the path rewrite and glob matcher, the tool table) and says, for each row, whether the code gives what Kiro
// gave. A mismatch is a finding about Kiro's behaviour or about my reading of it: the row is never edited to fit.
// `citationProblems` checks that the profile says only what the rows say.

import { evaluateWith } from '../../src/permissions/evaluate.js';
import type { Request, Verdict } from '../../src/permissions/evaluate.js';
import { matchGlob, parseGlob, patternFeatures } from '../../src/permissions/glob.js';
import { normalisePath } from '../../src/permissions/path.js';
import { DECISIONS, PENDING } from '../../src/permissions/profile.js';
import type { ConformanceProfile } from '../../src/permissions/profile.js';
import { parsePermissions } from '../../src/permissions/parse.js';
import type { Rule, RuleSet } from '../../src/permissions/rules.js';
import { shapeKey, shapeOf } from '../../src/permissions/shape.js';
import type { CapMapRow, ConformanceRow, ConformanceTable, EffectRow, PathRow, RuleSpec } from './conformance.js';

// What the placeholders of the table stand for in a replay. They are fixed, invented paths, so the replay does not
// depend on any machine. `<GATE>` is the parent folder of the workspace (the table's `recording.placeholders`).
export const REPLAY_WORKSPACE = '/workspace/project';
export const REPLAY_GATE = '/workspace';

export function fill(text: string | null): string | null {
  if (text === null) return null;
  return text.replaceAll('<WORKSPACE>', REPLAY_WORKSPACE).replaceAll('<GATE>', REPLAY_GATE);
}

export type ReplayStatus =
  // The code gave what Kiro gave.
  | 'match'
  // The code gave something else, or could not answer a question that Kiro answered.
  | 'mismatch'
  // The profile does not hold the value that the row needs yet (the code said so with conformance-pending, or the
  // field is PENDING). Not a failure: it is what the default profile says until tasks 32 to 40.
  | 'pending'
  // The row is about a capability that Core defers (shell, requirement 6).
  | 'deferred';

export interface ReplayResult {
  readonly id: string;
  readonly status: ReplayStatus;
  readonly detail: string;
}

const result = (id: string, status: ReplayStatus, detail: string): ReplayResult => ({ id, status, detail });

function rulesOf(specs: readonly RuleSpec[]): Rule[] {
  return specs.map((s, i) => ({ scope: s.scope, capability: s.capability, match: s.match, exclude: s.exclude, effect: s.effect, position: { line: i + 1 } }));
}

function describeVerdict(v: Verdict): string {
  return v.status === 'effect' ? `${v.effect} (rule effect ${v.ruleEffect})` : `cannot-assess ${v.code}: ${v.reason}`;
}

// Capabilities that cover several others. Core does not expand them (5.19), so a row whose rules use one is not replayed.
const META_CAPABILITIES: readonly string[] = ['all', 'builtin', 'filesystem'];

// A row about the permissions file as a whole: the text goes through the parser. A file that Kiro refused must give an error
// that says so and no rules; any other must parse without an error, and the request is then evaluated under what was read.
function replayFile(profile: ConformanceProfile, row: EffectRow): ReplayResult {
  if (profile.layout === PENDING || profile.invalidRules === PENDING) return result(row.id, 'pending', 'the layout (P7) and the rejected files (P8) are PENDING');
  const parsed = row.file === null || row.file === undefined ? null : parsePermissions(row.file, 'workspace');
  if (row.observed.effect === 'file-refused') {
    if (parsed === null) return result(row.id, 'mismatch', 'the row says the file was refused, and it has no text');
    const refused = parsed.errors.some((e) => e.kiroRefuses) && parsed.ruleSet.rules.length === 0;
    return refused ? result(row.id, 'match', 'file-refused') : result(row.id, 'mismatch', `expected the file to be refused, got ${parsed.errors.length} error(s) and ${parsed.ruleSet.rules.length} rule(s)`);
  }
  if (parsed !== null && parsed.errors.length > 0) return result(row.id, 'mismatch', `expected the file to be accepted, got: ${parsed.errors.map((e) => e.message).join('; ')}`);
  if (parsed !== null && parsed.ruleSet.unmodelled.some((u) => u.kind === 'policies')) return result(row.id, 'deferred', 'the file has policies:, which Core does not expand (5.19)');
  return replayEffectUnder(profile, row, parsed === null ? { rules: [], invalid: [], unmodelled: [] } : parsed.ruleSet);
}

function replayEffect(profile: ConformanceProfile, row: EffectRow): ReplayResult {
  if (row.area === 'FILE') return replayFile(profile, row);
  return replayEffectUnder(profile, row, { rules: rulesOf(row.rules), invalid: [], unmodelled: [] });
}

function replayEffectUnder(profile: ConformanceProfile, row: EffectRow, ruleSet: RuleSet): ReplayResult {
  if (row.request.capability === 'shell') return result(row.id, 'deferred', 'shell is a later requirement');
  if (row.observed.effect === 'refused-to-parse') return result(row.id, 'deferred', 'Kiro refused to parse a command');
  if (row.rules.some((r) => META_CAPABILITIES.includes(r.capability))) return result(row.id, 'deferred', 'the rules use a meta-capability, which Core does not expand');
  if (!profile.capabilities.includes(row.request.capability)) return result(row.id, 'deferred', `the capability "${row.request.capability}" is not modelled`);
  // A request outside the workspace with rules of its capability: the profile does not say how patterns match such a path,
  // so the evaluator waits (5.24). The row records one pattern that did not match, which is not enough to say more.
  if (profile.path !== PENDING && profile.path.value.outsideMatching === 'unrecorded' && ruleSet.rules.some((r) => r.capability === row.request.capability)) {
    const probe = normalisePath(profile.path.value, fill(row.request.path) as string, fill(row.request.workspaceRoot));
    if (probe.ok && !probe.inside) return result(row.id, 'deferred', 'the path is outside the workspace and a rule of its capability exists: how patterns match it is not recorded');
  }
  const request: Request = {
    capability: row.request.capability,
    path: fill(row.request.path),
    command: row.request.command,
    workspaceRoot: fill(row.request.workspaceRoot),
    origin: { toolName: row.request.tool?.name ?? null, toolCallId: null, eventOrder: null },
  };
  const verdict = evaluateWith(profile, ruleSet, request, row.mode);
  // Kiro raised the request and, in a headless run, cancelled it: the Verdict effect for that is `unanswered` (5.7).
  const expected = row.mode === 'headless' && row.observed.effect === 'ask' ? 'unanswered' : row.observed.effect;
  if (verdict.status === 'cannot-assess') {
    return verdict.code === 'conformance-pending'
      ? result(row.id, 'pending', verdict.reason)
      : result(row.id, 'mismatch', `expected ${expected}, got ${describeVerdict(verdict)}`);
  }
  return verdict.effect === expected ? result(row.id, 'match', `${expected}`) : result(row.id, 'mismatch', `expected ${expected}, got ${describeVerdict(verdict)}`);
}

function replayPath(profile: ConformanceProfile, row: PathRow): ReplayResult {
  if (profile.path === PENDING) return result(row.id, 'pending', 'the path policy is PENDING');
  const input = fill(row.input) as string;
  const normalised = normalisePath(profile.path.value, input, fill(row.context.workspaceRoot));
  const observed = fill(row.observedNormalized);
  if (observed !== null) {
    if (!normalised.ok) return result(row.id, 'mismatch', `expected ${observed}, got ${normalised.code}: ${normalised.reason}`);
    if (normalised.path !== observed) return result(row.id, 'mismatch', `expected ${observed}, got ${normalised.path}`);
  }
  if (row.observedInside !== undefined && row.observedInside !== null) {
    if (!normalised.ok) return result(row.id, 'mismatch', `expected the path to be ${row.observedInside ? 'inside' : 'outside'} the workspace, got ${normalised.code}: ${normalised.reason}`);
    if (normalised.inside !== row.observedInside) return result(row.id, 'mismatch', `expected the path to be ${row.observedInside ? 'inside' : 'outside'} the workspace`);
  }
  if (row.matchesPatterns.length > 0) {
    if (profile.glob === PENDING) return result(row.id, 'pending', 'the glob dialect is PENDING');
    // A pattern that uses a feature that no row explains is not replayed: the evaluator does not assess it either.
    const unexplained = row.matchesPatterns.find((m) => patternFeatures(m.pattern).some((f) => profile.unverifiedFeatures.includes(f)));
    if (unexplained !== undefined) return result(row.id, 'deferred', `the pattern ${unexplained.pattern} uses a feature that no row explains (the profile lists it as unverified)`);
    const subject = normalised.ok ? normalised.path : input;
    for (const { pattern, matched } of row.matchesPatterns) {
      const parsed = parseGlob(pattern, profile.glob.value);
      if (!parsed.ok) return result(row.id, 'mismatch', `the pattern ${pattern} cannot be read: ${parsed.reason}`);
      const got = matchGlob(parsed.glob, subject, profile.glob.value);
      if (got === 'budget-exceeded' || (got === 'match') !== matched) return result(row.id, 'mismatch', `${pattern} against ${subject}: expected ${matched ? 'match' : 'no match'}, got ${got}`);
    }
  }
  return result(row.id, 'match', observed ?? 'matches only');
}

function replayCapMap(profile: ConformanceProfile, row: CapMapRow): ReplayResult {
  if (profile.tools === PENDING) return result(row.id, 'pending', 'the tool table is PENDING');
  const found = profile.tools.value.find((t) => t.nameSource === row.nameSource && t.toolName === row.toolName);
  if (found === undefined) return result(row.id, 'mismatch', `${row.toolName} (${row.nameSource}) is not in the tool table`);
  if (found.capability !== row.capability) return result(row.id, 'mismatch', `expected the capability ${row.capability}, got ${found.capability}`);
  const key = found.argument === null ? null : found.argument.key;
  // A row that records no key does not contradict an entry whose key comes from another row for the same tool (CT-CAPMAP-010, 015).
  if (key !== row.argumentKey && !(row.argumentKey === null && found.id !== row.id)) return result(row.id, 'mismatch', `expected the argument key ${String(row.argumentKey)}, got ${String(key)}`);
  return result(row.id, 'match', `${row.capability}, ${String(row.argumentKey)}`);
}

export function replayRow(profile: ConformanceProfile, row: ConformanceRow): ReplayResult {
  if (row.area === 'PATH' || row.area === 'GLOB') return replayPath(profile, row as PathRow);
  if (row.area === 'CAPMAP') return replayCapMap(profile, row as CapMapRow);
  return replayEffect(profile, row as EffectRow);
}

// Every row, then every tool that the table lists as unverified: such a tool must not be in the profile's table, so that
// a call to it is `unknown-tool` (5.17).
export function replayTable(profile: ConformanceProfile, table: ConformanceTable): ReplayResult[] {
  const results = table.rows.map((row) => replayRow(profile, row));
  for (const u of table.unverified) {
    const id = `unverified:${u.nameSource}:${u.toolName}`;
    if (profile.tools === PENDING) results.push(result(id, 'pending', 'the tool table is PENDING'));
    else if (profile.tools.value.some((t) => t.nameSource === u.nameSource && t.toolName === u.toolName)) results.push(result(id, 'mismatch', 'the tool is unverified but the tool table has it'));
    else results.push(result(id, 'match', 'not in the table'));
  }
  return results;
}

// --- the profile-citation check ---

export interface CitationProblem {
  readonly where: string;
  readonly message: string;
}

const sameSet = (a: readonly string[], b: readonly string[]): boolean => {
  const x = [...new Set(a)].sort();
  const y = [...new Set(b)].sort();
  return x.length === y.length && x.every((v, i) => v === y[i]);
};

// What the profile says must come from the rows (design 8.1, 7.7): a filled field cites at least one row, every cited
// row exists, and the versions of the field are exactly the versions of those rows; a checked shape is the shape of a
// rule in every row that it cites (so each of those is an effect row), and its versions are those rows' versions.
export function citationProblems(profile: ConformanceProfile, table: ConformanceTable): CitationProblem[] {
  const problems: CitationProblem[] = [];
  const byId = new Map(table.rows.map((r) => [r.id, r]));
  const check = (where: string, rows: readonly string[], versions: readonly string[]): ConformanceRow[] => {
    if (rows.length === 0) problems.push({ where, message: 'cites no row' });
    if (new Set(rows).size !== rows.length) problems.push({ where, message: 'cites a row twice' });
    const found: ConformanceRow[] = [];
    for (const id of rows) {
      const row = byId.get(id);
      if (row === undefined) problems.push({ where, message: `cites the row ${id}, which is not in the table` });
      else found.push(row);
    }
    if (found.length === rows.length && !sameSet(versions, found.map((r) => r.kiroVersion))) {
      problems.push({ where, message: `names the versions ${JSON.stringify(versions)}, but its rows have ${JSON.stringify([...new Set(found.map((r) => r.kiroVersion))].sort())}` });
    }
    return found;
  };
  for (const d of DECISIONS) {
    const field = profile[d.field];
    if (field !== PENDING) check(`${d.id} ${d.field}`, field.rows, field.versions);
  }
  profile.checkedShapes.forEach((entry, i) => {
    const where = `checkedShapes[${i}]`;
    const found = check(where, entry.rows, entry.versions);
    const key = shapeKey(entry.shape);
    for (const row of found) {
      if (row.area === 'PATH' || row.area === 'CAPMAP') {
        problems.push({ where, message: `cites the row ${row.id}, which has no rules` });
      } else if (!rulesOf((row as EffectRow).rules).some((rule) => shapeKey(shapeOf(rule)) === key)) {
        problems.push({ where, message: `its shape is not the shape of a rule in the row ${row.id}` });
      }
    }
  });
  return problems;
}
