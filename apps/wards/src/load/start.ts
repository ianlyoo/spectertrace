// The one place that loads a log (design 3.3, 6; 1.1 to 1.6, 1.10 to 1.12). A file and a bundled sample end in the same
// call to Core's `loadLog`. There is no detection, adapter choice or fallback here: Core does all three.
import { createTimeline, loadLog, loadSampleText } from '../core';
import type { BundledSample, Format } from '../core';
import { checkSize } from './gate';
import type { LoadedSession } from './session';

export type LoadSource = File | BundledSample;

export interface LoadGate {
  // True after the user chose "Load anyway" (1.11).
  readonly allowLarge: boolean;
  // Only for tests; the default is the gate's own limit.
  readonly limit?: number;
}

export type LoadOutcome =
  | { readonly status: 'loaded'; readonly session: LoadedSession }
  | { readonly status: 'oversize'; readonly file: string; readonly size: number; readonly limit: number }
  | { readonly status: 'failed'; readonly file: string; readonly message: string };

export const isSample = (source: LoadSource): source is BundledSample => typeof (source as { text?: unknown }).text === 'string';

// The name that 1.5 passes to Core: the file name, or the sample's file label.
export const labelOf = (source: LoadSource): string => (isSample(source) ? source.fileLabel : source.name);

// What the page keeps of a log: Core's events and counts, and the decisions of the whole run. Never the text.
export function sessionOf(text: string, label: string, override: Format | null, sampleId: string | null): LoadedSession {
  const log = loadLog(text, label, override ?? undefined);
  return {
    label,
    format: log.format,
    fellBack: log.fellBack,
    events: log.events,
    decisions: createTimeline(log.events).trailAll,
    counts: {
      rejected: log.rejected.length,
      unrecognized: log.events.filter((e) => e.kind === 'unrecognized').length,
      warnings: log.warnings.length,
      recordsRead: log.recordsRead,
    },
    runStatus: log.runStatus,
    unsupportedSchema: log.unsupportedSchema,
    sampleId,
  };
}

const messageOf = (error: unknown): string => (error instanceof Error && error.message !== '' ? error.message : 'the file could not be read');

export async function startLoad(source: LoadSource, override: Format | null, gate: LoadGate): Promise<LoadOutcome> {
  const label = labelOf(source);
  try {
    // A lazy sample's `text` is empty: Core's `loadSampleText` is the one way to its text (1.16).
    if (isSample(source)) return { status: 'loaded', session: sessionOf(await loadSampleText(source), label, override, source.id) };
    const size = checkSize(source.size, gate.allowLarge, gate.limit);
    if (!size.ok) return { status: 'oversize', file: label, size: size.size, limit: size.limit };
    const text = await source.text();
    return { status: 'loaded', session: sessionOf(text, label, override, null) };
  } catch (error) {
    return { status: 'failed', file: label, message: messageOf(error) };
  }
}
