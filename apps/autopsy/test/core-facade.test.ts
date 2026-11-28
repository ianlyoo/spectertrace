import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as core from '@spectertrace/core';
import * as facade from '../src/core';

const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'core.ts'), 'utf8');
const code = source.replace(/^\s*\/\/.*$/gm, '');

const VALUES = ['bundledSamples', 'coalesceChunks', 'createTimeline', 'lineAt', 'loadLog', 'loadSampleText', 'reduceTimeline', 'validateEvents'];
const FORBIDDEN = ['detectFormat', 'parseSessionJsonl', 'parseAcpStream'];

function names(clause: string): string[] {
  return clause
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

describe('core.ts facade', () => {
  it('re-exports exactly the allowed values, all present on built Core', () => {
    expect(Object.keys(facade).sort()).toEqual([...VALUES].sort());
    for (const v of VALUES) {
      expect((core as Record<string, unknown>)[v]).toBeDefined();
      expect((facade as Record<string, unknown>)[v]).toBe((core as Record<string, unknown>)[v]);
    }
  });

  it('exports nothing besides re-exports from Core and omits the excluded names', () => {
    const clauses = [...code.matchAll(/export\s+(type\s+)?\{([^}]*)\}\s*from\s*'([^']+)'/g)];
    expect(clauses.length).toBe(2);
    for (const c of clauses) expect(c[3]).toBe('@spectertrace/core');
    const exported = clauses.flatMap((c) => names(c[2]!));
    expect(new Set(exported).size).toBe(exported.length);
    for (const bad of FORBIDDEN) expect(exported).not.toContain(bad);
    const required = ['Event', 'EventKind', 'Actor', 'Decider', 'DeciderBasis', 'SourcePointer', 'TimelineState', 'TimelineAction', 'TrailEntry', 'DisplayItem', 'LoadedLog', 'LoadFormat', 'Format', 'Rejected', 'Warning', 'RunStatus', 'UnsupportedSchema', 'BundledSample', 'SampleMoment'];
    for (const r of required) expect(exported).toContain(r);
    // No other export forms.
    expect(code.replace(/export\s+(type\s+)?\{[^}]*\}\s*from\s*'[^']+';?/g, '').trim()).toBe('');
  });
});
