import { Component } from 'preact';
import type { SourcePointer } from '../core';
import type { RowView } from '../model/view';
import { VerdictCell } from './VerdictCell';

export interface ResultRowProps {
  readonly row: RowView;
  readonly showRecorded: boolean;
  // The point's own text, for the point row only.
  readonly pointText: string | null;
}

export const sourceText = (p: SourcePointer): string => `${p.unit === 'line' ? 'line' : 'stream index'} ${p.position} of ${p.label}`;

// One Result row. It re-renders only when its row view changes, and `buildView` reuses an unchanged row view, so an edit
// that changes ten rows renders ten rows. The explicit roles keep the table semantics when the row becomes a card.
export class ResultRow extends Component<ResultRowProps> {
  override shouldComponentUpdate(next: ResultRowProps): boolean {
    return next.row !== this.props.row || next.showRecorded !== this.props.showRecorded || next.pointText !== this.props.pointText;
  }

  override render({ row, showRecorded, pointText }: ResultRowProps) {
    const classes = ['result-row', row.isPoint ? 'point-row' : '', row.dimmed ? 'dimmed' : '', row.differs ? 'differs' : ''].filter((c) => c !== '').join(' ');
    return (
      <tr class={classes} role="row" tabIndex={-1} id={`row-${row.index}`} data-row-index={row.index} data-point={row.isPoint ? 'true' : undefined} data-dimmed={row.dimmed ? 'true' : undefined}>
        <th scope="row" role="rowheader">
          <span class="cell-label">Request {row.index + 1}</span>
          <span class="request-words">{row.request}</span>
          <small class="source-pointer">{sourceText(row.source)}</small>
          {row.differs ? <span class="badge">differs</span> : null}
          {pointText === null ? null : <span class="point-text">{pointText}</span>}
          {row.comparable || row.notComparableReason === null ? null : <small class="not-comparable">not comparable: {row.notComparableReason}</small>}
        </th>
        <td role="cell">
          <span class="cell-label">A</span>
          <VerdictCell cell={row.a} side="A" rowIndex={row.index} />
        </td>
        <td role="cell">
          <span class="cell-label">B</span>
          <VerdictCell cell={row.b} side="B" rowIndex={row.index} />
        </td>
        {showRecorded ? (
          <td role="cell">
            <span class="cell-label">Recorded in the log</span>
            <span class={`recorded recorded-${row.recorded.kind}`}>{row.recorded.label}</span>
          </td>
        ) : null}
      </tr>
    );
  }
}
