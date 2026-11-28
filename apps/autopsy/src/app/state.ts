// App state and its pure reducer (design: "State model"). Core's TimelineState is stored as is.
import { reduceTimeline } from '../core';
import type { TimelineState } from '../core';
import type { LoadFailure, SessionModel, Format } from '../session/build';
import type { LoadSource } from '../load/source';
import { cursorAnnouncement, loadAnnouncement, loadingAnnouncement } from './announce';

export interface PendingLoad {
  readonly source: LoadSource;
  readonly label: string;
  readonly bytes: number;
  readonly limit: number;
}

export type Notice =
  | { readonly type: 'error'; readonly message: string }
  | { readonly type: 'ignored-files'; readonly kept: string; readonly ignored: number }
  | { readonly type: 'oversize'; readonly label: string; readonly bytes: number; readonly limit: number };

export interface AppState {
  readonly session: SessionModel | null;
  readonly timeline: TimelineState | null;
  readonly choice: 'auto' | Format;
  readonly activeIssue: string | null;
  readonly load: { readonly phase: 'idle' | 'reading' | 'parsing'; readonly label: string | null; readonly token: number };
  readonly pending: PendingLoad | null;
  readonly notice: Notice | null;
  readonly announcement: string;
}

export type AppAction =
  | { readonly type: 'loadStarted'; readonly token: number; readonly label: string }
  | { readonly type: 'sessionLoaded'; readonly token: number; readonly session: SessionModel; readonly timeline: TimelineState; readonly choice: 'auto' | Format }
  | { readonly type: 'loadFailed'; readonly token: number; readonly failure: LoadFailure }
  | { readonly type: 'oversize'; readonly token: number; readonly pending: PendingLoad }
  | { readonly type: 'cancelOversize' }
  | { readonly type: 'notice'; readonly notice: Notice }
  | { readonly type: 'dismissNotice' }
  | { readonly type: 'navigate'; readonly eventIndex: number }
  | { readonly type: 'activateIssue'; readonly key: string }
  | { readonly type: 'announce'; readonly text: string }
  | { readonly type: 'home' };

export const initialState: AppState = {
  session: null,
  timeline: null,
  choice: 'auto',
  activeIssue: null,
  load: { phase: 'idle', label: null, token: 0 },
  pending: null,
  notice: null,
  announcement: '',
};

// Fixed text. The file label is the only value from outside, and it is a text child when shown.
export function failureMessage(failure: LoadFailure): string {
  return failure.stage === 'read'
    ? `Could not read ${failure.label}. The file was not loaded.`
    : `Could not open ${failure.label}: the log could not be built (${failure.code}). The file was not loaded.`;
}

// A loaded session opens with its first Event selected, so the Drawer shows an Event and not the empty state (6.18).
function withFirstSelected(timeline: TimelineState): TimelineState {
  const first = timeline.events[0];
  return first === undefined ? timeline : reduceTimeline(timeline, { type: 'select', order: first.order });
}

// The single place where cursor and selection are coupled (5.10, 5.12).
function navigate(state: AppState, eventIndex: number): AppState {
  const timeline = state.timeline;
  if (timeline === null || timeline.events.length === 0) return state.activeIssue === null ? state : { ...state, activeIssue: null };
  const moved = reduceTimeline(timeline, { type: 'moveCursor', to: eventIndex });
  const at = moved.events[moved.cursor];
  const next = at === undefined ? moved : reduceTimeline(moved, { type: 'select', order: at.order });
  if (next === timeline && state.activeIssue === null) return state;
  const announcement = state.session ? cursorAnnouncement(state.session, next.cursor) : state.announcement;
  return { ...state, timeline: next, activeIssue: null, announcement };
}

export function appReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case 'loadStarted':
      if (action.token < state.load.token) return state;
      return {
        ...state,
        load: { phase: 'reading', label: action.label, token: action.token },
        pending: null,
        notice: state.notice?.type === 'ignored-files' ? state.notice : null,
        announcement: loadingAnnouncement(action.label),
      };
    case 'sessionLoaded':
      if (action.token !== state.load.token) return state;
      return {
        ...state,
        session: action.session,
        timeline: withFirstSelected(action.timeline),
        choice: action.choice,
        activeIssue: null,
        load: { phase: 'idle', label: null, token: state.load.token },
        pending: null,
        notice: state.notice?.type === 'ignored-files' ? state.notice : null,
        announcement: loadAnnouncement(action.session),
      };
    case 'loadFailed':
      if (action.token !== state.load.token) return state;
      return {
        ...state,
        load: { phase: 'idle', label: null, token: state.load.token },
        notice: { type: 'error', message: failureMessage(action.failure) },
        announcement: failureMessage(action.failure),
      };
    case 'oversize':
      if (action.token !== state.load.token) return state;
      return {
        ...state,
        load: { phase: 'idle', label: null, token: state.load.token },
        pending: action.pending,
        notice: { type: 'oversize', label: action.pending.label, bytes: action.pending.bytes, limit: action.pending.limit },
      };
    case 'home':
      // The landing screen of a fresh page. The token moves on, so a load still in flight is dropped when it ends.
      return { ...initialState, load: { phase: 'idle', label: null, token: state.load.token + 1 }, announcement: 'Back at the start. Pick a sample or open a file.' };
    case 'cancelOversize':
      return state.pending === null && state.notice === null ? state : { ...state, pending: null, notice: null };
    case 'notice':
      return { ...state, notice: action.notice };
    case 'dismissNotice':
      return state.notice === null ? state : { ...state, notice: null };
    case 'navigate':
      return navigate(state, action.eventIndex);
    case 'activateIssue': {
      const session = state.session;
      const issue = session?.issues.find((i) => i.key === action.key);
      if (!session || !issue) return state;
      const moved = issue.anchorEvent === null ? state : navigate(state, issue.anchorEvent);
      return issue.type === 'unrecognized' ? moved : { ...moved, activeIssue: issue.key };
    }
    case 'announce':
      return state.announcement === action.text ? state : { ...state, announcement: action.text };
    default: {
      const unreachable: never = action;
      return unreachable;
    }
  }
}
