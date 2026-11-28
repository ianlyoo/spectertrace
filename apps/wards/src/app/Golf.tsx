// The Permission Golf screen (Requirement 14, design 7.3). Its state lives here, in memory: the chosen run, the rule
// text, the mode and the kept attempts. Nothing is stored (14.7), and the comparison's state is not touched (14.8).
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Mode } from '../core';
import { attemptOf, scoreGolf, sortAttempts } from '../model/golf';
import type { Attempt } from '../model/golf';
import { GOLF_ENTRIES, golfFixture } from '../model/golf-fixtures';
import { parseCandidate } from '../rules/candidate';
import { AttemptList, GOLF_INTRO, GolfRows, GolfScoreView, HoleChooser } from '../ui/GolfBoard';
import { HeadlessToggle } from '../ui/HeadlessToggle';
import { RuleEditor } from '../ui/RuleEditor';
import { useDebounced } from './useDebounced';

export const GOLF_EDITOR_LABEL = 'Your rules (permissions.yaml)';

export function Golf() {
  const [hole, setHole] = useState<string>(GOLF_ENTRIES[0]?.id ?? '');
  const [text, setText] = useState('');
  const [headless, setHeadless] = useState(false);
  const [kept, setKept] = useState<Readonly<Record<string, readonly Attempt[]>>>({});
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  const settled = useDebounced(text);
  const candidate = useMemo(() => parseCandidate('Golf', settled, null), [settled]);
  const mode: Mode = headless ? 'headless' : 'interactive';
  const fixture = golfFixture(hole);
  const score = useMemo(() => scoreGolf(fixture, candidate.ruleSet, mode), [fixture, candidate, mode]);
  const attempts = kept[hole] ?? [];
  const keep = (): void => setKept({ ...kept, [hole]: [...attempts, attemptOf(attempts.length, settled, score)] });

  // The fewest strokes of a solution, for each run: the kept attempts, and the play in front of the player for this run.
  const best: Record<string, number | undefined> = {};
  for (const [id, list] of Object.entries(kept)) {
    const solved = sortAttempts(list).find((x) => x.solution);
    if (solved !== undefined) best[id] = solved.strokes;
  }
  if (score.solution) best[hole] = Math.min(best[hole] ?? score.strokes, score.strokes);

  return (
    <section class="region region-golf" id="golf" aria-labelledby="golf-heading">
      <h2 id="golf-heading" tabIndex={-1} ref={heading}>
        Permission Golf
      </h2>
      <p class="golf-intro">{GOLF_INTRO}</p>
      <div class="golf-layout">
        <div class="golf-left">
          <HoleChooser entries={GOLF_ENTRIES} current={hole} onChoose={setHole} best={best} />
          <RuleEditor candidate={candidate} text={text} onText={setText} label={GOLF_EDITOR_LABEL} />
          <button type="button" class="target golf-keep" onClick={keep}>
            Keep this attempt
          </button>
          <div class="golf-attempts-box">
            <h3>Kept attempts</h3>
            <AttemptList attempts={sortAttempts(attempts)} par={fixture.entry.par} onUse={setText} />
          </div>
        </div>
        <div class="golf-right">
          <div class="golf-mode">
            <HeadlessToggle checked={headless} onChange={setHeadless} />
          </div>
          <GolfScoreView score={score} />
          <h3>Requests in {fixture.entry.name}</h3>
          <GolfRows score={score} events={fixture.events} candidate={candidate} />
        </div>
      </div>
    </section>
  );
}
