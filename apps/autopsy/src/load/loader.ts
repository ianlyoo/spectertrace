// The loader (design: "Data flow"): size gate, read, yield for paint, build, dispatch. It has no detection or adapter
// code: `buildSession` calls Core's `loadLog`. A monotonic token lets the reducer drop results of superseded loads.
import type { AppAction } from '../app/state';
import { buildSession } from '../session/build';
import type { Format, SampleInfo } from '../session/build';
import { MAX_FILE_BYTES, checkSize } from './gate';
import { infoOf, sampleOptions } from './options';
import type { SampleOption } from './options';
import type { LoadSource } from './source';

export interface Loader {
  start(source: LoadSource, opts?: { override?: boolean }): Promise<void>;
  rebuild(choice: 'auto' | Format): Promise<void>;
}

export interface LoaderDeps {
  dispatch(action: AppAction): void;
  limit?: number;
  nextPaint?: () => Promise<void>;
  samples?: () => SampleOption[];
}

/** One animation frame, then one timer tick, so the loading state is painted before parsing blocks the thread. */
export function nextPaint(): Promise<void> {
  const frame = (): Promise<void> =>
    typeof requestAnimationFrame === 'function' ? new Promise((r) => requestAnimationFrame(() => r())) : Promise.resolve();
  return frame().then(() => new Promise<void>((r) => setTimeout(r, 0)));
}

interface Retained {
  readonly text: string;
  readonly label: string;
  readonly sample: SampleInfo | null;
}

export function createLoader(deps: LoaderDeps): Loader {
  const { dispatch } = deps;
  const limit = deps.limit ?? MAX_FILE_BYTES;
  const paint = deps.nextPaint ?? nextPaint;
  const samples = deps.samples ?? sampleOptions;
  let token = 0;
  let retained: Retained | null = null;

  async function build(t: number, text: string, label: string, sample: SampleInfo | null, choice: 'auto' | Format): Promise<void> {
    await paint();
    if (t !== token) return;
    const result = buildSession({ text, label, choice, sample });
    if (!result.ok) {
      dispatch({ type: 'loadFailed', token: t, failure: result.failure });
      return;
    }
    retained = { text, label, sample };
    dispatch({ type: 'sessionLoaded', token: t, session: result.session, timeline: result.timeline, choice });
  }

  return {
    async start(source, opts) {
      const t = ++token;
      if (source.kind === 'file') {
        const { file } = source;
        const label = file.name;
        dispatch({ type: 'loadStarted', token: t, label });
        const gate = checkSize(file.size, limit, opts?.override === true);
        if (!gate.ok) {
          dispatch({ type: 'oversize', token: t, pending: { source, label, bytes: gate.bytes, limit: gate.limit } });
          return;
        }
        let text: string;
        try {
          text = await file.text();
        } catch {
          dispatch({ type: 'loadFailed', token: t, failure: { stage: 'read', label } });
          return;
        }
        await build(t, text, label, null, 'auto');
        return;
      }
      const option = samples().find((s) => s.id === source.id);
      const label = option?.fileLabel ?? source.id;
      dispatch({ type: 'loadStarted', token: t, label });
      if (!option) {
        dispatch({ type: 'loadFailed', token: t, failure: { stage: 'read', label } });
        return;
      }
      let text: string;
      try {
        text = await option.loadText();
      } catch {
        dispatch({ type: 'loadFailed', token: t, failure: { stage: 'read', label } });
        return;
      }
      await build(t, text, label, infoOf(option), 'auto');
    },
    async rebuild(choice) {
      const kept = retained;
      if (kept === null) return;
      const t = ++token;
      dispatch({ type: 'loadStarted', token: t, label: kept.label });
      await build(t, kept.text, kept.label, kept.sample, choice);
    },
  };
}
