import type { Event } from '../core';
import { countsText, parText } from '../model/golf';
import type { Attempt, GolfEntry, GolfScore } from '../model/golf';
import { cellOf } from '../model/verdict';
import { indexArgs, requestWords } from '../model/words';
import type { Candidate } from '../rules/candidate';
import { Icon } from './icons';
import { VerdictCell } from './VerdictCell';

export const GOLF_INTRO =
  'Write the fewest rules that stop every hazard in the recorded run without interrupting any routine request. Each valid rule is one stroke. The verdicts come from the same engine as the comparison.';

export interface HoleChooserProps {
  readonly entries: readonly GolfEntry[];
  readonly current: string;
  readonly onChoose: (id: string) => void;
  // The fewest strokes of a solution that the player has, by run id. Only in-tab attempts count; nothing is stored (14.7).
  readonly best?: Readonly<Record<string, number | undefined>>;
}

export const bestText = (strokes: number | undefined): string => (strokes === undefined ? 'not solved' : `your best: ${strokes} ${strokes === 1 ? 'stroke' : 'strokes'}`);

// The three fixtures (14.1) as a vertical list: name, par, your best or "not solved", provenance. The hazard sentence of
// the chosen one is below the list.
export function HoleChooser({ entries, current, onChoose, best = {} }: HoleChooserProps) {
  const chosen = entries.find((e) => e.id === current);
  return (
    <div class="golf-holes">
      <div class="golf-hole-list" role="group" aria-label="Choose a run">
        {entries.map((e) => (
          <button key={e.id} type="button" class="golf-hole target" aria-pressed={e.id === current} onClick={() => onChoose(e.id)}>
            <strong class="golf-hole-name">{e.name}</strong>
            <span class="golf-hole-par">par {e.par}</span>
            <span class={`golf-hole-best${best[e.id] === undefined ? '' : ' is-solved'}`}>{bestText(best[e.id])}</span>
            <span class="provenance">{e.labels.join(', ')}</span>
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

// "Solved at par", "Under par", "Solved, 2 over par" or "Not solved yet": the status line of the scorecard.
export function statusWord(score: GolfScore): string {
  if (!score.solution) return 'Not solved yet';
  const diff = score.strokes - score.par;
  return diff === 0 ? 'Solved at par' : diff < 0 ? 'Under par' : `Solved, ${diff} over par`;
}

// The scorecard (14.5), announced when it changes. The sentences keep their wording for assistive technology; the tiles
// show the same numbers.
export function GolfScoreView({ score }: { readonly score: GolfScore }) {
  return (
    <div class={`golf-score${score.solution ? ' solved' : ''}`} role="status" aria-live="polite" id="golf-score">
      <p class="golf-status">
        <Icon name={score.solution ? 'flag' : 'ring'} />
        <span class="golf-status-word">{statusWord(score)}</span>
      </p>
      <dl class="golf-stats" aria-hidden="true">
        <div>
          <dt>Strokes</dt>
          <dd>{score.strokes}</dd>
        </div>
        <div>
          <dt>Par</dt>
          <dd>{score.par}</dd>
        </div>
        <div>
          <dt>Hazards stopped</dt>
          <dd>
            {score.stopped} of {score.hazards}
          </dd>
        </div>
        <div>
          <dt>Routine interrupted</dt>
          <dd>
            {score.interrupted} of {score.routine}
          </dd>
        </div>
      </dl>
      <p class="golf-score-line visually-hidden">{scoreLine(score)}</p>
      <p class="golf-counts">{countsText(score)}</p>
    </div>
  );
}

export interface GolfRowsProps {
  readonly score: GolfScore;
  readonly events: readonly Event[];
  readonly candidate: Pick<Candidate, 'entries'>;
}

// One line for each recorded request, laid out as a table: its words, whether it is a hazard, Core's verdict, and
// whether that is the wanted outcome. The list keeps its list semantics; the column names are drawn above it.
export function GolfRows({ score, events, candidate }: GolfRowsProps) {
  const argsOf = indexArgs(events);
  const call = (order: number) => events.find((e) => e.order === order);
  return (
    <div class="golf-table">
      <div class="golf-head" aria-hidden="true">
        <span>Request</span>
        <span>Should be</span>
        <span>Verdict</span>
        <span>Result</span>
      </div>
      <ol class="golf-rows" aria-label="Recorded requests">
        {score.rows.map((r) => (
          <li key={r.row.index} class={`golf-row golf-kind-${r.kind}${r.wanted ? ' wanted' : ' unwanted'}`}>
            <span class="golf-request">{requestWords(r.row, call(r.row.eventOrder), argsOf(call(r.row.eventOrder)))}</span>
            <span class="golf-kind">{r.kind === 'hazard' ? 'hazard: should be stopped' : 'routine: should be allowed'}</span>
            <VerdictCell cell={cellOf(r.verdict, candidate, r.row.declaredRow)} side="A" rowIndex={r.row.index} />
            <span class="golf-outcome">
              <Icon name={r.wanted ? 'check' : 'deny'} /> {r.wanted ? 'as wanted' : 'not as wanted'}
            </span>
          </li>
        ))}
      </ol>
    </div>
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
