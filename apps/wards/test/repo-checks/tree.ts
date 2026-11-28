// Reads the app's source tree as text for the repository checks (design 9).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

// Vitest runs with the app directory as the working directory.
export const APP_ROOT = resolve(process.cwd());

export function listFiles(dir: string, extensions: readonly string[]): string[] {
  const start = join(APP_ROOT, dir);
  const out: string[] = [];
  const walk = (current: string): void => {
    let names: string[];
    try {
      names = readdirSync(current);
    } catch {
      return;
    }
    for (const name of names.sort()) {
      const full = join(current, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (extensions.some((e) => name.endsWith(e))) out.push(relative(APP_ROOT, full).split('\\').join('/'));
    }
  };
  walk(start);
  return out;
}

export const readText = (file: string): string => readFileSync(join(APP_ROOT, file), 'utf8');

export const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.css', '.html'] as const;
export const CODE_EXTENSIONS = ['.ts', '.tsx'] as const;

// Removes line and block comments, so that a check on words does not fire on prose. Strings are kept.
export function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
}
