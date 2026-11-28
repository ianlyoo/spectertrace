import type { View } from '../model/view';
import { pointText } from '../model/point';
import { UNKNOWN_LABEL } from '../model/strip';
import { ResultRow } from './ResultRow';
import { Summary } from './Summary';

export interface ResultsTableProps {
  readonly view: View;
  readonly headless: boolean;
}

// 6.10: the wording of the evaluator's note on a non-interactive run.
export const HEADLESS_CAPTION =
  "In a non-interactive run Kiro raises the permission request and cancels it because nobody could answer, so the call does not run. This is neither a rule's deny nor a person's rejection.";
export const NO_REQUESTS_TEXT = 'No recorded requests in this session.';

// The summary, the caption while Headless is on, and a real table with one row per recorded request (4.1).
export function ResultsTable({ view, headless }: ResultsTableProps) {
  const { rows, point, hasRecorded } = view;
  const columns = hasRecorded ? 4 : 3;
  const body = rows.flatMap((row) => {
    const out = [<ResultRow key={row.index} row={row} showRecorded={hasRecorded} pointText={row.isPoint && point !== null ? pointText(point) : null} />];
    if (row.isPoint && row.index < rows.length - 1) {
      out.push(
        <tr key="band" class="band-row" role="row" data-band="true">
          <td role="cell" colSpan={columns} class="band">
            {UNKNOWN_LABEL}
          </td>
        </tr>,
      );
    }
    return out;
  });
  return (
    <div class="results">
      <Summary summary={view.summary} hasPoint={point !== null} />
      {headless ? <p class="headless-caption">{HEADLESS_CAPTION}</p> : null}
      {rows.length === 0 ? <p class="no-requests">{NO_REQUESTS_TEXT}</p> : null}
      <table class="results-table" role="table" aria-label="Verdicts for each recorded request">
        <thead>
          <tr role="row">
            <th scope="col" role="columnheader">
              Request
            </th>
            <th scope="col" role="columnheader">
              A
            </th>
            <th scope="col" role="columnheader">
              B
            </th>
            {hasRecorded ? (
              <th scope="col" role="columnheader">
                Recorded in the log
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>{body}</tbody>
      </table>
    </div>
  );
}
