// App state and its reducer (design 3.2). Pure: no clock, no I/O, no randomness. Loading happens outside and arrives as
// an action that carries a token; an action with a token other than the latest request's is stale and is ignored.
import type { Format } from '../core';
import type { LoadedSession } from '../load/session';
import type { Attempt } from '../model/golf';

export type Notice =
  | { readonly kind: 'error'; readonly file: string; readonly message: string }
  | { readonly kind: 'ignored'; readonly names: readonly string[] }
  | { readonly kind: 'oversize'; readonly file: string; readonly size: number; readonly limit: number };

// What Permission Golf keeps for one fixture while the page is open (14.9). Nothing here is stored (14.7).
export interface GolfHoleState {
  // The rule text in this fixture's editor.
  readonly text: string;
  // The attempts that the player kept, in the order kept.
  readonly kept: readonly Attempt[];
  // The fewest strokes of a solution seen on this fixture; null until one is.
  readonly best: number | null;
}

export interface GolfState {
  // The chosen fixture id; empty until the player chooses, which means the first fixture.
  readonly hole: string;
  readonly headless: boolean;
  // By fixture id; absent until the fixture is first used.
  readonly holes: Readonly<Record<string, GolfHoleState>>;
}

export const EMPTY_HOLE: GolfHoleState = { text: '', kept: [], best: null };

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
  // Permission Golf (14.9): kept with the comparison's state, so that a tab switch loses nothing.
  readonly golf: GolfState;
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
  golf: { hole: '', headless: false, holes: {} },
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
  | { readonly type: 'dismissNotice' }
  // Permission Golf (14.9). Each action changes only the fixture it names; none touches the comparison.
  | { readonly type: 'golfChoose'; readonly hole: string }
  | { readonly type: 'golfText'; readonly hole: string; readonly text: string }
  | { readonly type: 'golfMode'; readonly headless: boolean }
  // Keep the attempt in front of the player. The reducer numbers it.
  | { readonly type: 'golfKeep'; readonly hole: string; readonly attempt: Omit<Attempt, 'kept'> }
  // A solution was seen with this many strokes; only a better one changes the state.
  | { readonly type: 'golfSolved'; readonly hole: string; readonly strokes: number };

function withHole(state: AppState, hole: string, change: (h: GolfHoleState) => GolfHoleState): AppState {
  const old = state.golf.holes[hole] ?? EMPTY_HOLE;
  const next = change(old);
  if (next === old) return state;
  return { ...state, golf: { ...state.golf, holes: { ...state.golf.holes, [hole]: next } } };
}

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
    case 'golfChoose':
      return state.golf.hole === action.hole ? state : { ...state, golf: { ...state.golf, hole: action.hole } };
    case 'golfText':
      return withHole(state, action.hole, (h) => (h.text === action.text ? h : { ...h, text: action.text }));
    case 'golfMode':
      return state.golf.headless === action.headless ? state : { ...state, golf: { ...state.golf, headless: action.headless } };
    case 'golfKeep':
      return withHole(state, action.hole, (h) => ({ ...h, kept: [...h.kept, { ...action.attempt, kept: h.kept.length }] }));
    case 'golfSolved':
      return withHole(state, action.hole, (h) => (h.best !== null && h.best <= action.strokes ? h : { ...h, best: action.strokes }));
    default:
      return state;
  }
}
