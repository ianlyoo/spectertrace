// Jumps to the nearest permission request or issue (5.5, 5.6, 5.7). Pure.
import type { SessionModel } from '../session/build';
import type { Issue, IssueCursor } from '../session/issues';
import { nextIssue as nextIssueIn, previousIssue as previousIssueIn } from '../session/issues';
import { physicalIndex } from '../session/slots';

// Event index of the nearest permission_request strictly after (dir 1) or before (dir -1) the cursor.
export function nextPermission(session: Pick<SessionModel, 'events'>, cursor: number, dir: 1 | -1): number | null {
  const events = session.events;
  for (let i = cursor + dir; i >= 0 && i < events.length; i += dir) {
    if (events[i]!.kind === 'permission_request') return i;
  }
  return null;
}

export function issueCursor(session: Pick<SessionModel, 'events'>, cursor: number, active: string | null): IssueCursor {
  if (active !== null) return { type: 'issue', key: active };
  const e = session.events[cursor];
  return e === undefined ? { type: 'none' } : { type: 'event', position: physicalIndex(e.source), order: e.order };
}

export function nextIssue(session: Pick<SessionModel, 'events' | 'issues'>, cursor: number, active: string | null, dir: 1 | -1): Issue | null {
  const at = issueCursor(session, cursor, active);
  return dir === 1 ? nextIssueIn(session.issues, at) : previousIssueIn(session.issues, at);
}

export type JumpName = 'nextPermission' | 'previousPermission' | 'nextIssue' | 'previousIssue';
export interface JumpState {
  readonly enabled: boolean;
  // The text shown when the jump has no target (5.7).
  readonly reason: string | null;
}
export const NO_TARGET: Record<JumpName, string> = {
  nextPermission: 'No later permission request',
  previousPermission: 'No earlier permission request',
  nextIssue: 'No later issue',
  previousIssue: 'No earlier issue',
};

export function jumpStates(session: Pick<SessionModel, 'events' | 'issues'>, cursor: number, active: string | null): Record<JumpName, JumpState> {
  const state = (name: JumpName, target: unknown): JumpState => (target === null ? { enabled: false, reason: NO_TARGET[name] } : { enabled: true, reason: null });
  return {
    nextPermission: state('nextPermission', nextPermission(session, cursor, 1)),
    previousPermission: state('previousPermission', nextPermission(session, cursor, -1)),
    nextIssue: state('nextIssue', nextIssue(session, cursor, active, 1)),
    previousIssue: state('previousIssue', nextIssue(session, cursor, active, -1)),
  };
}
