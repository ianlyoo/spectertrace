import { Component } from 'preact';
import type { SourcePointer } from '../core';
import { POINT_TEXT_DIFFER } from '../model/point';
import type { RowView } from '../model/view';
import { VerdictChip, WhyBody } from './VerdictCell';

export interface ResultRowProps {
  readonly row: RowView;
  readonly showRecorded: boolean;
  // The point's own text, for the point row only.
  readonly pointText: string | null;
  // The number of columns, for the full-width explanation row.
  readonly columns: number;
}

export const sourceText = (p: SourcePointer): string => `${p.unit === 'line' ? 'line' : 'stream index'} ${p.position} of ${p.label}`;

// "write to /path" becomes a muted verb and a mono path. Other wordings stay whole. The two parts join to the words.
const SPLIT = /^(write to|read from|read|run|\S+ call on) (.+)$/s;
const ADDS = /^(.*?)( \(adds .*\))?$/s;
export function splitRequest(words: string): { verb: string; rest: string; extra: string } | null {
  const m = SPLIT.exec(words);
  if (m === null) return null;
  const tail = ADDS.exec(m[2] as string);
  return { verb: `${m[1]} `, rest: tail?.[1] ?? (m[2] as string), extra: tail?.[2] ?? '' };
}

interface RowState {
  readonly openA: boolean;
  readonly openB: boolean;
}

// One Result row and, under it, a full-width explanation row that opens from either verdict chip. It re-renders only
// when its row view or its own state changes, and `buildView` reuses an unchanged row view, so an edit that changes
// ten rows renders ten rows. The explicit roles keep the table semantics when the row becomes a card.
export class ResultRow extends Component<ResultRowProps, RowState> {
  override state: RowState = { openA: false, openB: false };

  override shouldComponentUpdate(next: ResultRowProps, nextState: RowState): boolean {
    return (
      next.row !== this.props.row ||
      next.showRecorded !== this.props.showRecorded ||
      next.pointText !== this.props.pointText ||
      next.columns !== this.props.columns ||
      nextState.openA !== this.state.openA ||
      nextState.openB !== this.state.openB
    );
  }

  override render({ row, showRecorded, pointText, columns }: ResultRowProps, { openA, openB }: RowState) {
    const classes = ['result-row', row.isPoint ? 'point-row' : '', row.dimmed ? 'dimmed' : '', row.differs ? 'differs' : ''].filter((c) => c !== '').join(' ');
    const parts = splitRequest(row.request);
    return (
      <>
        <tr class={classes} role="row" tabIndex={-1} id={`row-${row.index}`} data-row-index={row.index} data-point={row.isPoint ? 'true' : undefined} data-dimmed={row.dimmed ? 'true' : undefined}>
          <td role="cell" class="num-cell">
            {row.index + 1}
          </td>
          <th scope="row" role="rowheader">
            <span class="cell-label">Request {row.index + 1}</span>
            <span class="request-words">
              {parts === null ? (
                row.request
              ) : (
                <>
                  <span class="request-verb">{parts.verb}</span>
                  <span class="request-path">{parts.rest}</span>
                  {parts.extra === '' ? null : <span class="request-adds">{parts.extra}</span>}
                </>
              )}
            </span>
            <small class="source-pointer">{sourceText(row.source)}</small>
            {/* The point's own marker already says that A and B differ (4.11). */}
            {row.differs && pointText !== POINT_TEXT_DIFFER ? <span class="badge">differs</span> : null}
            {pointText === null ? null : <span class="point-text">{pointText}</span>}
            {row.comparable || row.notComparableReason === null ? null : <small class="not-comparable">not comparable: {row.notComparableReason}</small>}
          </th>
          <td role="cell">
            <span class="cell-label">A</span>
            <div class="verdict-cell">
              <VerdictChip cell={row.a} side="A" rowIndex={row.index} open={openA} onToggle={() => this.setState({ openA: !openA })} />
            </div>
          </td>
          <td role="cell">
            <span class="cell-label">B</span>
            <div class="verdict-cell">
              <VerdictChip cell={row.b} side="B" rowIndex={row.index} open={openB} onToggle={() => this.setState({ openB: !openB })} />
            </div>
          </td>
          {showRecorded ? (
            <td role="cell">
              <span class="cell-label">Recorded in the log</span>
              <span class={`recorded recorded-${row.recorded.kind}`}>{row.recorded.label}</span>
            </td>
          ) : null}
        </tr>
        <tr class="why-row" role="row" hidden={!openA && !openB}>
          <td role="cell" colSpan={columns}>
            <div class="why-grid">
              <WhyBody cell={row.a} side="A" rowIndex={row.index} open={openA} named />
              <WhyBody cell={row.b} side="B" rowIndex={row.index} open={openB} named />
            </div>
          </td>
        </tr>
      </>
    );
  }
}
