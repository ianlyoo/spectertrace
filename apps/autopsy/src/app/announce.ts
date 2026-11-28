// Live-region text (5.9, 11.5). Plain strings from session data and fixed words.
import type { SessionModel } from '../session/build';
import { KIND_WORDS, actorWordOf } from '../session/describe';

export function loadAnnouncement(session: SessionModel): string {
  const c = session.counts;
  return `Loaded ${session.label}: ${c.events} events, ${c.rejected} rejected, ${c.unrecognized} unrecognized, ${c.warnings} warnings, ${c.blankLines} blank lines`;
}

export function cursorAnnouncement(session: SessionModel, cursor: number): string {
  const e = session.events[cursor];
  if (e === undefined) return '';
  return `Event ${cursor + 1} of ${session.events.length}, ${KIND_WORDS[e.kind]}, ${actorWordOf(e)}`;
}

export function loadingAnnouncement(label: string): string {
  return `Loading ${label}`;
}
