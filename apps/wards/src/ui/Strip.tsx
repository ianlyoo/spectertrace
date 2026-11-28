import { useEffect, useRef, useState } from 'preact/hooks';
import type { Point } from '../model/point';
import { pointText } from '../model/point';
import { buildStrip } from '../model/strip';
import type { StripCell, StripRow } from '../model/strip';
import type { Tone } from '../model/verdict';
import { Icon } from './icons';

// A row may carry the tone of each side (a Result row does); a row without them draws neutral halves.
export type StripInput = StripRow & { readonly a?: { readonly tone: Tone }; readonly b?: { readonly tone: Tone } };

export interface StripProps {
  readonly rows: readonly StripInput[];
  readonly point: Point | null;
  // Called with the index of the Result row that the cell stands for. The caller moves focus to that row.
  readonly onActivate: (rowIndex: number) => void;
  // The number of cells that fit. Absent: measured from the container with a ResizeObserver; while unknown, one per row.
  readonly capacity?: number;
}

const CELL_MIN_WIDTH = 14;
// A cell shows its request number only when it is one row and has this much room.
const NUMBER_MIN_WIDTH = 30;

// The row that a cell leads to: for a group, the first row that has the cell's own label, else the first row.
function targetOf(cell: StripCell, rows: readonly StripInput[]): number {
  if (cell.dimmed || cell.from === cell.to) return cell.from;
  for (let i = cell.from; i <= cell.to; i += 1) {
    const r = rows[i];
    if (r === undefined) break;
    const label = r.differs ? 'differs' : r.comparable ? 'same' : 'not comparable';
    if (label === cell.label) return i;
  }
  return cell.from;
}

// A row of buttons with a roving tabindex: Tab enters, Left and Right move between cells, Enter and Space activate. It
// holds no selected state, no handle and no drag handling (7.8), and it has no detail panel.
export function Strip({ rows, point, onActivate, capacity }: StripProps) {
  const box = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState<number | null>(null);
  const [width, setWidth] = useState(0);
  const [focus, setFocus] = useState(0);

  useEffect(() => {
    const el = box.current;
    if (el === null || capacity !== undefined || typeof ResizeObserver === 'undefined') return undefined;
    const measure = (): void => {
      const width = el.clientWidth;
      setWidth(width);
      setMeasured(width > 0 ? Math.max(1, Math.floor(width / CELL_MIN_WIDTH)) : null);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [capacity]);

  const cells = buildStrip(rows, point, capacity ?? measured ?? Math.max(1, rows.length));
  const current = Math.min(focus, Math.max(0, cells.length - 1));
  const move = (to: number): void => {
    const next = Math.min(Math.max(to, 0), cells.length - 1);
    setFocus(next);
    box.current?.querySelectorAll<HTMLButtonElement>('button.strip-cell')[next]?.focus();
  };

  return (
    <div class="strip-wrap">
      <div
        ref={box}
        class="strip"
        role="group"
        aria-label="Divergence strip: one cell for each recorded request"
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            move(current + 1);
          } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            move(current - 1);
          }
        }}
      >
        {cells.map((cell, i) => (
          <button
            key={`${cell.from}-${cell.to}`}
            type="button"
            class={`strip-cell strip-${cell.label.replace(/ /g, '-')}${cell.isPoint ? ' is-point' : ''}${cell.dimmed ? ' is-dimmed' : ''}`}
            tabIndex={i === current ? 0 : -1}
            aria-label={cell.name}
            data-label={cell.label}
            onFocus={() => setFocus(i)}
            onClick={() => onActivate(targetOf(cell, rows))}
          >
            <span class="strip-halves" aria-hidden="true">
              <span class={`half half-${cell.dimmed ? 'unknown' : (rows[targetOf(cell, rows)]?.a?.tone ?? 'none')}`} />
              <span class={`half half-${cell.dimmed ? 'unknown' : (rows[targetOf(cell, rows)]?.b?.tone ?? 'none')}`} />
            </span>
            <span class="strip-foot" aria-hidden="true">
              {cell.isPoint ? <Icon name="caret" class="strip-caret" /> : null}
              {cell.from === cell.to && (cells.length === 0 || width / cells.length >= NUMBER_MIN_WIDTH) ? <span class="strip-num">{cell.from + 1}</span> : null}
            </span>
          </button>
        ))}
      </div>
      {point === null ? null : (
        <p class="strip-note">
          Divergence point, request {point.index + 1}: {pointText(point)}
        </p>
      )}
    </div>
  );
}
