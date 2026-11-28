import { render } from '@testing-library/preact';
import { createLoader } from '../../src/load/loader';
import type { LoaderDeps } from '../../src/load/loader';
import { App } from '../../src/app/App';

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
