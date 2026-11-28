#!/usr/bin/env node
// Developer tool: check a permissions.yaml change against one recorded run (design 16.2, requirements 14.1 to 14.10).
//
//   node packages/core/tools/compare.mjs <log> --a <rules-a.yaml> [--b <rules-b.yaml>] [--headless] [--root <workspace root>] [--json]
//   node packages/core/tools/compare.mjs --sample <id> --a <rules-a.yaml> [--b <rules-b.yaml>] ...
//
// It reads the log (the content decides the format), takes the recorded requests, evaluates each under rule set A and,
// when given, rule set B, and prints a table, the divergence point and the summary sentence. With only --a it shows A
// against what the log recorded. --json prints the same report as JSON. It makes no network call, has no default path and
// prints only what it was asked for: the table, the summary, Kiro's refusal reason for a refused file, and counts. It never
// prints a raw record, a rule file's text or a path of its arguments.
//
// Exit codes: 0 no difference (or no B), 3 A and B differ, 1 a file could not be read or a rule file is refused or invalid,
// 2 usage.
//
// It imports the built package (`npm run build` in packages/core, which `npm test` does first).

import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_LOG_BYTES = 200 * 1024 * 1024;

const USAGE =
  'usage: node packages/core/tools/compare.mjs <log> --a <rules-a.yaml> [--b <rules-b.yaml>] [--headless] [--root <workspace root>] [--json]\n' +
  '       node packages/core/tools/compare.mjs --sample <id> --a <rules-a.yaml> [--b <rules-b.yaml>] [--headless] [--root <workspace root>] [--json]';

function fail(code, message) {
  process.stderr.write(`${message}\n`);
  process.exit(code);
}

// Control characters of a text that came from a file (a refusal message can quote it).
const clean = (text) => String(text).replace(/[\u0000-\u001f\u007f-\u009f]/g, '?');

const VALUE_OPTIONS = new Set(['--a', '--b', '--root', '--sample']);
const FLAG_OPTIONS = new Set(['--headless', '--json']);

// Strict: null for anything unexpected (an unknown option, a repeated option, a missing value, the wrong positionals).
function parseArgs(argv) {
  const values = new Map();
  const flags = new Set();
  const positionals = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (VALUE_OPTIONS.has(arg)) {
      const value = argv[i + 1];
      if (values.has(arg) || value === undefined || value === '' || value.startsWith('--')) return null;
      values.set(arg, value);
      i++;
    } else if (FLAG_OPTIONS.has(arg)) {
      if (flags.has(arg)) return null;
      flags.add(arg);
    } else if (arg.startsWith('--')) {
      return null;
    } else {
      positionals.push(arg);
    }
  }
  if (positionals.length > 1 || !values.has('--a')) return null;
  // A log or a sample, one of them.
  if ((positionals.length === 1) === values.has('--sample')) return null;
  return {
    log: positionals[0] ?? null,
    sample: values.get('--sample') ?? null,
    a: values.get('--a'),
    b: values.get('--b') ?? null,
    root: values.get('--root') ?? null,
    headless: flags.has('--headless'),
    json: flags.has('--json'),
  };
}

const args = parseArgs(process.argv.slice(2));
if (args === null) fail(2, USAGE);

const entry = new URL('../dist/index.js', import.meta.url);
if (!existsSync(fileURLToPath(entry))) fail(1, 'the package is not built: run npm run build in packages/core');
const { bundledSamples, compareRun, loadLog, loadSampleText, MAX_PERMISSIONS_TEXT, parsePermissions, refusalReason } = await import(entry.href);

const sample = args.sample === null ? null : bundledSamples.find((s) => s.id === args.sample);
if (args.sample !== null && sample === undefined) fail(2, USAGE);

// A file as text, or a failure that names the role and never the path.
function readFile(path, role, limit) {
  try {
    const stats = statSync(resolve(path));
    if (!stats.isFile()) fail(1, `${role} cannot be read`);
    if (stats.size > limit) fail(1, `${role} is too large`);
    return readFileSync(resolve(path), 'utf8');
  } catch {
    return fail(1, `${role} cannot be read`);
  }
}

// Both rule files are read and parsed before anything is printed, so that every refusal is reported together.
const refusals = [];
function readRules(path, side) {
  const text = readFile(path, `rule set ${side}`, MAX_PERMISSIONS_TEXT * 4);
  const parsed = parsePermissions(text, side);
  const reason = refusalReason(parsed.ruleSet);
  if (reason !== null) refusals.push(`rule set ${side} is refused: ${clean(reason)}`);
  else if (parsed.errors.some((e) => e.code === 'text-too-large')) refusals.push(`rule set ${side} is refused: the text is too large`);
  return parsed.ruleSet;
}
const ruleSetA = readRules(args.a, 'A');
const ruleSetB = args.b === null ? null : readRules(args.b, 'B');
if (refusals.length > 0) fail(1, refusals.join('\n'));

let logText;
let label;
if (sample !== null) {
  logText = await loadSampleText(sample);
  label = sample.fileLabel;
} else {
  logText = readFile(args.log, 'the log', MAX_LOG_BYTES);
  label = basename(args.log);
}
const loaded = loadLog(logText, label);

// --root, else the root of the sample, else the log's own.
const workspaceRoot = args.root !== null ? args.root : sample !== null ? sample.workspaceRoot : undefined;
const mode = args.headless ? 'headless' : 'interactive';
const report = compareRun({ a: ruleSetA, b: ruleSetB, events: loaded.events, mode, ...(workspaceRoot === undefined ? {} : { workspaceRoot }) });

// Lines about the run itself: counts and fixed words only.
const notices = [];
if (loaded.fellBack) notices.push('the format of the log was not recognized: it was read as session JSONL');
if (loaded.rejected.length > 0) notices.push(`${loaded.rejected.length} records of the log were rejected`);
if (report.workspaceRoot === null) notices.push('no workspace root is known: use --root so that absolute paths can be placed in the workspace');
if (report.incomplete.a) notices.push('rule set A has invalid rules or content that Core does not evaluate; its verdicts say so');
if (report.incomplete.b === true) notices.push('rule set B has invalid rules or content that Core does not evaluate; its verdicts say so');

const verdictText = (v) => (v.status === 'effect' ? v.effect : `cannot assess (${v.code})`);
const POINT_TEXT = { differ: 'A and B differ here', unanswered: 'the call does not run here, because nobody could answer' };

function table(rep) {
  const header = rep.hasB ? ['#', 'request', 'A', 'B', ''] : ['#', 'request', 'A', 'recorded'];
  const body = rep.rows.map((row) => {
    const cells = [String(row.number), row.words, verdictText(row.a), row.b === null ? row.recorded : verdictText(row.b)];
    if (rep.hasB) cells.push(row.point === null ? '' : `<- ${POINT_TEXT[row.point]}`);
    return cells;
  });
  const widths = header.map((h, i) => Math.max(Array.from(h).length, ...body.map((cells) => Array.from(cells[i]).length)));
  const line = (cells) =>
    cells
      .map((cell, i) => (i === cells.length - 1 ? cell : cell + ' '.repeat(widths[i] - Array.from(cell).length)))
      .join('  ')
      .trimEnd();
  return [line(header), ...body.map(line)];
}

if (args.json) {
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  for (const notice of notices) process.stderr.write(`${notice}\n`);
} else {
  const out = [`mode: ${report.mode}`];
  if (report.rows.length > 0) out.push(...table(report));
  out.push('', report.summary.headline);
  if (report.summary.detail !== '') out.push(report.summary.detail);
  if (report.summary.reasons !== '') out.push(`not comparable, by reason: ${report.summary.reasons}`);
  out.push(...notices);
  process.stdout.write(`${out.join('\n')}\n`);
}
process.exitCode = report.firstDifference === null ? 0 : 3;
