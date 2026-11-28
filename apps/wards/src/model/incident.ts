// What Wards holds about the Incident (design 7.2): the two rule texts and the id of the README call. The Incident
// itself, with its manifest entry, is Core's and is read through `bundledSamples`.
import type { BundledSample, Event } from '../core';
import rulesA from '../../fixtures/incident-a.yaml?raw';
import rulesB from '../../fixtures/incident-b.yaml?raw';
import manifest from '../../fixtures/incident-rules.json';
import type { RuleTexts } from '../app/state';

export const INCIDENT_MANIFEST = manifest;

// The rule texts that choosing `sample` puts into the editors (3.11); null for every other sample.
export function incidentRulesFor(sample: Pick<BundledSample, 'id'>): RuleTexts | null {
  return sample.id === manifest.sampleId ? { a: rulesA, b: rulesB } : null;
}

export const isIncident = (sampleId: string | null): boolean => sampleId === manifest.sampleId;

// The 1-based number of the row of the call `toolCallId`, among the rows, or null when the log has no such call.
export function requestNumberOf(events: readonly Event[], rows: readonly { readonly eventOrder: number }[], toolCallId: string): number | null {
  const call = events.find((e) => e.kind === 'tool_call' && e.data.toolCallId === toolCallId);
  if (call === undefined) return null;
  const at = rows.findIndex((r) => r.eventOrder === call.order);
  return at < 0 ? null : at + 1;
}
