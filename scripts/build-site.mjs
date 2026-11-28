#!/usr/bin/env node
// Builds both apps, then assembles _site/ (landing page, autopsy/, wards/) and checks that nothing is missing.
// Run from anywhere: npm run build:site [-- --no-build]
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assemble, verify } from './lib/site-assemble.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

if (!process.argv.includes('--no-build')) {
  // The root build runs core first, then both apps, each with its own build script.
  execFileSync('npm', ['run', 'build'], { cwd: ROOT, stdio: 'inherit' });
}

await assemble({
  siteDir: join(ROOT, 'site'),
  autopsyDist: join(ROOT, 'apps', 'autopsy', 'dist'),
  wardsDist: join(ROOT, 'apps', 'wards', 'dist'),
  outDir: join(ROOT, '_site'),
});

const missing = await verify(join(ROOT, '_site'));
if (missing.length > 0) {
  console.error(`build-site: ${missing.length} expected file(s) missing from _site/:`);
  for (const f of missing) console.error(`  ${f}`);
  process.exit(1);
}
console.log('build-site: _site/ is complete');
