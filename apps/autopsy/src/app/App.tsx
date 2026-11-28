import { useCallback, useEffect, useMemo, useReducer, useRef } from 'preact/hooks';
import { DropOverlay, useFileDrop } from '../components/DropOverlay';
import { LiveRegion } from '../components/LiveRegion';
import { LoadControls } from '../components/LoadControls';
import { NoticeBar } from '../components/NoticeBar';
import { createLoader } from '../load/loader';
import type { Loader } from '../load/loader';
import { sampleOptions } from '../load/options';
import { appReducer, initialState } from './state';
import type { AppState } from './state';

export interface AppProps {
  /** Tests inject a loader; the app builds its own otherwise. */
  readonly makeLoader?: (dispatch: (a: Parameters<typeof appReducer>[1]) => void) => Loader;
  readonly initial?: AppState;
}

export function App(props: AppProps = {}) {
  const [state, dispatch] = useReducer(appReducer, props.initial ?? initialState);
  const samples = useMemo(() => sampleOptions(), []);
  const loader = useMemo(() => (props.makeLoader ? props.makeLoader(dispatch) : createLoader({ dispatch })), []);
  const summaryRef = useRef<HTMLHeadingElement>(null);

  const startFile = useCallback(
    (file: File) => {
      void loader.start({ kind: 'file', file });
    },
    [loader],
  );
  const onFiles = useCallback(
    (files: File[]) => {
      const first = files[0]!;
      void loader.start({ kind: 'file', file: first });
      if (files.length > 1) dispatch({ type: 'notice', notice: { type: 'ignored-files', kept: first.name, ignored: files.length - 1 } });
    },
    [loader],
  );
  const dragging = useFileDrop(onFiles);

  // After a successful load, focus goes to the summary heading (11.5).
  const session = state.session;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (session !== null) summaryRef.current?.focus();
  }, [session]);

  const loading = state.load.phase !== 'idle';
  const pending = state.pending;
  return (
    <div class="app">
      <nav class="skip-links" aria-label="Skip links">
        <a href="#timeline-heading">Skip to timeline</a>
        <a href="#drawer-heading">Skip to drawer</a>
        <a href="#trail-heading">Skip to decision trail</a>
        <a href="#issues-heading">Skip to issues</a>
      </nav>
      <header class="app-header">
        <LoadControls
          samples={samples}
          choice={state.choice}
          canRetryAsAcp={session !== null && session.formatBasis === 'fallback'}
          onFile={startFile}
          onSample={(id) => void loader.start({ kind: 'sample', id })}
          onFormat={(c) => void loader.rebuild(c)}
        />
        <div class="summary" id="summary">
          <h2 id="summary-heading" tabindex={-1} ref={summaryRef}>
            {session === null ? 'No session open' : session.label}
          </h2>
          {loading ? (
            <p class="loading" aria-busy="true">
              Loading {state.load.label}…
            </p>
          ) : null}
        </div>
      </header>
      <div class="notice-area" id="notice-area">
        <NoticeBar
          notice={state.notice}
          onLoadAnyway={() => pending && void loader.start(pending.source, { override: true })}
          onCancel={() => dispatch({ type: 'cancelOversize' })}
          onDismiss={() => dispatch({ type: 'dismissNotice' })}
        />
      </div>
      <LiveRegion text={state.announcement} />
      <DropOverlay active={dragging} />
      <main class="app-main" id="main">
        <section class="panel timeline-region" aria-labelledby="timeline-heading">
          <h2 id="timeline-heading" tabindex={-1}>
            Timeline
          </h2>
          <div class="timeline-scroll"></div>
        </section>
        <section class="panel drawer" aria-labelledby="drawer-heading">
          <h2 id="drawer-heading" tabindex={-1}>
            Drawer
          </h2>
        </section>
        <aside class="side" aria-label="Decision trail and issues">
          <section class="panel" aria-labelledby="trail-heading">
            <h2 id="trail-heading" tabindex={-1}>
              Decision trail
            </h2>
          </section>
          <section class="panel" aria-labelledby="issues-heading">
            <h2 id="issues-heading" tabindex={-1}>
              Issues
            </h2>
          </section>
        </aside>
      </main>
    </div>
  );
}
