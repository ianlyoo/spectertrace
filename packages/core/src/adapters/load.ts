// Loading a log in one call (design 5.7; requirement 10.11): the format detection, the adapter choice and the fallback
// that both apps would otherwise each write.

import type { Event } from '../contract/event.js';
import { parseAcpStream } from './acp-stream.js';
import { parseApprovalLog } from './approval-log.js';
import type { Rejected, RunStatus, UnsupportedSchema, Warning } from './lines.js';
import { parseSessionJsonl } from './session-jsonl.js';
import { detectFormat } from './source.js';
import type { Format } from './source.js';

// The formats that an adapter reads.
export type LoadFormat = Exclude<Format, 'unknown'>;

export interface LoadedLog {
  events: Event[];
  // The format that was used.
  format: LoadFormat;
  // True when no format was chosen, the content matched neither format, and the text was read as a session file.
  fellBack: boolean;
  rejected: Rejected[];
  warnings: Warning[];
  recordsRead: number;
  // ACP only: how the run ended. null for a session file, which has no run.
  runStatus: RunStatus | null;
  // ACP only: the first run whose payload schema is not `acp`. null for a session file.
  unsupportedSchema: UnsupportedSchema | null;
}

const isChoice = (format: unknown): format is LoadFormat => format === 'session-jsonl' || format === 'acp-stream' || format === 'approval-log';

// Reads `text` as the log that `label` names. `format` is the user's choice; anything but the adapter formats means
// "detect from the content". Never throws.
export function loadLog(text: string, label: string, format?: Format): LoadedLog {
  const body = typeof text === 'string' ? text : '';
  const name = typeof label === 'string' ? label : '';
  let used: LoadFormat;
  let fellBack = false;
  if (isChoice(format)) {
    used = format;
  } else {
    const detected = detectFormat(body);
    fellBack = detected === 'unknown';
    used = detected === 'unknown' ? 'session-jsonl' : detected;
  }
  if (used === 'acp-stream') {
    const r = parseAcpStream(body, name);
    return { events: r.events, format: used, fellBack, rejected: r.rejected, warnings: r.warnings, recordsRead: r.recordsRead, runStatus: r.runStatus, unsupportedSchema: r.unsupportedSchema };
  }
  if (used === 'approval-log') {
    const r = parseApprovalLog(body, name);
    return { events: r.events, format: used, fellBack, rejected: r.rejected, warnings: r.warnings, recordsRead: r.recordsRead, runStatus: null, unsupportedSchema: null };
  }
  const r = parseSessionJsonl(body, name);
  return { events: r.events, format: used, fellBack, rejected: r.rejected, warnings: r.warnings, recordsRead: r.recordsRead, runStatus: null, unsupportedSchema: null };
}
