import { describe, expect, it } from 'vitest';
import { CODE_EXTENSIONS, listFiles, readText, stripComments } from './tree';

const ADAPTERS = ['parseSessionJsonl', 'parseAcpStream', 'detectFormat', 'lineAt', 'coalesceChunks'] as const;
export const LOAD_FILE = 'src/load/start.ts';

// Adapter names used in code, and a call of `loadLog` outside the one file that may make it (1.4).
export function findLoaderUse(file: string, source: string): string[] {
  const code = stripComments(source);
  const found: string[] = ADAPTERS.filter((name) => new RegExp(`\\b${name}\\b`).test(code));
  if (/\bloadLog\s*\(/.test(code) && file !== LOAD_FILE) found.push('loadLog call');
  return found;
}

describe('[1.4] Wards has no loader', () => {
  it('[1.4] adapter use and a stray loadLog call fail', () => {
    expect(findLoaderUse('src/a.ts', 'parseAcpStream(t, l)')).toEqual(['parseAcpStream']);
    expect(findLoaderUse('src/a.ts', 'const f = detectFormat(t); lineAt(a, 1); coalesceChunks(e);').sort()).toEqual(['coalesceChunks', 'detectFormat', 'lineAt']);
    expect(findLoaderUse('src/a.ts', 'loadLog(t, l)')).toEqual(['loadLog call']);
  });

  it('[1.4] loadLog is allowed in src/load/start.ts, and re-exporting it is not a call', () => {
    expect(findLoaderUse(LOAD_FILE, 'loadLog(t, l)')).toEqual([]);
    expect(findLoaderUse('src/core.ts', 'export { loadLog } from "@spectertrace/core";')).toEqual([]);
    expect(findLoaderUse('src/a.ts', '// parseSessionJsonl is Core\'s\nconst a = 1;')).toEqual([]);
  });

  it('[1.4] the real src/ passes (also while src/load/start.ts is absent)', () => {
    const files = listFiles('src', CODE_EXTENSIONS);
    expect(files.flatMap((f) => findLoaderUse(f, readText(f)).map((p) => `${f}: ${p}`))).toEqual([]);
  });
});
