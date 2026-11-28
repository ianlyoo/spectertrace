import type { Summary as SummaryView } from '../model/view';

export interface SummaryProps {
  readonly summary: SummaryView;
  readonly hasPoint: boolean;
}

export const NO_POINT_TEXT = 'no point where A and B differ';

// The sentences of Requirement 5 over the counted rows only. It is a live region: the new sentence is announced after
// each recompute (11.10).
export function Summary({ summary, hasPoint }: SummaryProps) {
  const { headline, detail, reasons, counted } = summary;
  return (
    <div class="summary" role="status" aria-live="polite" aria-atomic="true">
      <p class="headline">{headline}</p>
      {detail === '' ? null : <p class="counts">{detail}</p>}
      {reasons === '' ? null : <p class="reasons">Not comparable by reason: {reasons}</p>}
      {counted.n > 0 && !hasPoint ? <p class="no-point">{NO_POINT_TEXT}</p> : null}
    </div>
  );
}
