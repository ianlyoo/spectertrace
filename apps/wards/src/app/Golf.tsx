// The Permission Golf screen (Requirement 14, design 7.3). Its state lives in the app state, like the comparison's: the
// chosen run, its rule text, the mode, the kept attempts and the best score of each run (14.9). A tab switch unmounts this
// screen, so nothing may live in it. Nothing is stored (14.7), and the comparison's state is not touched (14.8).
import { useEffect, useMemo, useRef } from 'preact/hooks';
import type { Dispatch } from 'preact/hooks';
import type { Mode } from '../core';
import { attemptOf, scoreGolf, sortAttempts } from '../model/golf';
import { GOLF_ENTRIES, golfFixture } from '../model/golf-fixtures';
import { parseCandidate } from '../rules/candidate';
import { AttemptList, GOLF_INTRO, GolfRows, GolfScoreView, HoleChooser } from '../ui/GolfBoard';
import { HeadlessToggle } from '../ui/HeadlessToggle';
import { RuleEditor } from '../ui/RuleEditor';
import { EMPTY_HOLE } from './state';
import type { Action, GolfState } from './state';
import { useDebouncedFor } from './useDebounced';

export const GOLF_EDITOR_LABEL = 'Your rules (permissions.yaml)';

export interface GolfProps {
  readonly golf: GolfState;
  readonly dispatch: Dispatch<Action>;
}

export function Golf({ golf, dispatch }: GolfProps) {
  const hole = golf.hole === '' ? (GOLF_ENTRIES[0]?.id ?? '') : golf.hole;
  const mine = golf.holes[hole] ?? EMPTY_HOLE;
  const { text } = mine;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  const settled = useDebouncedFor(hole, text);
  const candidate = useMemo(() => parseCandidate('Golf', settled, null), [settled]);
  const headless = golf.headless;
  const mode: Mode = headless ? 'headless' : 'interactive';
  const fixture = golfFixture(hole);
  const score = useMemo(() => scoreGolf(fixture, candidate.ruleSet, mode), [fixture, candidate, mode]);
  const attempts = mine.kept;
  const keep = (): void => dispatch({ type: 'golfKeep', hole, attempt: attemptOf(0, settled, score) });

  // A solution that the player has seen counts for the run's best, even if the text is changed afterwards.
  useEffect(() => {
    if (score.solution) dispatch({ type: 'golfSolved', hole, strokes: score.strokes });
  }, [hole, score.solution, score.strokes, dispatch]);
  const best: Record<string, number | undefined> = {};
  for (const [id, h] of Object.entries(golf.holes)) if (h.best !== null) best[id] = h.best;
  if (score.solution) best[hole] = Math.min(best[hole] ?? score.strokes, score.strokes);

  return (
    <section class="region region-golf" id="golf" aria-labelledby="golf-heading">
      <h2 id="golf-heading" tabIndex={-1} ref={heading}>
        Permission Golf
      </h2>
      <p class="golf-intro">{GOLF_INTRO}</p>
      <div class="golf-layout">
        <div class="golf-left">
          <HoleChooser entries={GOLF_ENTRIES} current={hole} onChoose={(id) => dispatch({ type: 'golfChoose', hole: id })} best={best} />
          <RuleEditor candidate={candidate} text={text} onText={(next) => dispatch({ type: 'golfText', hole, text: next })} label={GOLF_EDITOR_LABEL} syntaxOpen />
          <button type="button" class="target golf-keep" onClick={keep}>
            Keep this attempt
          </button>
          <div class="golf-attempts-box">
            <h3>Kept attempts</h3>
            <AttemptList attempts={sortAttempts(attempts)} par={fixture.entry.par} onUse={(used) => dispatch({ type: 'golfText', hole, text: used })} />
          </div>
        </div>
        <div class="golf-right">
          <div class="golf-mode">
            <HeadlessToggle checked={headless} onChange={(value) => dispatch({ type: 'golfMode', headless: value })} />
          </div>
          <GolfScoreView score={score} />
          <h3>Requests in {fixture.entry.name}</h3>
          <GolfRows key={hole} score={score} events={fixture.events} candidate={candidate} />
        </div>
      </div>
    </section>
  );
}
