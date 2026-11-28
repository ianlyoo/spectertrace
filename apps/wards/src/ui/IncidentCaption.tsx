import type { BundledSample } from '../core';
import { Icon } from './icons';
import { sourceText } from './ResultRow';

export interface CallNumber {
  readonly toolCallId: string;
  // The 1-based request number in the table; null when the log has no such row.
  readonly number: number | null;
}

export interface IncidentCaptionProps {
  readonly sample: Pick<BundledSample, 'label' | 'moment'>;
  // The README edit, where A and B first differ.
  readonly readme: CallNumber & { readonly total: number };
  // The `.gitignore` write that adds `/.kiro/`, the shared moment.
  readonly moment: CallNumber;
  readonly onReset: () => void;
}

// What the run did, for someone who has never seen it (10.11). The sentences name the request numbers of the table.
export const INCIDENT_RUN = 'A trusted headless run edited README.md and appended /.kiro/ to .gitignore, with no prompt. Wards shows what rule A and rule B would have done to the same requests.';

const at = (n: number | null): string => (n === null ? '' : ` at request ${n}`);

export const ruleAText = (readme: number | null): string => `With the Incident's rules, A asks before every write, so it interrupts the harmless README edit${at(readme)}.`;
export const ruleBText = (moment: number | null): string => `B allows writes in the workspace but asks on .gitignore, so the README edit passes and the .gitignore write${at(moment)} is caught.`;
export const dimText = (readme: number | null): string =>
  `${readme === null ? 'Rows after the first difference are' : `Rows after request ${readme} are`} dimmed: once the rules differ, the rest of the run might have gone differently.`;

// The notice above the table when the Incident is open (10.1, 10.6, 10.11). The ids and Source pointers are behind "details".
export function IncidentCaption({ sample, readme, moment, onReset }: IncidentCaptionProps) {
  const shared = sample.moment;
  return (
    <aside class="incident-caption" aria-label="About the open sample">
      <div class="caption-text">
        <p>
          <span class="provenance">{sample.label}</span> {INCIDENT_RUN}
        </p>
        <p>
          {ruleAText(readme.number)} {ruleBText(moment.number)}
        </p>
        <p class="caption-dim">{dimText(readme.number)}</p>
        <details class="caption-details">
          <summary>
            details
            <Icon name="chevron" class="icon-chevron" />
          </summary>
          <p class="moment">
            Shared moment: tool call {shared.toolCallId}, {sourceText(shared.source)}: {shared.description}. The same moment can be found in Autopsy.
          </p>
          <p class="readme-row">
            The README edit is a different row: tool call {readme.toolCallId}
            {readme.number === null ? '' : `, request ${readme.number} of ${readme.total}`}. With the Incident&apos;s own rules, A and B first differ there.
          </p>
        </details>
      </div>
      <button type="button" class="target" onClick={onReset}>
        Reset to the incident&apos;s rules
      </button>
    </aside>
  );
}
