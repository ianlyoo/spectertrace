import { render } from '@testing-library/preact';
import { createLoader } from '../../src/load/loader';
import type { LoaderDeps } from '../../src/load/loader';
import { App } from '../../src/app/App';
import type { LoadFormat } from '../../src/core';

export interface RenderOptions {
  limit?: number;
  nextPaint?: LoaderDeps['nextPaint'];
  samples?: LoaderDeps['samples'];
}

/** Renders the whole app with a loader that does not wait for a paint (unless `nextPaint` is given). */
export function renderApp(options: RenderOptions = {}) {
  return render(
    <App
      makeLoader={(dispatch) =>
        createLoader({
          dispatch,
          nextPaint: options.nextPaint ?? (() => Promise.resolve()),
          ...(options.limit !== undefined ? { limit: options.limit } : {}),
          ...(options.samples !== undefined ? { samples: options.samples } : {}),
        })
      }
    />,
  );
}

/** A File whose `text()` returns `text` (jsdom's File may lack it) and whose size can be overridden. */
export function fileOf(name: string, text: string, size?: number, read?: () => Promise<string>): File {
  const file = new File([text], name, { type: 'text/plain' });
  Object.defineProperty(file, 'text', { value: read ?? (() => Promise.resolve(text)) });
  if (size !== undefined) Object.defineProperty(file, 'size', { value: size });
  return file;
}

export function dropFiles(files: File[]): void {
  const make = (type: string): Event => {
    const e = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'dataTransfer', { value: { types: ['Files'], files } });
    return e;
  };
  document.dispatchEvent(make('drop'));
}

export function dragEvent(type: 'dragenter' | 'dragleave', target: EventTarget = document): void {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'dataTransfer', { value: { types: ['Files'], files: [] } });
  target.dispatchEvent(e);
}

import { appReducer, initialState } from '../../src/app/state';
import type { AppState } from '../../src/app/state';
import { buildOk } from './generators';

/** The state after a load of `text`, for rendering the app already open on a session. */
export function loadedState(text: string, label: string, choice: 'auto' | LoadFormat = 'auto'): AppState {
  const { session, timeline } = buildOk(text, label, choice);
  const s = appReducer(initialState, { type: 'loadStarted', token: 1, label });
  return appReducer(s, { type: 'sessionLoaded', token: 1, session, timeline, choice });
}

/** Renders the app already open on `text`. */
export function renderLoaded(text: string, label = 'a.jsonl', options: RenderOptions = {}) {
  return render(
    <App
      initial={loadedState(text, label)}
      makeLoader={(dispatch) => createLoader({ dispatch, nextPaint: () => Promise.resolve(), ...(options.limit !== undefined ? { limit: options.limit } : {}) })}
    />,
  );
}

/** Renders the app open on `text` with the event at `eventIndex` navigated to (cursor and selection). */
export function renderAt(text: string, label: string, eventIndex: number, choice: 'auto' | LoadFormat = 'auto') {
  const initial = appReducer(loadedState(text, label, choice), { type: 'navigate', eventIndex });
  return render(<App initial={initial} makeLoader={(dispatch) => createLoader({ dispatch, nextPaint: () => Promise.resolve() })} />);
}
