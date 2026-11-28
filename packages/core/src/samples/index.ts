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
  // true: `text` is the empty string and `loadSampleText` gets the text (a real sample is large, see 10.17).
  readonly lazy: boolean;
  readonly moment: SampleMoment;
}

const REAL_APPROVAL_LOG_ID = 'real-t45-approval-log';
const REAL_APPROVAL_LOG_FILE_LABEL = 'real-t45-approval-log.jsonl';
const REAL_APPROVAL_LOG_MOMENT_CALL = 'toolu_bdrk_013bdZ7cW9xFFJUYGxk15twA';
// The provenance that a real sample's description begins with (10.14).
const REAL_PROVENANCE = "sanitized from a real Kiro IDE session: Kiro building this repository's approval-log adapter";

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
    lazy: false,
    moment: {
      toolCallId: INCIDENT_MOMENT_CALL,
      source: INCIDENT_MOMENT_SOURCE,
      description: 'the .gitignore write that adds /.kiro/',
    },
  }),
  freezeSample({
    id: REAL_APPROVAL_LOG_ID,
    title: 'Real session: Kiro writes the approval-log adapter and its hook fires',
    label: 'sanitized',
    format: 'session-jsonl',
    fileLabel: REAL_APPROVAL_LOG_FILE_LABEL,
    text: '',
    kiroVersion: 'Kiro IDE 1.5.11',
    description: `${REAL_PROVENANCE}: the agent of replay-core task 45 creates adapters/approval-log.ts, and the repository's adapter hook runs right after.`,
    workspaceRoot: '/workspace/project',
    lazy: true,
    moment: {
      toolCallId: REAL_APPROVAL_LOG_MOMENT_CALL,
      // Line 43 of the file: the agent's fs_write. Line 44 is its result and line 45 is the hook record.
      source: { label: REAL_APPROVAL_LOG_FILE_LABEL, unit: 'line', position: 43 },
      description: 'the fs_write that creates adapters/approval-log.ts, which fires the adapter hook',
    },
  }),
]);

// The loaders of the lazy samples, by id. A dynamic import of a module of Core: no fetch, no file read, so an app with
// `connect-src 'none'` and `script-src 'self'` loads it from its own origin as a separate chunk.
const LOADERS: ReadonlyMap<string, () => Promise<string>> = new Map([[REAL_APPROVAL_LOG_ID, async () => (await import('./real/real-t45-approval-log.js')).TEXT]]);

// The text of a sample: the item's own `text`, or, for a lazy item, the text that its loader imports (10.17).
export async function loadSampleText(sample: BundledSample): Promise<string> {
  if (!bundledSamples.includes(sample)) throw new Error('not a bundled sample');
  if (!sample.lazy) return sample.text;
  const load = LOADERS.get(sample.id);
  if (load === undefined) throw new Error(`no loader for sample ${sample.id}`);
  return load();
}
