// App state and its reducer (design 3.2). Pure: no clock, no I/O, no randomness. Loading happens outside and arrives as
// an action that carries a token; an action with a token other than the latest request's is stale and is ignored.
import type { Format } from '../core';
import type { LoadedSession } from '../load/session';

export type Notice =
  | { readonly kind: 'error'; readonly file: string; readonly message: string }
  | { readonly kind: 'ignored'; readonly names: readonly string[] }
  | { readonly kind: 'oversize'; readonly file: string; readonly size: number; readonly limit: number };

export interface AppState {
  // null until the first load.
  readonly session: LoadedSession | null;
  // The bundled sample that is open, for the provenance label.
  readonly sampleId: string | null;
  readonly textA: string;
  readonly textB: string;
  readonly headless: boolean;
  readonly formatOverride: Format | null;
  // The field of 1.14, as typed.
  readonly workspaceRoot: string;
  readonly notice: Notice | null;
  // The token of the latest load request, and whether it is still running (the old table stays while it does).
  readonly loadToken: number;
  readonly busy: boolean;
}

export const initialState: AppState = {
  session: null,
  sampleId: null,
  textA: '',
  textB: '',
  headless: false,
  formatOverride: null,
  workspaceRoot: '',
  notice: null,
  loadToken: 0,
  busy: false,
};

export interface RuleTexts {
  readonly a: string;
  readonly b: string;
}

export type Action =
  | { readonly type: 'loadRequested'; readonly token: number }
  // A picked or dropped file: the root field is emptied (1.14).
  | { readonly type: 'sessionLoaded'; readonly token: number; readonly session: LoadedSession }
  // A bundled sample: the root field takes the sample's value, and `rules` (the Incident's) replace both texts (3.11).
  | { readonly type: 'chooseSample'; readonly token: number; readonly session: LoadedSession; readonly workspaceRoot: string; readonly rules: RuleTexts | null }
  // The same source read again with another format choice (1.6): the session is replaced; texts, root and sample stay.
  | { readonly type: 'sessionReloaded'; readonly token: number; readonly session: LoadedSession }
  | { readonly type: 'loadFailed'; readonly token: number; readonly file: string; readonly message: string }
  | { readonly type: 'oversize'; readonly token: number; readonly file: string; readonly size: number; readonly limit: number }
  | { readonly type: 'cancelOversize' }
  | { readonly type: 'ignoredFiles'; readonly names: readonly string[] }
  | { readonly type: 'setText'; readonly name: 'A' | 'B'; readonly text: string }
  | { readonly type: 'setHeadless'; readonly value: boolean }
  | { readonly type: 'setWorkspaceRoot'; readonly text: string }
  | { readonly type: 'setFormat'; readonly format: Format | null }
  | { readonly type: 'resetIncidentRules'; readonly rules: RuleTexts }
  // "Close": back to the empty state. Both rule texts stay; the log, its root and its format choice go.
  | { readonly type: 'closeSession' }
  | { readonly type: 'dismissNotice' };

export function appReducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'loadRequested':
      return { ...state, loadToken: action.token, busy: true };
    case 'sessionLoaded':
      if (action.token !== state.loadToken) return state;
      return { ...state, session: action.session, sampleId: action.session.sampleId, workspaceRoot: '', notice: null, busy: false };
    case 'chooseSample': {
      if (action.token !== state.loadToken) return state;
      const texts = action.rules === null ? {} : { textA: action.rules.a, textB: action.rules.b };
      return { ...state, ...texts, session: action.session, sampleId: action.session.sampleId, workspaceRoot: action.workspaceRoot, notice: null, busy: false };
    }
    case 'sessionReloaded':
      if (action.token !== state.loadToken) return state;
      return { ...state, session: action.session, notice: null, busy: false };
    case 'loadFailed':
      if (action.token !== state.loadToken) return state;
      return { ...state, notice: { kind: 'error', file: action.file, message: action.message }, busy: false };
    case 'oversize':
      if (action.token !== state.loadToken) return state;
      return { ...state, notice: { kind: 'oversize', file: action.file, size: action.size, limit: action.limit }, busy: false };
    case 'cancelOversize':
      return state.notice?.kind === 'oversize' ? { ...state, notice: null } : state;
    case 'ignoredFiles':
      return { ...state, notice: { kind: 'ignored', names: action.names } };
    case 'setText':
      return action.name === 'A' ? (state.textA === action.text ? state : { ...state, textA: action.text }) : state.textB === action.text ? state : { ...state, textB: action.text };
    case 'setHeadless':
      return state.headless === action.value ? state : { ...state, headless: action.value };
    case 'setWorkspaceRoot':
      return state.workspaceRoot === action.text ? state : { ...state, workspaceRoot: action.text };
    case 'setFormat':
      return state.formatOverride === action.format ? state : { ...state, formatOverride: action.format };
    case 'resetIncidentRules':
      return { ...state, textA: action.rules.a, textB: action.rules.b };
    case 'closeSession':
      return { ...state, session: null, sampleId: null, workspaceRoot: '', formatOverride: null, notice: null, busy: false };
    case 'dismissNotice':
      return state.notice === null ? state : { ...state, notice: null };
    default:
      return state;
  }
}
