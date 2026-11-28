// A loaded log, as the rest of the app reads it (design 3.3). It does not keep the text of the file.
import type { Event, LoadFormat, RunStatus, TrailEntry, UnsupportedSchema } from '../core';

export interface LoadedSession {
  // The file name, or the sample's file label.
  readonly label: string;
  readonly format: LoadFormat;
  readonly fellBack: boolean;
  readonly events: readonly Event[];
  // The decisions of the whole log, computed once (design 3.3).
  readonly decisions: readonly TrailEntry[];
  readonly counts: {
    readonly rejected: number;
    readonly unrecognized: number;
    readonly warnings: number;
    readonly recordsRead: number;
  };
  readonly runStatus: RunStatus | null;
  readonly unsupportedSchema: UnsupportedSchema | null;
  // The id of the bundled sample, or null for a picked file.
  readonly sampleId: string | null;
}

// What a view needs of a session.
export type SessionInput = Pick<LoadedSession, 'events' | 'decisions'>;
