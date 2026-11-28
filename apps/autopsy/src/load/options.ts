// The sample chooser entries: Core samples first (from `bundledSamples`), then Autopsy samples (manifest).
// Core's sample text is used as it is and never copied into this app (3.7).
import { bundledSamples, loadSampleText as loadCoreSampleText } from '../core';
import type { SampleInfo, Provenance } from '../session/build';
import { SAMPLES, loadSampleText, provenanceLabel } from './samples';

export interface SampleOption extends SampleInfo {
  loadText(): Promise<string>;
}

const CORE_PROVENANCE: Record<'synthetic' | 'sanitized', Provenance> = {
  synthetic: 'synthetic',
  sanitized: 'sanitized from a real Kiro session',
};

export function sampleOptions(): SampleOption[] {
  const core: SampleOption[] = bundledSamples.map((s) => ({
    id: s.id,
    name: s.title,
    origin: 'core',
    provenance: CORE_PROVENANCE[s.label],
    format: s.format,
    fileLabel: s.fileLabel,
    description: s.description,
    moment: s.moment,
    loadText: () => loadCoreSampleText(s),
  }));
  const own: SampleOption[] = SAMPLES.map((s) => ({
    id: s.id,
    name: s.name,
    origin: 'fixture',
    provenance: s.provenance,
    format: s.format,
    fileLabel: s.file,
    description: s.description,
    moment: null,
    loadText: () => loadSampleText(s),
  }));
  return [...core, ...own];
}

/** `name (provenance)`: the exact text the chooser shows (3.3). */
export function optionText(o: Pick<SampleOption, 'name' | 'provenance'>): string {
  return `${o.name} (${provenanceLabel(o)})`;
}

/** Plain data for the session model: no function. */
export function infoOf(o: SampleOption): SampleInfo {
  const { id, name, origin, provenance, format, fileLabel, description, moment } = o;
  return { id, name, origin, provenance, format, fileLabel, description, moment };
}
