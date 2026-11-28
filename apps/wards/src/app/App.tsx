import { useReducer, useState } from 'preact/hooks';
import { bundledSamples, conformanceInfo } from '../core';
import { incidentRulesFor } from '../model/incident';
import { profileLine } from '../model/profile';
import { Frame } from '../ui/Frame';
import { Icon } from '../ui/icons';
import { Loader } from '../ui/Loader';
import { Notice } from '../ui/Notice';
import { ErrorBoundary } from './ErrorBoundary';
import { Golf } from './Golf';
import { AUTOPSY_HREF, SOURCE_HREF } from './links';
import { useLoading } from './loading';
import { appReducer, initialState } from './state';
import { Workspace } from './Workspace';
import type { WorkspaceProps } from './Workspace';

// The fixed statement of 8.1: one place, always shown.
export const STATEMENT =
  'Wards replays the recorded requests of a Kiro run under two rule sets and shows what each would have decided for every request. It does not predict what the agent would have done next.';

const SAMPLES = bundledSamples.map((s) => ({ id: s.id, title: s.title, label: s.label }));

export function App() {
  const [state, dispatch] = useReducer(appReducer, initialState);
  // Permission Golf is a second screen (14.8). The comparison's state stays in the reducer while it is open.
  const [screen, setScreen] = useState<'compare' | 'golf'>('compare');
  const loading = useLoading(state, dispatch, incidentRulesFor);
  const profile = profileLine(conformanceInfo());
  const resetKey = [state.session?.label ?? '', state.session?.events.length ?? 0, state.textA, state.textB, state.headless, state.workspaceRoot].join('\u0000');
  const sample = state.sampleId === null ? undefined : bundledSamples.find((s) => s.id === state.sampleId);
  const renderLoadArea = (requestCount: number | null, rootHint: boolean) => (
    <div class="load-area">
      <Loader
        samples={SAMPLES}
        session={state.session}
        provenance={sample?.label ?? null}
        requestCount={requestCount}
        formatOverride={state.formatOverride}
        busy={state.busy}
        workspaceRoot={state.workspaceRoot}
        rootHint={rootHint}
        onFile={loading.onFile}
        onIgnored={(names) => dispatch({ type: 'ignoredFiles', names })}
        onSample={loading.onSample}
        onFormat={loading.onFormat}
        onRetry={loading.onRetry}
        onRoot={(text) => dispatch({ type: 'setWorkspaceRoot', text })}
        onClose={loading.onClose}
      />
      <Notice notice={state.notice} onDismiss={() => dispatch({ type: 'dismissNotice' })} onLoadAnyway={loading.onLoadAnyway} onCancel={loading.onCancel} />
    </div>
  );
  return (
    <>
      {screen === 'compare' ? (
        <nav class="skip-links" aria-label="Skip links">
          <a href="#editors">Skip to the rule editors</a>
          <a href="#results">Skip to the results</a>
          <a href="#strip">Skip to the divergence strip</a>
        </nav>
      ) : null}
      <header class="app-header topbar">
        <h1 class="wordmark">
          <Icon name="mark" class="wordmark-mark" />
          Wards
        </h1>
        <p class="purpose">Test a permissions.yaml rule against a run that already happened.</p>
        <nav class="tabs" aria-label="Screens">
          <button type="button" class="tab target" aria-current={screen === 'compare' ? 'page' : undefined} onClick={() => setScreen('compare')}>
            {GOLF_CLOSE}
          </button>
          <button type="button" class="tab target" aria-current={screen === 'golf' ? 'page' : undefined} onClick={() => setScreen('golf')}>
            {GOLF_OPEN}
          </button>
        </nav>
        <nav class="site-links" aria-label="Related">
          <a href={AUTOPSY_HREF}>Autopsy</a>
          <a href={SOURCE_HREF}>Source</a>
        </nav>
      </header>
      {screen === 'compare' ? (
        <main class="app-main" id="wards" aria-label="Wards">
          <ErrorBoundary resetKey={resetKey} fallback={<Fallback state={state} dispatch={dispatch} renderLoadArea={renderLoadArea} />}>
            <Workspace state={state} dispatch={dispatch} renderLoadArea={renderLoadArea} />
          </ErrorBoundary>
        </main>
      ) : (
        <main class="app-main" id="golf-main" aria-label="Permission Golf">
          <Golf golf={state.golf} dispatch={dispatch} />
        </main>
      )}
      <footer class="app-footer">
        <p class="statement" id="statement">
          {STATEMENT}
        </p>
        <p class="profile-line" id="profile-line">
          {profile.text}
        </p>
      </footer>
    </>
  );
}

// The two tabs of the top bar (14.8): the second opens Permission Golf, the first returns to the comparison.
export const GOLF_OPEN = 'Permission Golf';
export const GOLF_CLOSE = 'Compare';

export const FAILED_TEXT = 'Wards could not compute this view';

// What stays when the model throws: the loader and both texts.
function Fallback({ state, dispatch, renderLoadArea }: WorkspaceProps) {
  return (
    <>
      {renderLoadArea(null, false)}
      <Frame id="editors" heading="Rule sets">
        <p role="alert">{FAILED_TEXT}</p>
        <div class="editors">
          {(['A', 'B'] as const).map((name) => (
            <div key={name} class="rule-editor">
              <label for={`rules-${name}`}>Rule set {name} (permissions.yaml)</label>
              <textarea id={`rules-${name}`} class="rule-text" value={name === 'A' ? state.textA : state.textB} onInput={(e) => dispatch({ type: 'setText', name, text: e.currentTarget.value })} />
            </div>
          ))}
        </div>
      </Frame>
    </>
  );
}
