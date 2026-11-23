#!/usr/bin/env node
// Dependency-free scan for personal paths, emails and credentials.
// Usage:
//   node scripts/scan.mjs            scan staged files (index content)
//   node scripts/scan.mjs --all      scan tracked and untracked, non-ignored files
//   node scripts/scan.mjs <paths>    scan the given files or directories
// Prints file:line and the rule name. It never prints the matched value.

import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'coverage']);
const MAX_BYTES = 2 * 1024 * 1024;

// A name segment that holds a placeholder character (<name>, $USER, {user}, *) is not a real name.
const NAME = String.raw`[^/\\\s<$\{*"'` + '`' + String.raw`]+`;

const RULES = [
  { id: 'home-path-macos', re: new RegExp(String.raw`/Users/${NAME}/`) },
  { id: 'home-path-linux', re: new RegExp(String.raw`/home/${NAME}/`) },
  // One or two backslashes per separator: plain paths and paths inside JSON strings.
  { id: 'home-path-windows', re: new RegExp(String.raw`[A-Za-z]:\\{1,2}Users\\{1,2}${NAME}\\{1,2}`) },
  // Mounted volumes hold project checkouts and carry machine-specific names.
  { id: 'mounted-volume-path', re: new RegExp(String.raw`/Volumes/${NAME}/`) },
  {
    id: 'email',
    re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/,
    allow: (m) => /@users\.noreply\.github\.com$/i.test(m),
  },
  { id: 'aws-access-key-id', re: /\b(?:AKIA|ASIA|AGPA|AIDA|AROA|ANPA|ANVA|AIPA)[A-Z0-9]{16}\b/ },
  { id: 'github-token', re: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})\b/ },
  { id: 'sk-key', re: /\bsk-[A-Za-z0-9_-]{20,}/ },
  { id: 'private-key-block', re: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/ },
  {
    id: 'high-entropy-secret',
    re: /(?:key|token|secret)\w*["']?\s*[:=]\s*["']?([A-Za-z0-9+/_=-]{32,})/i,
    capture: 1,
    test: (v) => entropy(v) >= 3.5,
  },
  {
    id: 'aws-account-id',
    re: /\b(?:aws|account)\b[^\n]{0,40}(?<!\d)\d{12}(?!\d)|(?<!\d)\d{12}(?!\d)[^\n]{0,40}\b(?:aws|account)\b/i,
  },
];

function entropy(s) {
  const counts = new Map();
  for (const c of s) counts.set(c, (counts.get(c) ?? 0) + 1);
  let h = 0;
  for (const n of counts.values()) {
    const p = n / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

function git(args) {
  return execFileSync('git', args, { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 });
}

function splitNul(buf) {
  return buf.toString('utf8').split('\0').filter(Boolean);
}

function walk(path, out) {
  const st = statSync(path, { throwIfNoEntry: false });
  if (!st) {
    console.error(`scan: path not found: ${path}`);
    process.exitCode = 2;
    return;
  }
  if (st.isDirectory()) {
    for (const name of readdirSync(path)) {
      if (!SKIP_DIRS.has(name)) walk(join(path, name), out);
    }
  } else {
    out.push(path);
  }
}

function skipPath(p) {
  return p.split('/').some((part) => SKIP_DIRS.has(part));
}

// Returns [{ path, read: () => Buffer }]
function collect(args) {
  if (args.includes('--all')) {
    const files = splitNul(git(['ls-files', '-z', '--cached', '--others', '--exclude-standard']));
    return files.filter((p) => !skipPath(p)).map((p) => ({ path: p, read: () => readFileSync(p) }));
  }
  if (args.length > 0) {
    const files = [];
    for (const a of args) walk(a, files);
    return files.map((p) => ({ path: p, read: () => readFileSync(p) }));
  }
  const staged = splitNul(git(['diff', '--cached', '--name-only', '-z', '--diff-filter=ACMR']));
  return staged
    .filter((p) => !skipPath(p))
    .map((p) => ({ path: p, read: () => git(['show', `:${p}`]) }));
}

function scanText(text) {
  const hits = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    for (const rule of RULES) {
      const m = rule.re.exec(line);
      if (!m) continue;
      if (rule.allow && rule.allow(m[0])) continue;
      if (rule.test && !rule.test(m[rule.capture ?? 0])) continue;
      hits.push({ line: i + 1, rule: rule.id });
    }
  });
  return hits;
}

const args = process.argv.slice(2);
let files;
try {
  files = collect(args);
} catch (err) {
  console.error(`scan: could not list files (${err.code ?? err.message})`);
  process.exit(2);
}

let findings = 0;
for (const f of files) {
  let buf;
  try {
    buf = f.read();
  } catch {
    continue;
  }
  if (buf.length > MAX_BYTES || buf.includes(0)) continue;
  for (const h of scanText(buf.toString('utf8'))) {
    console.log(`${f.path}:${h.line}: ${h.rule}`);
    findings++;
  }
}

if (findings > 0) {
  console.error(`scan: ${findings} finding(s). Matched values are not printed. Remove or sanitize them.`);
  process.exit(1);
}
console.log(`scan: clean (${files.length} file(s) checked)`);
