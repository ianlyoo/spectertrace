import { useReducer } from 'preact/hooks';
import { bundledSamples, conformanceInfo } from '../core';
import { profileLine } from '../model/profile';
import { Frame } from '../ui/Frame';
import { Loader } from '../ui/Loader';
import { Notice } from '../ui/Notice';
import { useLoading } from './loading';
import { appReducer, initialState } from './state';

// The fixed statement of 8.1: one place, always shown.
export const STATEMENT =
  'Wards replays the recorded requests of a Kiro run under two rule sets and shows what each would have decided for every request. It does not predict what the agent would have done next.';

const SAMPLES = bundledSamples.map((s) => ({ id: s.id, title: s.title, label: s.label }));

export function App() {
  const [state, dispatch] = useReducer(appReducer, initialState);
  const loading = useLoading(state, dispatch, () => null);
  const profile = profileLine(conformanceInfo());
  const sample = state.sampleId === null ? undefined : bundledSamples.find((s) => s.id === state.sampleId);
  return (
    <>
      <nav class="skip-links" aria-label="Skip links">
        <a href="#editors">Skip to the rule editors</a>
        <a href="#results">Skip to the results</a>
        <a href="#strip">Skip to the divergence strip</a>
      </nav>
      <header class="app-header">
        <h1>Wards</h1>
        <p class="purpose">Test a permissions.yaml rule against a run that already happened.</p>
        <p class="statement" id="statement">
          {STATEMENT}
        </p>
        <p class="profile-line" id="profile-line">
          {profile.text}
        </p>
      </header>
      <main class="app-main" id="wards" aria-label="Wards">
        <div class="load-area">
        <Loader
          samples={SAMPLES}
          session={state.session}
          provenance={sample?.label ?? null}
          requestCount={null}
          formatOverride={state.formatOverride}
          busy={state.busy}
          workspaceRoot={state.workspaceRoot}
          rootHint={false}
          onFile={loading.onFile}
          onIgnored={(names) => dispatch({ type: 'ignoredFiles', names })}
          onSample={loading.onSample}
          onFormat={loading.onFormat}
          onRetry={loading.onRetry}
          onRoot={(text) => dispatch({ type: 'setWorkspaceRoot', text })}
        />
        <Notice notice={state.notice} onDismiss={() => dispatch({ type: 'dismissNotice' })} onLoadAnyway={loading.onLoadAnyway} onCancel={loading.onCancel} />
        </div>
        <Frame id="editors" heading="Rule sets" />
        <Frame id="results" heading="Results">
          <p class="empty-state">
            No log is loaded. Pick a file, drop a file here, or choose a bundled sample to see what rule A and rule B would have decided for each recorded request.
          </p>
        </Frame>
        <Frame id="strip" heading="Where the rules first differ" hidden />
      </main>
    </>
  );
}
