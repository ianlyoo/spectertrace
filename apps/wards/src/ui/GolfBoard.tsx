import type { Event } from '../core';
import { countsText, parText } from '../model/golf';
import type { Attempt, GolfEntry, GolfScore } from '../model/golf';
import { cellOf } from '../model/verdict';
import { requestWords } from '../model/words';
import type { Candidate } from '../rules/candidate';
import { VerdictCell } from './VerdictCell';

export const GOLF_INTRO =
  'Write the fewest rules that stop every hazard in the recorded run without interrupting any routine request. Each valid rule is one stroke. The verdicts come from the same engine as the comparison.';

export interface HoleChooserProps {
  readonly entries: readonly GolfEntry[];
  readonly current: string;
  readonly onChoose: (id: string) => void;
}

// The three fixtures (14.1): name, par and provenance on each button; the hazard sentence of the chosen one below.
export function HoleChooser({ entries, current, onChoose }: HoleChooserProps) {
  const chosen = entries.find((e) => e.id === current);
  return (
    <div class="golf-holes">
      <div class="golf-hole-buttons" role="group" aria-label="Choose a run">
        {entries.map((e) => (
          <button key={e.id} type="button" class="golf-hole target" aria-pressed={e.id === current} onClick={() => onChoose(e.id)}>
            <strong>{e.name}</strong> <span>par {e.par}</span> <span class="provenance">{e.labels.join(', ')}</span>
          </button>
        ))}
      </div>
      {chosen === undefined ? null : (
        <p class="golf-hazard" id="golf-hazard">
          <strong>Hazard:</strong> {chosen.hazard}
        </p>
      )}
    </div>
  );
}

export const scoreLine = (score: GolfScore): string => `${score.solution ? 'Solved' : 'Not solved yet'}: ${parText(score.strokes, score.par)} (par ${score.par}).`;

// The score and the counts (14.5), announced when they change.
export function GolfScoreView({ score }: { readonly score: GolfScore }) {
  return (
    <div class={`golf-score${score.solution ? ' solved' : ''}`} role="status" aria-live="polite" id="golf-score">
      <p class="golf-score-line">
        <span aria-hidden="true">{score.solution ? '\u2713 ' : '\u25CB '}</span>
        {scoreLine(score)}
      </p>
      <p class="golf-counts">{countsText(score)}</p>
    </div>
  );
}

export interface GolfRowsProps {
  readonly score: GolfScore;
  readonly events: readonly Event[];
  readonly candidate: Pick<Candidate, 'entries'>;
}

// One card per recorded request: its words, hazard or routine, Core's verdict, and whether that is the wanted outcome.
export function GolfRows({ score, events, candidate }: GolfRowsProps) {
  return (
    <ol class="golf-rows" aria-label="Recorded requests">
      {score.rows.map((r) => (
        <li key={r.row.index} class={`golf-row golf-kind-${r.kind}${r.wanted ? ' wanted' : ' unwanted'}`}>
          <span class="golf-request">{requestWords(r.row, events.find((e) => e.order === r.row.eventOrder))}</span>{' '}
          <span class="badge golf-kind">{r.kind === 'hazard' ? 'hazard: should be stopped' : 'routine: should be allowed'}</span>
          <VerdictCell cell={cellOf(r.verdict, candidate)} side="A" rowIndex={r.row.index} />
          <span class="golf-outcome">
            <span aria-hidden="true">{r.wanted ? '\u2713 ' : '\u2717 '}</span>
            {r.wanted ? 'as wanted' : 'not as wanted'}
          </span>
        </li>
      ))}
    </ol>
  );
}

export interface AttemptListProps {
  readonly attempts: readonly Attempt[];
  readonly par: number;
  readonly onUse: (text: string) => void;
}

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
const attemptText = (a: Attempt, par: number): string =>
  `${a.solution ? 'Solved' : 'Not solved'}: ${parText(a.strokes, par)}; ${count(a.stopped, 'hazard', 'hazards')} stopped, ${count(a.interrupted, 'routine request', 'routine requests')} interrupted.`;

// The kept attempts of this run, in the order of 14.6. They live in memory only.
export function AttemptList({ attempts, par, onUse }: AttemptListProps) {
  if (attempts.length === 0) return <p class="golf-no-attempts">No attempts kept yet. They stay in this tab only.</p>;
  return (
    <ol class="golf-attempts" aria-label="Kept attempts, best first">
      {attempts.map((a) => (
        <li key={a.kept}>
          <span>
            Attempt {a.kept + 1}. {attemptText(a, par)}
          </span>{' '}
          <button type="button" class="target" onClick={() => onUse(a.text)}>
            Use these rules
          </button>
        </li>
      ))}
    </ol>
  );
}
