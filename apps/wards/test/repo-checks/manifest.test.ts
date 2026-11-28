import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bundledSamples, loadLog } from '../../src/core';
import type { BundledSample } from '../../src/core';
import manifest from '../../fixtures/incident-rules.json';
import { APP_ROOT, listFiles, readText } from './tree';

const ALLOWED_LABELS: readonly string[] = ['synthetic', 'sanitized'];

interface IncidentManifest {
  readonly sampleId: string;
  readonly rulesA: string;
  readonly rulesB: string;
  readonly readmeToolCallId: string;
}

// The problems of Wards' own Incident manifest against Core's samples (10.3).
export function checkIncidentManifest(m: IncidentManifest, samples: readonly Pick<BundledSample, 'id' | 'label' | 'text' | 'fileLabel'>[], fileExists: (name: string) => boolean): string[] {
  const problems: string[] = [];
  const sample = samples.find((s) => s.id === m.sampleId);
  if (sample === undefined) return [`sample id "${m.sampleId}" is not in Core's samples`];
  if (!ALLOWED_LABELS.includes(sample.label)) problems.push(`label "${sample.label}" is not allowed`);
  const calls = loadLog(sample.text, sample.fileLabel).events.flatMap((e) => (e.kind === 'tool_call' ? [e.data.toolCallId] : []));
  if (!calls.includes(m.readmeToolCallId)) problems.push(`readmeToolCallId "${m.readmeToolCallId}" is not a tool call of the sample`);
  for (const name of [m.rulesA, m.rulesB]) if (!fileExists(name)) problems.push(`rule file "${name}" does not exist`);
  return problems;
}

// Files that hold the Incident's name or content (10.7): a path that names the sample, or a line of its text.
export function findIncidentCopies(files: readonly { readonly path: string; readonly text: string }[], sample: Pick<BundledSample, 'id' | 'fileLabel' | 'text'>): string[] {
  const lines = sample.text.split('\n').filter((l) => l.length >= 60);
  return files.flatMap((f) => {
    if (f.path.includes(sample.id) || f.path.includes(sample.fileLabel)) return [`${f.path}: named like the Incident`];
    if (f.text.includes(sample.fileLabel)) return [`${f.path}: names the Incident's file`];
    return lines.some((l) => f.text.includes(l)) ? [`${f.path}: holds a line of the Incident`] : [];
  });
}

// Golf fixtures need a manifest entry labelled `synthetic` and `hazard`, and no other label (10.3, 14.1).
export function checkGolfManifest(fixtureFiles: readonly string[], entries: readonly { readonly file: string; readonly labels?: readonly string[] }[]): string[] {
  return fixtureFiles.flatMap((f) => {
    const entry = entries.find((e) => e.file === f);
    if (entry === undefined) return [`${f}: no manifest entry`];
    const labels = entry.labels ?? [];
    const problems = labels.filter((l) => l !== 'synthetic' && l !== 'hazard').map((l) => `${f}: label "${l}" is not allowed`);
    for (const needed of ['synthetic', 'hazard']) if (!labels.includes(needed)) problems.push(`${f}: label "${needed}" is missing`);
    return problems;
  });
}

const real = bundledSamples.find((s) => s.id === manifest.sampleId) as BundledSample;
const fileExists = (name: string): boolean => existsSync(join(APP_ROOT, 'fixtures', name));

describe('[10.3, 10.7] the Incident exists once, in Core', () => {
  it('[10.3] the real manifest names a sample Core ships, a tool call it holds and rule files that exist', () => {
    expect(checkIncidentManifest(manifest, bundledSamples, fileExists)).toEqual([]);
    expect(real.label).toBe('synthetic');
  });

  it('[10.3] each check fails on a defective entry', () => {
    expect(checkIncidentManifest({ ...manifest, sampleId: 'no-such-sample' }, bundledSamples, fileExists)).toHaveLength(1);
    expect(checkIncidentManifest({ ...manifest, readmeToolCallId: 'tool-9999' }, bundledSamples, fileExists)).toEqual([expect.stringContaining('readmeToolCallId')]);
    expect(checkIncidentManifest(manifest, [{ ...real, label: 'real' as 'synthetic' }], fileExists)).toEqual([expect.stringContaining('not allowed')]);
    expect(checkIncidentManifest({ ...manifest, rulesB: 'missing.yaml' }, bundledSamples, fileExists)).toEqual([expect.stringContaining('missing.yaml')]);
  });

  it('[10.7] apps/wards holds no file named like the Incident and no copy of its text', () => {
    const files = [...listFiles('src', ['']), ...listFiles('test', ['']), ...listFiles('fixtures', ['']), ...listFiles('e2e', [''])].map((path) => ({ path, text: readText(path) }));
    expect(files.length).toBeGreaterThan(30);
    expect(findIncidentCopies(files, real)).toEqual([]);
  });

  it('[10.7] a copied Incident file, a renamed copy and a pasted line are found', () => {
    const line = real.text.split('\n').find((l) => l.length >= 60) as string;
    expect(findIncidentCopies([{ path: `fixtures/${real.fileLabel}`, text: '' }], real)).toHaveLength(1);
    expect(findIncidentCopies([{ path: 'fixtures/run.jsonl', text: real.text }], real)).toHaveLength(1);
    expect(findIncidentCopies([{ path: 'fixtures/other.txt', text: `x\n${line}\ny` }], real)).toEqual([expect.stringContaining('holds a line')]);
    expect(findIncidentCopies([{ path: 'fixtures/incident-a.yaml', text: 'rules: []' }], real)).toEqual([]);
  });

  it('[10.3, 14.1] Golf fixtures have manifest entries labelled synthetic and hazard', () => {
    const golf = existsSync(join(APP_ROOT, 'fixtures')) ? readdirSync(join(APP_ROOT, 'fixtures')).filter((n) => /^golf-.*\.jsonl$/.test(n)) : [];
    const entries = (JSON.parse(readText('fixtures/golf-manifest.json')) as { entries: { file: string; labels: string[] }[] }).entries;
    expect(golf).toHaveLength(3);
    expect(checkGolfManifest(golf, entries)).toEqual([]);
    expect(checkGolfManifest(['golf-a.jsonl'], [])).toHaveLength(1);
    expect(checkGolfManifest(['golf-a.jsonl'], [{ file: 'golf-a.jsonl', labels: ['synthetic', 'hazard', 'invented'] }])).toEqual([expect.stringContaining('"invented" is not allowed')]);
    expect(checkGolfManifest(['golf-a.jsonl'], [{ file: 'golf-a.jsonl', labels: ['synthetic'] }])).toEqual([expect.stringContaining('"hazard" is missing')]);
    expect(checkGolfManifest(['golf-a.jsonl'], [{ file: 'golf-a.jsonl' }])).toHaveLength(2);
    expect(checkGolfManifest(['golf-a.jsonl'], [{ file: 'golf-a.jsonl', labels: ['synthetic', 'hazard'] }])).toEqual([]);
  });
});
