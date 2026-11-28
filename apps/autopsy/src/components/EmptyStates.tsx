import type { EmptyState } from '../app/view';
import type { Format, SessionModel } from '../session/build';
import { FORMAT_NAME } from './SessionSummary';

export interface EmptyStatesProps {
  readonly kind: Exclude<EmptyState, null>;
  readonly session: SessionModel | null;
  readonly onFormat: (format: Format) => void;
}

export function EmptyStates({ kind, session, onFormat }: EmptyStatesProps) {
  if (kind === 'no-session' || session === null) return <p class="timeline-empty">Open a file or choose a sample to see its timeline.</p>;
  const other: Format = session.format === 'acp-stream' ? 'session-jsonl' : 'acp-stream';
  const c = session.counts;
  switch (kind) {
    case 'empty-file':
      return <p class="timeline-empty">The file is empty. It has no events.</p>;
    case 'whitespace-only':
      return <p class="timeline-empty">The file has only blank lines. It has no events. The blank lines are listed under Issues.</p>;
    case 'all-rejected':
      return (
        <div class="timeline-empty">
          <p>
            No line could be read as an event in the {FORMAT_NAME[session.format]} format. {c.rejected} lines were rejected. They are listed under Issues.
          </p>
          <button type="button" onClick={() => onFormat(other)}>
            Try as {FORMAT_NAME[other]}
          </button>
        </div>
      );
    default:
      return (
        <p class="timeline-empty">
          This session has no events: {c.rejected} rejected, {c.unrecognized} unrecognized, {c.warnings} warnings, {c.blankLines} blank lines. Anything found is listed under Issues.
        </p>
      );
  }
}
