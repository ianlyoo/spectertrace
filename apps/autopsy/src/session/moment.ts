// The Event a bundled sample is about (10.12). Pure; reads Core's `moment` through the session's sample info.
import type { SessionModel } from './build';

/** Order of the Moment's Event: the tool call at the Moment's Source pointer, else the first call with its tool call id. */
export function momentEventOf(session: Pick<SessionModel, 'sample' | 'events'>): number | null {
  const m = session.sample?.moment;
  if (m === null || m === undefined) return null;
  const events = session.events;
  for (const e of events) {
    if (e.kind === 'tool_call' && e.source.unit === m.source.unit && e.source.position === m.source.position) return e.order;
  }
  for (const e of events) if (e.kind === 'tool_call' && e.data.toolCallId === m.toolCallId) return e.order;
  return null;
}

/** First tool call Event of a tool call id, or null (the deep link's `event` parameter). */
export function toolCallEventOf(events: SessionModel['events'], toolCallId: string): number | null {
  for (const e of events) if (e.kind === 'tool_call' && e.data.toolCallId === toolCallId) return e.order;
  return null;
}
