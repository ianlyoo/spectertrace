import { useState } from 'preact/hooks';
import type { CellView } from '../model/verdict';
import { CheckedAgainst } from './CheckedAgainst';
import { Icon, VerdictIcon } from './icons';

export interface VerdictCellProps {
  readonly cell: CellView;
  // "A" or "B", and the row index: they make the disclosure's id unique.
  readonly side: 'A' | 'B';
  readonly rowIndex: number;
}

export const INVALID_PRESENT_TEXT = 'made with an invalid rule present';
export const UNMODELLED_PRESENT_TEXT = 'unmodelled content was not assessed';

export const whyId = (rowIndex: number, side: 'A' | 'B'): string => `why-${rowIndex}-${side}`;

export interface VerdictChipProps extends VerdictCellProps {
  readonly open: boolean;
  readonly onToggle: () => void;
}

// One verdict: an icon and the word on a tinted fill. The chip is also the disclosure button for "why" (4.7): it has
// `aria-expanded` and controls the explanation. The text is Core's and the log's, rendered as text.
export function VerdictChip({ cell, side, rowIndex, open, onToggle }: VerdictChipProps) {
  return (
    <button type="button" class={`verdict chip tone-${cell.tone} ${cell.glyph} ${cell.border}`} data-word={cell.word} aria-expanded={open} aria-controls={whyId(rowIndex, side)} onClick={onToggle}>
      <VerdictIcon glyph={cell.glyph} />
      <span class="verdict-label">{cell.label}</span>
      {cell.invalidRulesPresent ? <small class="flag"> ({INVALID_PRESENT_TEXT})</small> : null}
      {cell.unmodelledPresent ? <small class="flag"> ({UNMODELLED_PRESENT_TEXT})</small> : null}
      <Icon name="chevron" class="chip-chevron" />
    </button>
  );
}

export interface WhyBodyProps {
  readonly cell: CellView;
  readonly side: 'A' | 'B';
  readonly rowIndex: number;
  readonly open: boolean;
  // Name the rule set above the text (in the full-width row, where two bodies sit side by side).
  readonly named?: boolean;
}

// The explanation: the deciding rule, the effect the rule has under Headless, Core's reason.
export function WhyBody({ cell, side, rowIndex, open, named = false }: WhyBodyProps) {
  return (
    <div id={whyId(rowIndex, side)} class="why-body" hidden={!open}>
      {named ? <p class="why-side">Rule set {side}</p> : null}
      {cell.decidedBy === null ? null : <p>Decided by: {cell.decidedBy}</p>}
      {cell.rule === null ? null : <pre class="rule-as-written">{cell.rule.text}</pre>}
      {cell.ruleEffectText === null ? null : <p>{cell.ruleEffectText}</p>}
      {cell.gloss === null ? null : <p>{cell.gloss}</p>}
      <p>{cell.explanation}</p>
      {cell.declaredNote === null ? null : <p>{cell.declaredNote}</p>}
      <CheckedAgainst ids={cell.ids} />
    </div>
  );
}

// The chip with its own explanation under it, for places that have no row of their own to open it in.
export function VerdictCell({ cell, side, rowIndex }: VerdictCellProps) {
  const [open, setOpen] = useState(false);
  return (
    <div class="verdict-cell">
      <VerdictChip cell={cell} side={side} rowIndex={rowIndex} open={open} onToggle={() => setOpen(!open)} />
      <WhyBody cell={cell} side={side} rowIndex={rowIndex} open={open} />
    </div>
  );
}
