import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { Format, LoadFormat } from '../core';
import type { LoadedSession } from '../load/session';
import { isIncident } from '../model/incident';
import { Icon } from './icons';

export interface SampleChoice {
  readonly id: string;
  readonly title: string;
  // The provenance label of the sample: synthetic or sanitized.
  readonly label: string;
}

export interface LoaderProps {
  readonly samples: readonly SampleChoice[];
  readonly session: LoadedSession | null;
  // The provenance label while a sample is open; null for a picked file (1.7, 10.1).
  readonly provenance: string | null;
  // The number of recorded requests, for the announcement; null before the first comparison.
  readonly requestCount: number | null;
  readonly formatOverride: Format | null;
  readonly busy: boolean;
  readonly workspaceRoot: string;
  // True when some row needs a workspace root (1.14). No number is shown.
  readonly rootHint: boolean;
  readonly onFile: (file: File) => void;
  readonly onIgnored: (names: readonly string[]) => void;
  readonly onSample: (id: string) => void;
  readonly onFormat: (format: Format | null) => void;
  readonly onRetry: () => void;
  readonly onRoot: (text: string) => void;
  // Back to the empty state; both rule texts stay.
  readonly onClose: () => void;
}

// One plain name for each format that `loadLog` accepts as a choice (1.15). The record forces every new format to get a name.
export const FORMAT_NAMES: Readonly<Record<LoadFormat, string>> = {
  'session-jsonl': 'Session JSONL',
  'acp-stream': 'ACP stream',
  'approval-log': 'Approval log',
};
const FORMAT_CHOICES: ReadonlyArray<{ value: LoadFormat | ''; label: string }> = [{ value: '', label: 'Auto' }, ...(Object.entries(FORMAT_NAMES) as Array<[LoadFormat, string]>).map(([value, label]) => ({ value, label }))];

// The two sentences of the empty state (1.13): what the tool does, and the three ways in.
export const EMPTY_LEAD = 'Wards replays what a Kiro agent asked to do and shows what two permissions.yaml rule sets would have decided for each request.';
export const EMPTY_HOW = 'Pick a file, drop a file here, or load the bundled sample, then edit rule A and rule B and watch where they first differ.';

// The sample that the primary button loads: the Incident when the export has it, else the first one.
export const primaryOf = (samples: readonly SampleChoice[]): SampleChoice | undefined => samples.find((s) => isIncident(s.id)) ?? samples[0];
export const primaryName = (s: SampleChoice): string => (isIncident(s.id) ? 'Load the Incident' : `Load ${s.title}`);

// The part of a drag event that the handlers read.
interface DragLike {
  preventDefault(): void;
  readonly dataTransfer?: DataTransfer | null;
}

// Pick, drop and sample choice all end in the same handlers (1.2, 1.12). The session line shows counts as plain text,
// not as links: the records themselves are Autopsy's work (1.7).
export function Loader(p: LoaderProps) {
  const [dragging, setDragging] = useState(false);
  // dragenter and dragleave fire for every child, so a counter says whether the pointer is still inside.
  const depth = useRef(0);
  const primary = useRef<HTMLButtonElement>(null);
  const { session } = p;

  // After "Close" the focus goes to the first thing of the empty state, not to the page.
  const wasOpen = useRef(session !== null);
  useEffect(() => {
    if (wasOpen.current && session === null) primary.current?.focus();
    wasOpen.current = session !== null;
  }, [session]);

  const take = (files: readonly File[]): void => {
    const [first, ...rest] = files;
    if (first === undefined) return;
    p.onFile(first);
    if (rest.length > 0) p.onIgnored(rest.map((f) => f.name));
  };

  const drop = {
    onDragEnter: (e: DragLike): void => {
      e.preventDefault();
      depth.current += 1;
      setDragging(true);
    },
    onDragOver: (e: DragLike): void => e.preventDefault(),
    onDragLeave: (): void => {
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setDragging(false);
    },
    onDrop: (e: DragLike): void => {
      e.preventDefault();
      depth.current = 0;
      setDragging(false);
      take([...(e.dataTransfer?.files ?? [])]);
    },
  };

  // The file picker: a button-looking label around a hidden input. The input keeps the keyboard and the name "Log file".
  const picker = (text: string, quiet: boolean): ComponentChildren => (
    <label class={`btn file-btn${quiet ? ' btn-quiet' : ''}`}>
      <Icon name="upload" />
      <span>{text}</span>
      <input
        type="file"
        class="file-input"
        aria-label="Log file"
        onChange={(e) => {
          const input = e.currentTarget;
          take([...(input.files ?? [])]);
          input.value = '';
        }}
      />
    </label>
  );

  const main = primaryOf(p.samples);
  const dragProps = { role: 'group' as const, 'aria-label': 'Drop target', 'data-dragging': dragging ? 'true' : 'false', ...drop };

  if (session === null) {
    return (
      <section class="loader loader-empty" aria-label="Load a log" aria-busy={p.busy}>
        <div class={`drop-target empty-state${dragging ? ' is-dragging' : ''}`} {...dragProps}>
          <p class="empty-lead">{EMPTY_LEAD}</p>
          <p class="empty-how">{dragging ? 'Release to load the first file.' : EMPTY_HOW}</p>
          <div class="empty-actions">
            {main === undefined ? null : (
              <button type="button" class="target btn-primary" ref={primary} onClick={() => p.onSample(main.id)}>
                {primaryName(main)}
              </button>
            )}
            {picker('Open a log file', false)}
          </div>
          <ul class="samples">
            {p.samples.map((s) => (
              <li key={s.id}>
                {s === main ? (
                  <span class="sample-title">{s.title}</span>
                ) : (
                  // The title is the button's text, once: the name reads "Load" and the title (1.13).
                  <button type="button" class="target btn-quiet" onClick={() => p.onSample(s.id)}>
                    <span class="sample-verb">Load</span> <span class="sample-title">{s.title}</span>
                  </button>
                )}{' '}
                <span class="provenance">{s.label}</span>
              </li>
            ))}
          </ul>
        </div>
        {p.busy ? <p role="status">Loading. The log that is open stays on screen until the new one is ready.</p> : null}
      </section>
    );
  }

  return (
    <section class="loader file-bar" aria-label="Load a log" aria-busy={p.busy}>
      <div class={`drop-target file-bar-row${dragging ? ' is-dragging' : ''}`} {...dragProps}>
        <div class="session-line" id="session-line" tabIndex={-1}>
          <p class="session-facts">
            <strong class="file-name">{session.label}</strong>
            {p.provenance === null ? null : <span class="provenance">{p.provenance}</span>}
            <span class="stat">
              format used <b>{FORMAT_NAMES[session.format]}</b>
            </span>{' '}
            {p.requestCount === null ? null : (
              <span class="stat">
                <b>{p.requestCount}</b> requests
              </span>
            )}{' '}
            <span class="stat">
              rejected records <b>{session.counts.rejected}</b>
            </span>{' '}
            <span class="stat">
              unrecognized events <b>{session.counts.unrecognized}</b>
            </span>{' '}
            <span class="stat">
              warnings <b>{session.counts.warnings}</b>
            </span>
          </p>
          {session.fellBack ? (
            <p class="fell-back">
              The content matched neither format, so it was read as a session file ({session.counts.rejected} rejected records).{' '}
              <button type="button" class="target" onClick={p.onRetry}>
                Retry as ACP stream
              </button>
            </p>
          ) : null}
          <p role="status" class="announce visually-hidden">
            {p.requestCount === null ? '' : `Loaded ${session.label}: ${p.requestCount} recorded requests`}
          </p>
        </div>
        <div class="file-bar-actions">
          {picker(dragging ? 'Release to load' : 'Open another log', true)}
          <details class="log-settings">
            <summary>
              Log settings
              <Icon name="chevron" class="icon-chevron" />
            </summary>
            <div class="settings-panel">
              <div class="setting">
                <span class="setting-name">Bundled samples</span>
                <ul class="samples">
                  {p.samples.map((s) => (
                    <li key={s.id}>
                      <button type="button" class="target" onClick={() => p.onSample(s.id)}>
                        {primaryName(s)}
                      </button>{' '}
                      <span class="provenance">{s.label}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <label class="setting">
                <span class="setting-name">Format</span>
                <span class="select-wrap">
                  <select value={p.formatOverride ?? ''} onChange={(e) => p.onFormat(e.currentTarget.value === '' ? null : (e.currentTarget.value as Format))}>
                    {FORMAT_CHOICES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <Icon name="chevron" />
                </span>
              </label>
              <div class="setting root-field">
                <label>
                  <span class="setting-name">Workspace root of the recorded run</span>
                  <input type="text" value={p.workspaceRoot} placeholder="empty: use the root the log shows, if any" onInput={(e) => p.onRoot(e.currentTarget.value)} />
                </label>
                {p.rootHint ? <p class="hint">Some rows need a workspace root to be assessed. Enter the root of the recorded run.</p> : null}
              </div>
            </div>
          </details>
          <button type="button" class="target btn-quiet" onClick={p.onClose}>
            <Icon name="close" />
            Close
          </button>
        </div>
      </div>
      {p.busy ? <p role="status">Loading. The log that is open stays on screen until the new one is ready.</p> : null}
    </section>
  );
}
