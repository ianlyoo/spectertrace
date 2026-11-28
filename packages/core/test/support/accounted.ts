// How many source records a parse result accounts for: one for each Event, one for each record folded into a tool
// call (requirement 2.17), and one for each rejected record. It equals `recordsRead` for every input.
import type { Event } from '../../src/index.js';

export function recordsAccounted(r: { events: readonly Event[]; rejected: readonly unknown[] }): number {
  let folded = 0;
  for (const e of r.events) if (e.kind === 'tool_call') folded += e.data.updates.length;
  return r.events.length + folded + r.rejected.length;
}
