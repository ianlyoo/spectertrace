// Session JSONL adapter (design 5.3): read lines, normalize, map, then link permission requests, outcomes and the
// tool calls they gate (design 5.5).

import type { Event } from '../contract/event.js';
import { foldToolCalls } from './fold.js';
import { link } from './link.js';
import { readLines } from './lines.js';
import type { ParseResult, Rejected, Warning } from './lines.js';
import { mapRecord } from './map.js';
import { sessionFrontEnd } from './normalize.js';

// Maps lines to Events, without linking. Internal. Events are in file order with orders 0..n-1, one Event per
// accepted line.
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

// Reads the text of a Kiro session file (`messages.jsonl`). Never throws, whatever the text is (2.9).
//  - `events`: one Event per accepted line, in file order, orders 0..n-1, permission requests linked to the tool
//    calls they gate and outcomes linked to their requests;
//  - `rejected`: every line that gave no Event, with its line number and reason (2.8);
//  - `warnings`: things that look wrong but did not stop a record from being read, in file order;
//  - `recordsRead`: the number of lines read, so events + rejected always equals it.
// `label` names the file in every source pointer.
export function parseSessionJsonl(text: string, label: string): ParseResult {
  const mapped = mapSessionLines(text, label);
  const linked = link(foldToolCalls(mapped.events));
  // Array.prototype.sort is stable, so warnings about one line keep the order they were found in.
  const warnings = [...mapped.warnings, ...linked.warnings].sort((a, b) => a.source.position - b.source.position);
  return { events: linked.events, rejected: mapped.rejected, warnings, recordsRead: mapped.recordsRead };
}
