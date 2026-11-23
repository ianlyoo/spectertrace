// Session JSONL adapter, front half (design 5.3): read lines, normalize, map. Permission requests and outcomes are
// not linked here; linking and the public `parseSessionJsonl` arrive in the next task.

import type { Event } from '../contract/event.js';
import { readLines } from './lines.js';
import type { ParseResult, Rejected, Warning } from './lines.js';
import { mapRecord } from './map.js';
import { sessionFrontEnd } from './normalize.js';

// Internal. Events are in file order with orders 0..n-1, one Event per accepted line.
export function mapSessionLines(text: string, label: string): ParseResult {
  const read = readLines(text, label, { unit: 'line', diagnostics: false });
  const events: Event[] = [];
  const warnings: Warning[] = [];
  const rejected: Rejected[] = [...read.rejected];

  for (const line of read.parsed) {
    const front = sessionFrontEnd(line.record);
    if ('reject' in front) {
      rejected.push({ source: line.source, reason: front.reject, class: 'malformed', excerpt: line.excerpt });
      continue;
    }
    const mapped = mapRecord(front);
    for (const w of mapped.warnings) warnings.push({ source: line.source, code: w.code, message: w.message });
    events.push({
      order: events.length,
      time: mapped.time,
      source: line.source,
      origin: 'session-jsonl',
      raw: line.record,
      ...mapped.body,
    });
  }

  rejected.sort((a, b) => a.source.position - b.source.position);
  return { events, rejected, warnings, recordsRead: read.recordsRead };
}
