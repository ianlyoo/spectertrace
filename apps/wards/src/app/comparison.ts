// The derived values of design 3.2, in order: debounced texts, Candidates, Core's result, the view. All of it is a pure
// function of the state; the hook only memoizes it.
import { useMemo, useRef } from 'preact/hooks';
import { diverge } from '../core';
import type { DivergenceResult, Mode } from '../core';
import type { LoadedSession } from '../load/session';
import { rootHint, rootOption } from '../model/root';
import { buildView } from '../model/view';
import type { View } from '../model/view';
import { parseCandidate } from '../rules/candidate';
import type { Candidate, Name } from '../rules/candidate';
import { useDebounced } from './useDebounced';

function useCandidate(name: Name, text: string): Candidate {
  const previous = useRef<Candidate | null>(null);
  const candidate = useMemo(() => parseCandidate(name, text, previous.current), [name, text]);
  previous.current = candidate;
  return candidate;
}

export interface Comparison {
  readonly a: Candidate;
  readonly b: Candidate;
  readonly result: DivergenceResult | null;
  readonly view: View | null;
  readonly mode: Mode;
  readonly rootHint: boolean;
}

export interface ComparisonInput {
  readonly session: LoadedSession | null;
  readonly textA: string;
  readonly textB: string;
  readonly headless: boolean;
  readonly workspaceRoot: string;
}

export function useComparison({ session, textA, textB, headless, workspaceRoot }: ComparisonInput): Comparison {
  const a = useCandidate('A', useDebounced(textA));
  const b = useCandidate('B', useDebounced(textB));
  const root = useDebounced(workspaceRoot.trim());
  const mode: Mode = headless ? 'headless' : 'interactive';
  const result = useMemo(
    () => (session === null ? null : diverge({ a: a.ruleSet, b: b.ruleSet, events: session.events, mode, ...rootOption(root) })),
    [session, a.ruleSet, b.ruleSet, mode, root],
  );
  const previous = useRef<View | null>(null);
  const view = useMemo(() => (session === null || result === null ? null : buildView({ session, a, b, result, mode, previous: previous.current })), [session, a, b, result, mode]);
  previous.current = view;
  return { a, b, result, view, mode, rootHint: result !== null && rootHint(result.rows) };
}
