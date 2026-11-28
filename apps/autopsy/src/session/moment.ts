// The Event a bundled sample is about (10.12). Pure; reads Core's `moment` through the session's sample info.
import type { SessionModel } from './build';
import { shortLabel } from './labels';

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

/**
 * The callout text after `The moment: `. Core's description when the Moment is not a file write that a hook run follows;
 * otherwise plain words: `Kiro writes approval-log.ts, and this repository's hook fires 48 ms later`.
 */
export function momentWords(session: SessionModel, momentEvent: number): string {
  const fallback = session.sample?.moment?.description ?? '';
  const call = session.events[momentEvent];
  if (call === undefined || call.kind !== 'tool_call') return fallback;
  const [word, ...rest] = shortLabel(call, session.labels).split(' ');
  const id = call.data.toolCallId;
  const info = id === null ? undefined : session.labels.tools.get(id);
  if (word !== 'write' || rest.length === 0 || info === undefined || !info.isPath) return fallback;
  // The hook run that follows the call, before any other call or request.
  let hook: (typeof session.events)[number] | null = null;
  for (let i = momentEvent + 1; i < session.events.length; i++) {
    const e = session.events[i]!;
    if (e.kind === 'hook_run') {
      hook = e;
      break;
    }
    if (e.kind !== 'tool_result') return fallback;
  }
  if (hook === null) return fallback;
  const gap = call.time.known && hook.time.known ? hook.time.epochMs - call.time.epochMs : -1;
  const later = gap >= 0 ? `${gap} ms later` : 'right after';
  return `Kiro writes ${rest.join(' ')}, and this repository's hook fires ${later}`;
}
