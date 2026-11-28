// The glue between the Loader, the state reducer and `startLoad` (design 3.3, 6). Every way in (pick, drop, sample) ends
// in `load`, which gives each request a token so that a late answer from an older request is ignored.
import { useCallback, useEffect, useRef } from 'preact/hooks';
import type { Dispatch } from 'preact/hooks';
import { bundledSamples } from '../core';
import type { BundledSample, Format } from '../core';
import { isSample, startLoad } from '../load/start';
import type { LoadSource } from '../load/start';
import type { Action, AppState, RuleTexts } from './state';

export const sampleById = (id: string): BundledSample | undefined => bundledSamples.find((s) => s.id === id);

// The rule texts that choosing a sample puts into the editors (3.11); null: the texts stay.
export type RulesFor = (sample: BundledSample) => RuleTexts | null;

export interface Loading {
  readonly onFile: (file: File) => void;
  readonly onSample: (id: string) => void;
  readonly onFormat: (format: Format | null) => void;
  readonly onRetry: () => void;
  readonly onLoadAnyway: () => void;
  readonly onCancel: () => void;
  readonly onClose: () => void;
}

type Focus = 'session' | 'notice';

export function useLoading(state: AppState, dispatch: Dispatch<Action>, rulesFor: RulesFor): Loading {
  const token = useRef(0);
  // What is open, so that a new format choice can read it again. A file is kept as the File object, never as its text.
  const open = useRef<LoadSource | null>(null);
  // The file that waits for "Load anyway".
  const waiting = useRef<{ file: File; format: Format | null } | null>(null);
  const focus = useRef<Focus | null>(null);

  const load = useCallback(
    async (source: LoadSource, format: Format | null, allowLarge: boolean, reload: boolean): Promise<void> => {
      token.current += 1;
      const mine = token.current;
      dispatch({ type: 'loadRequested', token: mine });
      const outcome = await startLoad(source, format, { allowLarge });
      if (mine !== token.current) return;
      if (outcome.status === 'loaded') {
        open.current = source;
        waiting.current = null;
        focus.current = 'session';
        if (reload) dispatch({ type: 'sessionReloaded', token: mine, session: outcome.session });
        else if (isSample(source)) dispatch({ type: 'chooseSample', token: mine, session: outcome.session, workspaceRoot: source.workspaceRoot, rules: rulesFor(source) });
        else dispatch({ type: 'sessionLoaded', token: mine, session: outcome.session });
      } else if (outcome.status === 'oversize') {
        waiting.current = { file: source as File, format };
        focus.current = 'notice';
        dispatch({ type: 'oversize', token: mine, file: outcome.file, size: outcome.size, limit: outcome.limit });
      } else {
        focus.current = 'notice';
        dispatch({ type: 'loadFailed', token: mine, file: outcome.file, message: outcome.message });
      }
    },
    [dispatch, rulesFor],
  );

  // Focus follows a finished load: the session line after a load, the notice after a failure (11.9).
  useEffect(() => {
    if (focus.current === null) return;
    const id = focus.current === 'session' ? 'session-line' : 'notice';
    const el = document.getElementById(id);
    if (el !== null) {
      el.focus();
      focus.current = null;
    }
  }, [state.session, state.notice]);

  const format = state.formatOverride;
  const reread = (next: Format | null): void => {
    dispatch({ type: 'setFormat', format: next });
    if (open.current !== null) void load(open.current, next, true, true);
  };
  return {
    onFile: (file) => void load(file, format, false, false),
    onSample: (id) => {
      const sample = sampleById(id);
      if (sample !== undefined) void load(sample, format, false, false);
    },
    onFormat: reread,
    onRetry: () => reread('acp-stream'),
    onLoadAnyway: () => {
      const w = waiting.current;
      if (w !== null) void load(w.file, w.format, true, false);
    },
    onCancel: () => {
      waiting.current = null;
      dispatch({ type: 'cancelOversize' });
    },
    // A new token makes any load that is still running stale, so it cannot reopen the log that was just closed.
    onClose: () => {
      token.current += 1;
      open.current = null;
      waiting.current = null;
      focus.current = null;
      dispatch({ type: 'closeSession' });
    },
  };
}
