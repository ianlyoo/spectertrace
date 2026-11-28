import type { RefObject } from 'preact';
import type { Format, SessionModel } from '../session/build';

export const FORMAT_NAME: Record<Format, string> = {
  'session-jsonl': 'Session JSONL',
  'acp-stream': 'ACP stream',
  'approval-log': 'Approval log',
};

export function formatText(session: Pick<SessionModel, 'format' | 'formatBasis'>): string {
  const name = FORMAT_NAME[session.format];
  if (session.formatBasis === 'fallback') return `${name} (assumed, content not recognized)`;
  return `${name} (${session.formatBasis})`;
}

export function countsText(c: SessionModel['counts']): string {
  return `${c.events} events, ${c.rejected} rejected, ${c.unrecognized} unrecognized, ${c.warnings} warnings, ${c.blankLines} blank lines`;
}

/** Provenance is for bundled samples only, and always one of the two allowed labels (3.3 to 3.5). */
export function ProvenanceBadge({ session }: { session: SessionModel }) {
  if (session.sample === null) return null;
  return <span class="provenance">{session.sample.provenance}</span>;
}

export interface SessionSummaryProps {
  readonly session: SessionModel | null;
  readonly headingRef: RefObject<HTMLHeadingElement | null>;
  readonly loadingLabel: string | null;
}

export function SessionSummary({ session, headingRef, loadingLabel }: SessionSummaryProps) {
  return (
    <div class="summary" id="summary">
      <div class="summary-title">
        <h2 id="summary-heading" tabIndex={-1} ref={headingRef}>
          {session === null ? 'No session open' : session.label}
        </h2>
        {session !== null ? <ProvenanceBadge session={session} /> : null}
      </div>
      {session !== null ? (
        <p class="summary-meta">
          <span class="format">Format: {formatText(session)}</span>
          <span class="counts">{countsText(session.counts)}</span>
          {session.runStatus === 'incomplete' || session.runStatus === 'error' ? (
            <span class="run-status">
              Run status: {session.runStatus}
              {session.runStatus === 'error' ? `. Recorded error: ${session.runError ?? 'none given'}` : '. The stream ended before the run finished.'}
            </span>
          ) : null}
          {session.unsupportedSchema !== null ? (
            <span class="unsupported">
              Unsupported ACP payload schema: found {session.unsupportedSchema.found ?? 'no payloadSchema field'}. No events were produced for that run.
            </span>
          ) : null}
          {session.notes.noHookRuns ? <span class="note">This log format may not record hook runs.</span> : null}
        </p>
      ) : null}
      {loadingLabel !== null ? (
        <p class="loading" aria-busy="true">
          Loading {loadingLabel}…
        </p>
      ) : null}
    </div>
  );
}
