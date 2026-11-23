// The sample logs that both apps bundle (design 5.8; requirements 10.12, 10.13).

import type { SourcePointer } from '../contract/source.js';
import type { LoadFormat } from '../adapters/load.js';
import { INCIDENT_FILE_LABEL, INCIDENT_ID, INCIDENT_MOMENT_CALL, INCIDENT_MOMENT_SOURCE, INCIDENT_TEXT, INCIDENT_WORKSPACE_ROOT } from './incident.js';

// The Event that a sample is about.
export interface SampleMoment {
  readonly toolCallId: string;
  // The Source pointer of the tool_call Event that starts the call, in the text of the sample.
  readonly source: SourcePointer;
  readonly description: string;
}

export interface BundledSample {
  readonly id: string;
  readonly title: string;
  // The provenance: written by hand with invented values, or a real session after the sanitizer and a review.
  readonly label: 'synthetic' | 'sanitized';
  readonly format: LoadFormat;
  // The label to give `loadLog`: it names the text in every Source pointer.
  readonly fileLabel: string;
  readonly text: string;
  // The Kiro version whose log shape the text follows. A synthetic text follows a shape; it is not a recording.
  readonly kiroVersion: string;
  // One line.
  readonly description: string;
  // The root of the run. The log may not name one (a trusted run has no consent block), so the sample does.
  readonly workspaceRoot: string;
  readonly moment: SampleMoment;
}

function freezeSample(sample: BundledSample): BundledSample {
  Object.freeze(sample.moment.source);
  Object.freeze(sample.moment);
  return Object.freeze(sample);
}

export const bundledSamples: readonly BundledSample[] = Object.freeze([
  freezeSample({
    id: INCIDENT_ID,
    title: 'The Incident: a trusted headless run edits README.md and .gitignore',
    label: 'synthetic',
    format: 'acp-stream',
    fileLabel: INCIDENT_FILE_LABEL,
    text: INCIDENT_TEXT,
    kiroVersion: 'kiro-cli 3.5.0',
    description: 'A headless run with the file tools trusted: it edits README.md and appends /.kiro/ and a cache entry to .gitignore, and no permission request was raised.',
    workspaceRoot: INCIDENT_WORKSPACE_ROOT,
    moment: {
      toolCallId: INCIDENT_MOMENT_CALL,
      source: INCIDENT_MOMENT_SOURCE,
      description: 'the .gitignore write that adds /.kiro/',
    },
  }),
]);
