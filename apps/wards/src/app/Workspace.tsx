import type { Dispatch } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { announcement } from '../model/announce';
import { Frame } from '../ui/Frame';
import { HeadlessToggle } from '../ui/HeadlessToggle';
import { ResultsTable } from '../ui/ResultsTable';
import { RuleEditor } from '../ui/RuleEditor';
import { Strip } from '../ui/Strip';
import { useComparison } from './comparison';
import type { Action, AppState } from './state';

export interface WorkspaceProps {
  readonly state: AppState;
  readonly dispatch: Dispatch<Action>;
  // The loader and the notice, which need the request count and the root hint that only the comparison knows.
  readonly renderLoadArea: (requestCount: number | null, rootHint: boolean) => ComponentChildren;
}

// Moves keyboard focus to a Result row and nothing else (7.8).
export function focusRow(index: number): void {
  const row = document.getElementById(`row-${index}`);
  if (row === null) return;
  row.focus();
  row.scrollIntoView?.({ block: 'nearest' });
}

export const EMPTY_STATE_TEXT = 'No log is loaded. Pick a file, drop a file here, or choose a bundled sample to see what rule A and rule B would have decided for each recorded request.';

// The three regions (11.1) and the loader above them. This is the part that the error boundary guards.
export function Workspace({ state, dispatch, renderLoadArea }: WorkspaceProps) {
  const { a, b, view, mode, rootHint } = useComparison(state);
  return (
    <>
      {renderLoadArea(view === null ? null : view.rows.length, rootHint)}
      <Frame id="editors" heading="Rule sets">
        <div class="editors">
          <RuleEditor candidate={a} text={state.textA} onText={(text) => dispatch({ type: 'setText', name: 'A', text })} />
          <RuleEditor candidate={b} text={state.textB} onText={(text) => dispatch({ type: 'setText', name: 'B', text })} />
        </div>
        <HeadlessToggle checked={state.headless} onChange={(value) => dispatch({ type: 'setHeadless', value })} />
      </Frame>
      <Frame id="results" heading="Results">
        {view === null ? <p class="empty-state">{EMPTY_STATE_TEXT}</p> : <ResultsTable view={view} headless={state.headless} />}
        {view === null ? null : (
          <p class="visually-hidden" role="status" aria-live="polite" id="mode-announcement">
            {announcement(mode, view.point)}
          </p>
        )}
      </Frame>
      <Frame id="strip" heading="Where the rules first differ" hidden={view === null || view.rows.length === 0}>
        {view === null ? null : <Strip rows={view.rows} point={view.point} onActivate={focusRow} />}
      </Frame>
    </>
  );
}
