import type { BundledSample } from '../core';
import { sourceText } from './ResultRow';

export interface IncidentCaptionProps {
  readonly sample: Pick<BundledSample, 'label' | 'moment'>;
  readonly readme: { readonly toolCallId: string; readonly number: number | null; readonly total: number };
  readonly onReset: () => void;
}

export const INCIDENT_CAPTION =
  'A trusted headless run did this: the file writes ran with no prompt. Wards shows what rule A and rule B would have done to the same requests.';

// The caption of the Incident (10.1, 10.6): what it is, the shared moment as plain text from Core's entry, and the
// README row named as a different row.
export function IncidentCaption({ sample, readme, onReset }: IncidentCaptionProps) {
  const { moment } = sample;
  return (
    <aside class="incident-caption" aria-label="About the open sample">
      <div class="caption-text">
      <p>
        <span class="provenance">{sample.label}</span> {INCIDENT_CAPTION}
      </p>
      <p class="moment">
        Shared moment: tool call {moment.toolCallId}, {sourceText(moment.source)}: {moment.description}. The same moment can be found in Autopsy.
      </p>
      <p class="readme-row">
        The README edit is a different row: tool call {readme.toolCallId}
        {readme.number === null ? '' : `, request ${readme.number} of ${readme.total}`}. With the Incident&apos;s own rules, A and B first differ there.
      </p>
      </div>
      <button type="button" class="target" onClick={onReset}>
        Reset to the incident&apos;s rules
      </button>
    </aside>
  );
}
