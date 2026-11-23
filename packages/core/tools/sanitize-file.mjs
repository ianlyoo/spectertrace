#!/usr/bin/env node
// Maintainer tool: sanitize one session or stream file (design 11.3, requirements 7.1, 7.8, 7.10).
//
//   node tools/sanitize-file.mjs <input> <output> [--root <workspace root>]...
//
// It reads <input>, writes the sanitized text to <output>, and prints numbers: the version of the package and the report
// of counts. It never prints a value from the input, a root, or either path. It has no default path. It will not
// overwrite a file: an existing <output> is refused and left as it is. The result still has to be read by a person before
// it goes into the repository (fixtures/README.md). Exit codes: 0 done, 1 refused or failed, 2 usage.
//
// It imports the built package (`npm run build` in packages/core, which `npm test` does first).

import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const MAX_BYTES = 200 * 1024 * 1024;

const USAGE = 'usage: node tools/sanitize-file.mjs <input> <output> [--root <workspace root>]...';

function fail(code, message) {
  process.stderr.write(`${message}\n`);
  process.exit(code);
}

function parseArgs(argv) {
  const paths = [];
  const roots = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--root') {
      const value = argv[i + 1];
      if (value === undefined || value === '' || value.startsWith('--')) return null;
      roots.push(value);
      i++;
    } else if (arg.startsWith('--')) {
      return null;
    } else {
      paths.push(arg);
    }
  }
  return paths.length === 2 ? { input: paths[0], output: paths[1], roots } : null;
}

const args = parseArgs(process.argv.slice(2));
if (args === null) fail(2, USAGE);

const input = resolve(args.input);
const output = resolve(args.output);
if (input === output) fail(1, 'the input and the output are the same file');

const entry = new URL('../dist/index.js', import.meta.url);
if (!existsSync(entry)) fail(1, 'the package is not built: run npm run build in packages/core');
const { sanitize } = await import(pathToFileURL(entry.pathname).href);

let stats;
try {
  stats = statSync(input);
} catch {
  fail(1, 'the input cannot be read');
}
if (!stats.isFile()) fail(1, 'the input is not a file');
if (stats.size > MAX_BYTES) fail(1, 'the input is too large');
if (existsSync(output)) fail(1, 'the output already exists: it will not be overwritten');

let text;
try {
  text = readFileSync(input, 'utf8');
} catch {
  fail(1, 'the input cannot be read');
}

const result = sanitize(text, { knownRoots: args.roots });

try {
  // `wx`: fail if the file exists, even if it appeared after the check above.
  writeFileSync(output, result.text, { flag: 'wx' });
} catch (error) {
  fail(1, error && error.code === 'EEXIST' ? 'the output already exists: it will not be overwritten' : 'the output cannot be written');
}

const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
process.stdout.write(`${JSON.stringify({ sanitizedWith: version, report: result.report }, null, 2)}\n`);
