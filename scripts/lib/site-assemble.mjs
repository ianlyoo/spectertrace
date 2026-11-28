// Assembles the Pages tree. Takes every path as an argument and reads no globals, so tests can use temporary folders.
import { cp, mkdir, readFile, rm, stat } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';

/** The files that must exist in a complete site (requirement 4.2). References found in the pages are added to these. */
export const REQUIRED = [
  'index.html',
  'site.css',
  'img/autopsy.png',
  'img/wards.png',
  '404.html',
  'autopsy/index.html',
  'wards/index.html',
];

/** Pages whose local references are checked. */
const PAGES = ['index.html', '404.html', 'autopsy/index.html', 'wards/index.html'];

/** Copies the three trees into a fresh `outDir`. Refuses an `outDir` that is not named `_site`. */
export async function assemble({ siteDir, autopsyDist, wardsDist, outDir }) {
  if (basename(resolve(outDir)) !== '_site') throw new Error(`refusing to write to "${outDir}": the folder must be named _site`);
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });
  await cp(siteDir, outDir, { recursive: true });
  await cp(autopsyDist, join(outDir, 'autopsy'), { recursive: true });
  await cp(wardsDist, join(outDir, 'wards'), { recursive: true });
}

/** The local `src` and `href` values of an HTML text: no remote URL, no fragment, no mailto, no absolute path. Query and fragment are cut. */
export function referencedFiles(html) {
  const out = [];
  for (const m of html.matchAll(/\b(?:src|href)\s*=\s*"([^"]*)"/gi)) {
    const value = m[1].trim();
    if (value === '' || value.startsWith('#') || value.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(value)) continue;
    out.push(value.split(/[?#]/)[0]);
  }
  return out;
}

async function exists(file) {
  try {
    return (await stat(file)).isFile();
  } catch {
    return false;
  }
}

/** Returns the sorted list of files (relative to `outDir`, with "/") that are required or referenced and missing. */
export async function verify(outDir) {
  const root = resolve(outDir);
  const missing = new Set();
  const wanted = new Set(REQUIRED);
  for (const page of PAGES) {
    let html;
    try {
      html = await readFile(join(root, page), 'utf8');
    } catch {
      continue; // reported through REQUIRED
    }
    for (const ref of referencedFiles(html)) {
      const target = resolve(root, dirname(page), ref.endsWith('/') ? `${ref}index.html` : ref);
      const rel = relative(root, target).split(sep).join('/');
      if (rel.startsWith('..')) missing.add(`${ref} (outside the site, from ${page})`);
      else wanted.add(rel);
    }
  }
  for (const rel of wanted) if (!(await exists(join(root, rel)))) missing.add(rel);
  return [...missing].sort();
}
