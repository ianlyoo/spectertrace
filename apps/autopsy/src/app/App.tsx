import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'preact/hooks';
import { DropOverlay, useFileDrop } from '../components/DropOverlay';
import { LiveRegion } from '../components/LiveRegion';
import { DecisionTrail } from '../components/DecisionTrail';
import { IssuesList } from '../components/IssuesList';
import { Drawer } from '../components/Drawer';
import { JumpToolbar } from '../components/JumpToolbar';
import { TopBar } from '../components/TopBar';
import { Welcome } from '../components/Welcome';
import { EmptyStates } from '../components/EmptyStates';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { ShortcutsHelp } from '../components/ShortcutsHelp';
import { Timeline } from '../components/Timeline';
import { KEY_BINDINGS, shouldHandle } from '../nav/keys';
import { NO_TARGET, nextIssue, nextPermission } from '../nav/jumps';
import type { JumpName } from '../nav/jumps';
import { moveByMarker, moveToEdge } from '../nav/moves';
import { selectView } from './view';
import { MomentCallout } from '../components/MomentCallout';
import { parseDeepLink } from '../load/deeplink';
import type { DeepLink } from '../load/deeplink';
import { toolCallEventOf } from '../session/moment';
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
  /** The query string to read once at start. Defaults to the page's own. */
  readonly search?: string;
}

export function App(props: AppProps = {}) {
  const [state, dispatch] = useReducer(appReducer, props.initial ?? initialState);
  const samples = useMemo(() => sampleOptions(), []);
  const loader = useMemo(() => (props.makeLoader ? props.makeLoader(dispatch) : createLoader({ dispatch })), []);
  const summaryRef = useRef<HTMLHeadingElement>(null);
  const drawerHeading = useRef<HTMLHeadingElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // Read once, at the first render, and never again (12.7).
  const deepLink = useRef<DeepLink | null>(null);
  if (deepLink.current === null) deepLink.current = parseDeepLink(props.search ?? (typeof window !== 'undefined' ? window.location.search : ''));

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

  // `?sample=` opens a bundled sample once, at start. An unknown id leaves the page as it is and says so (10.12).
  useEffect(() => {
    const wanted = deepLink.current?.sample ?? null;
    if (wanted === null) return;
    if (samples.some((o) => o.id === wanted)) void loader.start({ kind: 'sample', id: wanted });
    else dispatch({ type: 'notice', notice: { type: 'error', message: `No sample is named ${wanted}.` } });
  }, []);

  // After a successful load, focus goes to the summary heading (11.5). A layout effect runs in the same commit as the
  // render, so the move is done when the session is on screen and never lands after a key the person pressed (11.11).
  const session = state.session;
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (session !== null) summaryRef.current?.focus();
  }, [session]);

  // `?event=` puts the Cursor on that tool call, once, when the wanted sample has loaded.
  useEffect(() => {
    const link = deepLink.current;
    if (link === null || link.sample === null || session === null || session.sample?.id !== link.sample) return;
    deepLink.current = { sample: null, event: null };
    if (link.event === null) return;
    const order = toolCallEventOf(session.events, link.event);
    if (order !== null) {
      setPlace((n) => n + 1);
      dispatch({ type: 'navigate', eventIndex: order });
    }
  }, [session]);

  const view = useMemo(() => selectView(state), [state.session, state.timeline, state.activeIssue]);
  const [note, setNote] = useState('');
  useEffect(() => setNote(''), [state.timeline, state.activeIssue]);

  const latest = useRef(state);
  latest.current = state;
  // A click or a key on the Timeline moves the Cursor and reveals its Marker. Every other way to move it is a jump, and a
  // jump puts the Marker at 40 % of the track so the Markers after it are visible too (5.13).
  const [place, setPlace] = useState(0);
  const navigate = useCallback((eventIndex: number) => dispatch({ type: 'navigate', eventIndex }), []);
  const goTo = useCallback((eventIndex: number) => {
    setPlace((n) => n + 1);
    dispatch({ type: 'navigate', eventIndex });
  }, []);
  const activateIssue = useCallback((key: string) => dispatch({ type: 'activateIssue', key }), []);
  const goToIssue = useCallback((key: string) => {
    setPlace((n) => n + 1);
    dispatch({ type: 'activateIssue', key });
  }, []);

  // One jump for the buttons and the keys: the target, or the reason there is none (5.5 to 5.7).
  const jump = useCallback((name: JumpName) => {
    const { session: sess, timeline: tl, activeIssue } = latest.current;
    if (sess === null || tl === null) {
      setNote(NO_TARGET[name]);
      return;
    }
    const dir = name.startsWith('next') ? 1 : -1;
    if (name === 'nextPermission' || name === 'previousPermission') {
      const target = nextPermission(sess, tl.cursor, dir);
      if (target === null) setNote(NO_TARGET[name]);
      else {
        setPlace((n) => n + 1);
        dispatch({ type: 'navigate', eventIndex: target });
      }
      return;
    }
    const issue = nextIssue(sess, tl.cursor, activeIssue, dir);
    if (issue === null) setNote(NO_TARGET[name]);
    else {
      setPlace((n) => n + 1);
      dispatch({ type: 'activateIssue', key: issue.key });
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!shouldHandle(e)) return;
      const binding = KEY_BINDINGS.find((b) => b.key === e.key);
      if (!binding) return;
      e.preventDefault();
      jump(binding.key === 'p' ? 'nextPermission' : binding.key === 'P' ? 'previousPermission' : binding.key === 'i' ? 'nextIssue' : 'previousIssue');
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [jump]);

  // Timeline keys (5.1, 5.3, 5.4): the listbox has focus.
  const onTimelineKey = useCallback((e: KeyboardEvent) => {
    const { session: sess, timeline: tl } = latest.current;
    if (sess === null || tl === null || e.ctrlKey || e.metaKey || e.altKey) return;
    let target: number | null | undefined;
    if (e.key === 'ArrowRight') target = moveByMarker(sess, tl.cursor, 1);
    else if (e.key === 'ArrowLeft') target = moveByMarker(sess, tl.cursor, -1);
    else if (e.key === 'Home') target = moveToEdge(sess, 'first', tl.cursor);
    else if (e.key === 'End') target = moveToEdge(sess, 'last', tl.cursor);
    else if (e.key === 'Enter' || e.key === ' ') target = tl.cursor >= 0 ? tl.cursor : null;
    else return;
    e.preventDefault();
    // At an edge there is no other marker, but the key still selects the event at the cursor (5.3, 5.4).
    const to = target ?? tl.cursor;
    if (to >= 0) dispatch({ type: 'navigate', eventIndex: to });
  }, []);

  const loading = state.load.phase !== 'idle';
  const pending = state.pending;
  return (
    <div class={session === null ? 'app is-empty' : 'app'}>
      <nav class="skip-links" aria-label="Skip links">
        <a href="#timeline-heading">Skip to timeline</a>
        <a href="#drawer-heading">Skip to drawer</a>
        <a href="#trail-heading">Skip to decision trail</a>
        <a href="#issues-heading">Skip to issues</a>
      </nav>
      <TopBar
        samples={samples}
        choice={state.choice}
        canRetryAsAcp={session !== null && session.formatBasis === 'fallback' && session.events.length > 0}
        fileRef={fileRef}
        onFile={startFile}
        onSample={(id) => void loader.start({ kind: 'sample', id })}
        onFormat={(c) => void loader.rebuild(c)}
        session={session}
        headingRef={summaryRef}
        onHome={() => {
          dispatch({ type: 'home' });
          history.replaceState(null, '', location.pathname);
        }}
        loadingLabel={loading ? state.load.label : null}
      />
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
      <ErrorBoundary resetKey={session}>
      <main class="app-main" id="main">
        {session === null ? <Welcome samples={samples} dragging={dragging} fileRef={fileRef} onSample={(id) => void loader.start({ kind: 'sample', id })} /> : null}
        <section class="panel timeline-region" aria-labelledby="timeline-heading">
          <div class="timeline-head">
            <h2 id="timeline-heading" tabindex={-1}>
              Timeline
            </h2>
            <JumpToolbar controls={view.controls} note={note} onJump={jump} />
          </div>
          {view.moment !== null ? <MomentCallout description={view.moment.description} onGo={() => goTo(view.moment!.event)} /> : null}
          {session !== null && session.events.length > 0 ? (
            <Timeline key={session.label} slots={view.slots} onNavigate={navigate} onIssue={activateIssue} onKey={onTimelineKey} place={place} />
          ) : (
            <EmptyStates kind={view.empty ?? 'zero-events'} session={session} onFormat={(f) => void loader.rebuild(f)} />
          )}
          <ShortcutsHelp />
        </section>
        <section class="panel drawer" aria-labelledby="drawer-heading">
          <Drawer view={view.drawer} session={session} headingRef={drawerHeading} onNavigate={goTo} />
        </section>
        <aside class="side" aria-label="Decision trail and issues">
          <section class="panel" aria-labelledby="trail-heading">
            <h2 id="trail-heading" tabindex={-1}>
              Decision trail
            </h2>
            <DecisionTrail rows={view.trail} counts={view.trailCounts} onActivate={goTo} />
          </section>
          <section class="panel" aria-labelledby="issues-heading">
            <h2 id="issues-heading" tabindex={-1}>
              Issues
            </h2>
            <IssuesList rows={view.issues} onActivate={goToIssue} />
          </section>
        </aside>
      </main>
      </ErrorBoundary>
    </div>
  );
}
