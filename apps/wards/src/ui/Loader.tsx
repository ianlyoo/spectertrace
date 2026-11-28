import { useRef, useState } from 'preact/hooks';
import type { Format } from '../core';
import type { LoadedSession } from '../load/session';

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
}

const FORMAT_NAMES = { 'session-jsonl': 'Session JSONL', 'acp-stream': 'ACP stream' } as const;
const FORMAT_CHOICES: ReadonlyArray<{ value: Format | ''; label: string }> = [
  { value: '', label: 'Auto' },
  { value: 'session-jsonl', label: 'Session JSONL' },
  { value: 'acp-stream', label: 'ACP stream' },
];

// Pick, drop and sample choice all end in the same handlers (1.2, 1.12). The session line shows counts as plain text,
// not as links: the records themselves are Autopsy's work (1.7).
export function Loader(p: LoaderProps) {
  const [dragging, setDragging] = useState(false);
  // dragenter and dragleave fire for every child, so a counter says whether the pointer is still inside.
  const depth = useRef(0);
  const { session } = p;

  const take = (files: readonly File[]): void => {
    const [first, ...rest] = files;
    if (first === undefined) return;
    p.onFile(first);
    if (rest.length > 0) p.onIgnored(rest.map((f) => f.name));
  };

  return (
    <section class="loader" aria-label="Load a log" aria-busy={p.busy}>
      <div
        class={`drop-target${dragging ? ' is-dragging' : ''}`}
        role="group"
        aria-label="Drop target"
        data-dragging={dragging ? 'true' : 'false'}
        onDragEnter={(e) => {
          e.preventDefault();
          depth.current += 1;
          setDragging(true);
        }}
        onDragOver={(e) => e.preventDefault()}
        onDragLeave={() => {
          depth.current = Math.max(0, depth.current - 1);
          if (depth.current === 0) setDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          depth.current = 0;
          setDragging(false);
          take([...(e.dataTransfer?.files ?? [])]);
        }}
      >
        <p>{dragging ? 'Release to load the first file.' : 'Drop a log file here, or pick one.'}</p>
        <label>
          Log file{' '}
          <input
            type="file"
            onChange={(e) => {
              const input = e.currentTarget;
              take([...(input.files ?? [])]);
              input.value = '';
            }}
          />
        </label>
      </div>

      <div class="samples">
        <h3>Bundled samples</h3>
        <ul>
          {p.samples.map((s) => (
            <li key={s.id}>
              <button type="button" class="target" onClick={() => p.onSample(s.id)}>
                {s.title}
              </button>{' '}
              <span class="provenance">{s.label}</span>
            </li>
          ))}
        </ul>
      </div>

      <label>
        Format{' '}
        <select value={p.formatOverride ?? ''} onChange={(e) => p.onFormat(e.currentTarget.value === '' ? null : (e.currentTarget.value as Format))}>
          {FORMAT_CHOICES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </label>

      {p.busy ? <p role="status">Loading. The log that is open stays on screen until the new one is ready.</p> : null}

      {session === null ? null : (
        <div class="session-line" id="session-line" tabIndex={-1}>
          <p>
            <strong>{session.label}</strong>
            {p.provenance === null ? null : (
              <>
                {' '}
                <span class="provenance">{p.provenance}</span>
              </>
            )}
            : format used {FORMAT_NAMES[session.format]}; rejected records {session.counts.rejected}, unrecognized events {session.counts.unrecognized}, warnings {session.counts.warnings}.
          </p>
          {session.fellBack ? (
            <p>
              The content matched neither format, so it was read as a session file ({session.counts.rejected} rejected records).{' '}
              <button type="button" class="target" onClick={p.onRetry}>
                Retry as ACP stream
              </button>
            </p>
          ) : null}
          <p role="status" class="announce">
            {p.requestCount === null ? '' : `Loaded ${session.label}: ${p.requestCount} recorded requests`}
          </p>
        </div>
      )}

      <div class="root-field">
        <label>
          Workspace root of the recorded run{' '}
          <input type="text" value={p.workspaceRoot} placeholder="empty: use the root the log shows, if any" onInput={(e) => p.onRoot(e.currentTarget.value)} />
        </label>
        {p.rootHint ? <p class="hint">Some rows need a workspace root to be assessed. Enter the root of the recorded run.</p> : null}
      </div>
    </section>
  );
}
