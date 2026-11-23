/// <reference types="vite/client" />
import manifestJson from '../../fixtures/manifest.json';

export type Provenance = 'synthetic' | 'sanitized from a real Kiro session';
export type SampleFormat = 'session-jsonl' | 'acp-stream';
export type CoverTag =
  | 'user-answered-request'
  | 'unresolved-request'
  | 'decider-unknown'
  | 'rejected-record'
  | 'unrecognized-event'
  | 'hook-run'
  | 'merged-chunks'
  | 'run-incomplete'
  | 'run-error'
  | 'unsupported-schema'
  | 'user-input-interaction'
  | 'outcome-without-request'
  | 'long-line'
  | 'blank-line-run'
  | 'single-blank-line';

export interface SampleEntry {
  id: string;
  name: string;
  /** Relative to `fixtures/`. */
  file: string;
  format: SampleFormat;
  provenance: Provenance;
  description: string;
  covers: CoverTag[];
  /** Required if and only if the sample is sanitized. */
  sanitize?: { toolVersion: string; reportCounts: Record<string, number>; reviewNote: string };
}

export const PROVENANCES: readonly Provenance[] = ['synthetic', 'sanitized from a real Kiro session'];

export const SAMPLES: readonly SampleEntry[] = manifestJson as unknown as SampleEntry[];

const loaders = import.meta.glob('../../fixtures/*.jsonl', { query: '?raw', import: 'default' }) as Record<
  string,
  () => Promise<string>
>;

/** The exact label shown next to a sample (3.3, 3.4). */
export function provenanceLabel(sample: Pick<SampleEntry, 'provenance'>): string {
  return sample.provenance;
}

/** Loads the text of a sample as its own lazy chunk. Rejects if the file is not bundled. */
export function loadSampleText(sample: Pick<SampleEntry, 'file'>): Promise<string> {
  const load = loaders[`../../fixtures/${sample.file}`];
  if (!load) return Promise.reject(new Error('sample-not-bundled'));
  return load();
}
