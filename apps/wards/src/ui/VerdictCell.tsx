import { useState } from 'preact/hooks';
import type { CellView } from '../model/verdict';
import { VerdictIcon } from './icons';

export interface VerdictCellProps {
  readonly cell: CellView;
  // "A" or "B", and the row index: they make the disclosure's id unique.
  readonly side: 'A' | 'B';
  readonly rowIndex: number;
}

export const INVALID_PRESENT_TEXT = 'made with an invalid rule present';
export const UNMODELLED_PRESENT_TEXT = 'unmodelled content was not assessed';

// One verdict: the label, a glyph and a border style (not colour alone), and a "why" disclosure that holds the
// deciding rule and Core's reason (4.7). The text is Core's and the log's, rendered as text.
export function VerdictCell({ cell, side, rowIndex }: VerdictCellProps) {
  const [open, setOpen] = useState(false);
  const id = `why-${rowIndex}-${side}`;
  return (
    <div class="verdict-cell">
      <span class={`verdict tone-${cell.tone} ${cell.glyph} ${cell.border}`} data-word={cell.word}>
        <VerdictIcon glyph={cell.glyph} />
        <span class="verdict-label">{cell.label}</span>
        {cell.invalidRulesPresent ? <small class="flag"> ({INVALID_PRESENT_TEXT})</small> : null}
        {cell.unmodelledPresent ? <small class="flag"> ({UNMODELLED_PRESENT_TEXT})</small> : null}
      </span>{' '}
      <button type="button" class="why target btn-quiet" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        why
      </button>
      <div id={id} class="why-body" hidden={!open}>
        <p>Decided by: {cell.decidedBy}</p>
        {cell.rule === null ? null : <pre class="rule-as-written">{cell.rule.text}</pre>}
        {cell.ruleEffectText === null ? null : <p>{cell.ruleEffectText}</p>}
        {cell.gloss === null ? null : <p>{cell.gloss}</p>}
        <p>{cell.reason}</p>
      </div>
    </div>
  );
}
