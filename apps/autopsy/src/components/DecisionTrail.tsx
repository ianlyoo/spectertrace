import { RovingList } from './RovingList';
import type { DeciderCounts, TrailRow } from '../app/view';

export interface DecisionTrailProps {
  readonly rows: readonly TrailRow[];
  readonly counts: DeciderCounts;
  readonly onActivate: (eventIndex: number) => void;
}

const ANSWER_TEXT: Record<TrailRow['answer'], string> = {
  accepted: 'accepted',
  rejected: 'rejected',
  answered: 'answered',
  cancelled: 'cancelled, nobody could answer',
  unknown: 'answer not classified',
  pending: 'pending, answered later in the log',
  unresolved: 'unresolved, no answer recorded',
};

export function trailRowText(row: TrailRow): { question: string; answer: string; gates: string; decider: string } {
  return {
    question: `#${row.startOrder} ${row.question}`,
    answer: ANSWER_TEXT[row.answer],
    gates: row.gated !== null ? `gates ${row.gated}` : 'gates no tool call',
    decider: row.decider === null ? 'decider: none yet' : `decider: ${row.decider}`,
  };
}

export function DecisionTrail({ rows, counts, onActivate }: DecisionTrailProps) {
  return (
    <>
      <p class="trail-counts">
        user {counts.user}, policy {counts.policy}, unknown {counts.unknown}, unresolved {counts.unresolved}
      </p>
      {rows.length === 0 ? (
        <p class="trail-empty">No permission request at or before the cursor.</p>
      ) : (
        <RovingList
          id="trail"
          label="Decision trail"
          count={rows.length}
          onActivate={(i) => onActivate(rows[i]!.startOrder)}
          renderRow={(i) => {
            const t = trailRowText(rows[i]!);
            return (
              <>
                <span class="row-title">{t.question}</span>
                <span>{t.answer}</span>
                <span>
                  {t.gates}; {t.decider}
                </span>
              </>
            );
          }}
        />
      )}
    </>
  );
}
