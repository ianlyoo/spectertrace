// The Conformance table: row types, a structural validator and the `cite` helper. Private to tests (design 8).
//
// A row records what Kiro itself did when a rule was run, and nothing else: a hypothesis is not a row. The table is the
// oracle for the evaluator (a later test replays every row) and the source of every value in the conformance profile.

import { readFileSync } from 'node:fs';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export type Effect = 'allow' | 'ask' | 'deny' | 'evaluate';
export type ToolNameSource = 'ide-tool-name' | 'ide-action-type' | 'ide-tool-id' | 'acp-title';

export const AREAS = ['EFFECT', 'PRECEDENCE', 'SCOPE', 'NOMATCH', 'GLOB', 'PATH', 'HEADLESS', 'CAPMAP', 'SHELL', 'FILE'] as const;
export type Area = (typeof AREAS)[number];
export type Method = 'probe' | 'session-consent' | 'vendor-doc';
export type Surface = 'ide' | 'cli';

// Where the evidence file is. `gate-samples` and `gate-probes`: recorded, but not in this repository yet (they enter
// through the sanitizer and the scan). `evidence-folder`: under conformance/evidence/.
export interface Evidence {
  file: string;
  location: 'gate-samples' | 'gate-probes' | 'evidence-folder';
  // 0-based line indexes of the records that show the observation (the same numbering as an ACP source pointer).
  // Empty for a document.
  positions: number[];
}

export interface RowBase {
  id: string;
  area: Area;
  surface: Surface;
  kiroVersion: string;
  recordedOn: string;
  method: Method;
  evidence: Evidence;
  notes: string | null;
}

// A rule as it was written to the permissions file. `match: null` means the field was absent, which is an
// observation in itself (a rule with no match applied to every path tried). `match: []` is an empty list, which is a
// different file text (CT-FILE rows).
export interface RuleSpec {
  scope: string;
  capability: string;
  match: string[] | null;
  exclude: string[];
  effect: Effect;
}

// The permission request Kiro raised, as recorded. Fields are null when the record does not show them.
export interface PermissionRequestObs {
  capability: string | null;
  resource: string | null;
  askType: string | null;
  matchedRule: Record<string, unknown> | null;
  scope: string | null;
}

export type Resolution = 'none' | 'cancelled' | 'selected-accept' | 'selected-reject';
export type CallOutcome = 'ran' | 'ran-and-failed' | 'did-not-run-unanswered' | 'did-not-run-rejected' | 'did-not-run-denied';

// What happened. `effect` is derived from the facts: `allow` when no permission request was raised and the call ran;
// `ask` when one was raised; `deny` when the call was denied with no request; `refused-to-parse` when Kiro refused a
// shell command it could not parse; `file-refused` when Kiro could not use the permissions file and denied the call
// (every call, whatever it was: FILE rows).
export interface Observed {
  effect: Effect | 'refused-to-parse' | 'file-refused';
  permissionRequest: PermissionRequestObs | null;
  resolution: Resolution;
  callOutcome: CallOutcome;
  message: string | null;
}

export interface EffectRow extends RowBase {
  area: 'EFFECT' | 'PRECEDENCE' | 'SCOPE' | 'NOMATCH' | 'HEADLESS' | 'SHELL' | 'FILE';
  mode: 'interactive' | 'headless';
  // The text of the permissions file, when the row is about the file itself: a string is the exact text, `null` says that
  // there was no file at all. Absent: the file holds exactly `rules`.
  file?: string | null;
  // The rules that the file held and that Kiro could read. Not empty unless `file` is given.
  rules: RuleSpec[];
  request: {
    capability: string;
    path: string | null;
    command: string | null;
    workspaceRoot: string | null;
    tool: { name: string; nameSource: ToolNameSource } | null;
  };
  observed: Observed;
}

// A path as given to a tool, the path that Kiro named it, and which patterns matched it. GLOB rows are about the patterns
// (the pattern list is what the permission request echoed, or every pattern of the file when no rule matched), PATH rows
// about the path.
export interface PathRow extends RowBase {
  area: 'PATH' | 'GLOB';
  input: string;
  context: { workspaceRoot: string | null; cwd: string | null };
  observedNormalized: string | null;
  // Whether Kiro treated the path as inside the workspace (the consent block names the workspace among its scopes and holds
  // the workspace root), when the record shows it. Absent: not recorded.
  observedInside?: boolean | null;
  matchesPatterns: { pattern: string; matched: boolean }[];
}

export interface CapMapRow extends RowBase {
  area: 'CAPMAP';
  nameSource: ToolNameSource;
  toolName: string;
  capability: string;
  argumentKey: string | null;
}

export type ConformanceRow = EffectRow | PathRow | CapMapRow;

export interface Unverified {
  nameSource: ToolNameSource;
  toolName: string;
  reason: string;
}

export interface ConformanceTable {
  schema: 1;
  recording: { recordedOn: string; surfaces: string[]; placeholders: string; workspaceFile: string; evidenceNote: string };
  rows: ConformanceRow[];
  unverified: Unverified[];
}

// --- loading ---

const here = fileURLToPath(new URL('.', import.meta.url));
export const CONFORMANCE_DIR = join(here, '..', '..', 'conformance');

export function loadTable(): ConformanceTable {
  return JSON.parse(readFileSync(join(CONFORMANCE_DIR, 'table.json'), 'utf8')) as ConformanceTable;
}

// Names a Conformance row in a test title (5.15): `cite('CT-GLOB-004')` gives `[CT-GLOB-004]`. It does not check that
// the row exists; the profile-citation test does.
export function cite(...ids: string[]): string {
  return ids.map((id) => `[${id}]`).join(' ');
}

// --- validation ---

export interface TableProblem {
  row: string | null;
  field: string;
  message: string;
}

const EFFECTS: readonly string[] = ['allow', 'ask', 'deny', 'evaluate'];
const OBSERVED_EFFECTS: readonly string[] = [...EFFECTS, 'refused-to-parse', 'file-refused'];
const NAME_SOURCES: readonly string[] = ['ide-tool-name', 'ide-action-type', 'ide-tool-id', 'acp-title'];
const METHODS: readonly string[] = ['probe', 'session-consent', 'vendor-doc'];
const RESOLUTIONS: readonly string[] = ['none', 'cancelled', 'selected-accept', 'selected-reject'];
const OUTCOMES: readonly string[] = ['ran', 'ran-and-failed', 'did-not-run-unanswered', 'did-not-run-rejected', 'did-not-run-denied'];
const ID_PATTERN = /^CT-([A-Z]+)-(\d{3})$/;
// A path in a row is a placeholder path (<WORKSPACE>/..., <GATE>/...) or relative. Never a real absolute path.
const SAFE_PATH = /^(?:<[A-Z]+>(?:\/|$)|[^/\\<:~]|\.|~\/[A-Za-z0-9._-])/;
const FILE_NAME = /^[A-Za-z0-9._-]+$/;
// No drive letters, no backslashes, no leading ~ other than a home-relative path (`~/name`, which names no user).
const isSafePath = (p: string): boolean => SAFE_PATH.test(p) && !/^[A-Za-z]:/.test(p) && !p.includes('\\');

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isStrArray = (v: unknown): v is string[] => Array.isArray(v) && v.every(isStr);

export function validateTable(table: unknown, options: { evidenceDir?: string } = {}): TableProblem[] {
  const problems: TableProblem[] = [];
  const add = (row: string | null, field: string, message: string): void => {
    problems.push({ row, field, message });
  };
  if (!isRec(table)) return [{ row: null, field: '(table)', message: 'the table is not an object' }];
  if (table['schema'] !== 1) add(null, 'schema', 'schema must be 1');
  if (!Array.isArray(table['rows'])) return [...problems, { row: null, field: 'rows', message: 'rows must be an array' }];
  if (!Array.isArray(table['unverified'])) add(null, 'unverified', 'unverified must be an array');

  const seen = new Set<string>();
  for (const [index, raw] of (table['rows'] as unknown[]).entries()) {
    if (!isRec(raw)) {
      add(null, `rows[${index}]`, 'a row is not an object');
      continue;
    }
    const id = isStr(raw['id']) ? raw['id'] : null;
    const at = (field: string, message: string): void => add(id ?? `rows[${index}]`, field, message);
    checkBase(raw, id, at, seen, options.evidenceDir);
    if (raw['area'] === 'PATH' || raw['area'] === 'GLOB') checkPathRow(raw, at);
    else if (raw['area'] === 'CAPMAP') checkCapRow(raw, at);
    else checkEffectRow(raw, at);
  }

  // Tools named as unverified must not also have a capability row.
  const mapped = new Set((table['rows'] as unknown[]).filter((r): r is Rec => isRec(r) && r['area'] === 'CAPMAP').map((r) => JSON.stringify([r['nameSource'], r['toolName']])));
  for (const u of Array.isArray(table['unverified']) ? (table['unverified'] as unknown[]) : []) {
    if (!isRec(u) || !NAME_SOURCES.includes(String(u['nameSource'])) || !isStr(u['toolName']) || !isStr(u['reason']) || u['reason'] === '') {
      add(null, 'unverified', 'an unverified entry needs a nameSource, a toolName and a reason');
    } else if (mapped.has(JSON.stringify([u['nameSource'], u['toolName']]))) {
      add(null, 'unverified', `${String(u['toolName'])} is both unverified and mapped`);
    }
  }
  return problems;
}

type At = (field: string, message: string) => void;

function checkBase(row: Rec, id: string | null, at: At, seen: Set<string>, evidenceDir: string | undefined): void {
  const m = id === null ? null : ID_PATTERN.exec(id);
  if (id === null || m === null) at('id', 'id must look like CT-AREA-001');
  else {
    if (seen.has(id)) at('id', 'duplicate id');
    seen.add(id);
    if (m[1] !== row['area']) at('id', 'the area in the id must equal the area');
  }
  if (!AREAS.includes(row['area'] as Area)) at('area', 'unknown area');
  if (row['surface'] !== 'ide' && row['surface'] !== 'cli') at('surface', 'surface must be ide or cli');
  if (!isStr(row['kiroVersion']) || row['kiroVersion'] === '') at('kiroVersion', 'kiroVersion is required');
  if (!isStr(row['recordedOn']) || !/^\d{4}-\d{2}-\d{2}$/.test(row['recordedOn'])) at('recordedOn', 'recordedOn must be an ISO date');
  if (!METHODS.includes(String(row['method']))) at('method', 'unknown method');
  if (row['method'] === 'vendor-doc' && row['area'] !== 'CAPMAP') at('method', 'a vendor document is allowed only for capability map rows: other rows record observed behaviour');
  if (!(row['notes'] === null || isStr(row['notes']))) at('notes', 'notes must be a string or null');

  const ev = row['evidence'];
  if (!isRec(ev)) {
    at('evidence', 'every row needs evidence');
    return;
  }
  if (!isStr(ev['file']) || !FILE_NAME.test(ev['file'])) at('evidence.file', 'file must be a bare file name');
  if (ev['location'] !== 'gate-samples' && ev['location'] !== 'gate-probes' && ev['location'] !== 'evidence-folder') at('evidence.location', 'location must be gate-samples, gate-probes or evidence-folder');
  const positions = ev['positions'];
  if (!Array.isArray(positions) || !positions.every((p) => Number.isSafeInteger(p) && (p as number) >= 0)) at('evidence.positions', 'positions must be non-negative integers');
  else if (positions.some((p, i) => i > 0 && (p as number) <= (positions[i - 1] as number))) at('evidence.positions', 'positions must be strictly ascending');
  else if (row['method'] !== 'vendor-doc' && positions.length === 0) at('evidence.positions', 'an observation must name the records that show it');
  if (ev['location'] === 'evidence-folder' && isStr(ev['file'])) {
    if (evidenceDir === undefined || !existsSync(join(evidenceDir, ev['file']))) at('evidence.file', 'the evidence file is not in the evidence folder');
  }
}

function checkRules(rules: unknown, hasFile: boolean, at: At): void {
  if (!Array.isArray(rules) || (rules.length === 0 && !hasFile)) {
    at('rules', 'rules must be a non-empty array (or empty when the row gives the text of the file)');
    return;
  }
  rules.forEach((r, i) => {
    if (!isRec(r) || !isStr(r['scope']) || !isStr(r['capability']) || !EFFECTS.includes(String(r['effect'])) || !isStrArray(r['exclude']) || !(r['match'] === null || isStrArray(r['match']))) {
      at(`rules[${i}]`, 'a rule needs scope, capability, effect, exclude (array) and match (an array, or null when absent)');
    }
  });
}

function checkEffectRow(row: Rec, at: At): void {
  if (row['mode'] !== 'interactive' && row['mode'] !== 'headless') at('mode', 'mode must be interactive or headless');
  const file = row['file'];
  if (file !== undefined && file !== null && !isStr(file)) at('file', 'file must be the text of the permissions file, or null for no file');
  if (isStr(file) && !isSafeFileText(file)) at('file', 'the file text holds a shape that the scan reports');
  checkRules(row['rules'], file !== undefined, at);
  if (row['area'] === 'FILE' && file === undefined) at('file', 'a FILE row gives the text of the permissions file');
  const req = row['request'];
  if (!isRec(req) || !isStr(req['capability'])) at('request', 'request needs a capability');
  else {
    const fs = req['capability'] === 'fs_read' || req['capability'] === 'fs_write';
    for (const key of ['path', 'command'] as const) {
      const v = req[key];
      if (!(v === null || isStr(v))) at(`request.${key}`, `${key} must be a string or null`);
      else if (key === 'path' && v !== null && !isSafePath(v)) at('request.path', 'a path must be relative or start with a placeholder such as <WORKSPACE>');
    }
    if (fs && !isStr(req['path'])) at('request.path', 'a filesystem request needs a path');
    if (req['capability'] === 'shell' && !isStr(req['command'])) at('request.command', 'a shell request needs a command');
    const root = req['workspaceRoot'];
    if (!(root === null || (isStr(root) && /^<[A-Z]+>/.test(root)))) at('request.workspaceRoot', 'workspaceRoot must be null or a placeholder');
    const tool = req['tool'];
    if (!(tool === null || (isRec(tool) && isStr(tool['name']) && NAME_SOURCES.includes(String(tool['nameSource']))))) at('request.tool', 'tool must be null or { name, nameSource }');
  }
  const o = row['observed'];
  if (!isRec(o)) {
    at('observed', 'observed is required');
    return;
  }
  const effect = String(o['effect']);
  const pr = o['permissionRequest'];
  if (!OBSERVED_EFFECTS.includes(effect)) at('observed.effect', 'unknown effect');
  if (!RESOLUTIONS.includes(String(o['resolution']))) at('observed.resolution', 'unknown resolution');
  if (!OUTCOMES.includes(String(o['callOutcome']))) at('observed.callOutcome', 'unknown callOutcome');
  if (!(o['message'] === null || isStr(o['message']))) at('observed.message', 'message must be a string or null');
  if (!(pr === null || (isRec(pr) && ['capability', 'resource', 'askType', 'scope'].every((k) => pr[k] === null || isStr(pr[k])) && (pr['matchedRule'] === null || isRec(pr['matchedRule']))))) {
    at('observed.permissionRequest', 'a permission request needs capability, resource, askType, scope (strings or null) and matchedRule (object or null)');
  }
  // The facts must agree with the effect that was derived from them.
  const ran = o['callOutcome'] === 'ran' || o['callOutcome'] === 'ran-and-failed';
  const mode = row['mode'];
  if (effect === 'allow' && !(pr === null && o['resolution'] === 'none' && ran)) at('observed', 'allow means no permission request, no resolution, and the call ran');
  if (effect === 'ask') {
    if (pr === null) at('observed', 'ask means a permission request was raised');
    if (mode === 'headless' && !(o['resolution'] === 'cancelled' && o['callOutcome'] === 'did-not-run-unanswered')) at('observed', 'a headless ask is cancelled and the call does not run because nobody could answer');
    if (mode === 'interactive' && o['resolution'] === 'selected-accept' && !ran) at('observed', 'an accepted request lets the call run');
    if (mode === 'interactive' && o['resolution'] === 'selected-reject' && o['callOutcome'] !== 'did-not-run-rejected') at('observed', 'a rejected request means the call did not run because it was rejected');
    if (mode === 'interactive' && (o['resolution'] === 'none' || o['resolution'] === 'cancelled')) at('observed', 'an interactive ask is answered by selecting an option');
  }
  if ((effect === 'deny' || effect === 'refused-to-parse' || effect === 'file-refused') && !(pr === null && o['resolution'] === 'none' && o['callOutcome'] === 'did-not-run-denied')) at('observed', 'a denial means no permission request and the call did not run because it was denied');
  if (effect === 'refused-to-parse' && !(isRec(req) && req['capability'] === 'shell')) at('observed.effect', 'only a shell request can be refused to parse');
  if (effect === 'file-refused' && !(row['area'] === 'FILE' && isStr(file) && isStr(o['message']))) at('observed.effect', 'a refused file is a FILE row with the text of the file and the message that Kiro gave');
  if (o['resolution'] === 'cancelled' && mode !== 'headless') at('observed.resolution', 'a request is cancelled only in headless mode');
  if (o['callOutcome'] === 'did-not-run-unanswered' && o['resolution'] !== 'cancelled') at('observed.callOutcome', 'did-not-run-unanswered goes with a cancelled request');
}

// The text of a permissions file in a row must not hold a shape that the scan reports (it is checked by the repository scan
// too; this keeps the message of the failure close to the row).
const isSafeFileText = (text: string): boolean => !/\/(?:Users|home|Volumes)\//.test(text);

function checkPathRow(row: Rec, at: At): void {
  const inside = row['observedInside'];
  if (!(inside === undefined || inside === null || typeof inside === 'boolean')) at('observedInside', 'observedInside must be a boolean, null or absent');
  if (!isStr(row['input']) || !isSafePath(row['input'])) at('input', 'input must be a relative path or start with a placeholder');
  const c = row['context'];
  if (!isRec(c) || !(c['workspaceRoot'] === null || isStr(c['workspaceRoot'])) || !(c['cwd'] === null || isStr(c['cwd']))) at('context', 'context needs workspaceRoot and cwd (strings or null)');
  if (!(row['observedNormalized'] === null || (isStr(row['observedNormalized']) && isSafePath(row['observedNormalized'])))) at('observedNormalized', 'must be null or a safe path');
  const m = row['matchesPatterns'];
  if (!Array.isArray(m) || !m.every((x) => isRec(x) && isStr(x['pattern']) && typeof x['matched'] === 'boolean')) at('matchesPatterns', 'matchesPatterns must list { pattern, matched }');
}

function checkCapRow(row: Rec, at: At): void {
  if (!NAME_SOURCES.includes(String(row['nameSource']))) at('nameSource', 'unknown nameSource');
  if (!isStr(row['toolName']) || row['toolName'] === '') at('toolName', 'toolName is required');
  if (!isStr(row['capability']) || row['capability'] === '') at('capability', 'capability is required (a tool with no established capability is listed under unverified)');
  if (!(row['argumentKey'] === null || (isStr(row['argumentKey']) && row['argumentKey'] !== ''))) at('argumentKey', 'argumentKey must be null or a key name');
}
