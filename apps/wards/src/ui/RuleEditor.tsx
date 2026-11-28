import { useEffect, useRef } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { Candidate, RuleEntry } from '../rules/candidate';
import { RuleList } from './RuleList';

export interface RuleEditorProps {
  readonly candidate: Candidate;
  // The text as typed. The model sees a debounced copy of it.
  readonly text: string;
  readonly onText: (text: string) => void;
  readonly renderCopy?: (entry: RuleEntry) => ComponentChildren;
  // The visible label. Absent: "Rule set A (permissions.yaml)".
  readonly label?: string;
}

// The character range of line `line` (1-based) in `text`, without its line break.
export function lineRange(text: string, line: number): { start: number; end: number } {
  let start = 0;
  for (let n = 1; n < line; n += 1) {
    const next = text.indexOf('\n', start);
    if (next < 0) return { start: text.length, end: text.length };
    start = next + 1;
  }
  const end = text.indexOf('\n', start);
  return { start, end: end < 0 ? text.length : end };
}

export const EVALUATED_WITH = "evaluated with: your rules, and Kiro's built-in defaults as recorded in the conformance profile";
export const EMPTY_LABEL = "no rules, Kiro's built-in defaults only";
export const UNMODELLED_NOTE = 'Verdicts do not cover this content. It is read and listed, and Wards does not evaluate it.';

// A labelled text area with Core's reading of it underneath (3.1 to 3.10). Wards does not judge the text.
export function RuleEditor({ candidate, text, onText, renderCopy, label }: RuleEditorProps) {
  const area = useRef<HTMLTextAreaElement>(null);
  const { name } = candidate;
  // Set as an attribute: Preact would drop `spellcheck={false}` where the DOM has no such property, and a string would be read as true.
  useEffect(() => area.current?.setAttribute('spellcheck', 'false'), []);
  const select = (line: number): void => {
    const el = area.current;
    if (el === null) return;
    const { start, end } = lineRange(el.value, line);
    el.focus();
    el.setSelectionRange(start, end);
  };
  const lineButton = (line: number) => (
    <button type="button" class="line-button target" onClick={() => select(line)}>
      line {line}
    </button>
  );
  return (
    <div class="rule-editor" data-candidate={name}>
      <label for={`rules-${name}`}>{label ?? `Rule set ${name} (permissions.yaml)`}</label>
      <textarea id={`rules-${name}`} ref={area} class="rule-text" value={text} onInput={(e) => onText(e.currentTarget.value)} />
      <p class="evaluated-with">{EVALUATED_WITH}</p>
      {candidate.empty ? <p class="empty-label">{EMPTY_LABEL}</p> : null}
      {candidate.keptPrevious === null ? null : (
        <p class="kept-previous" role="alert">
          {candidate.keptPrevious.message}. The previous rules of {name} are still in use.
        </p>
      )}
      {candidate.errors.length === 0 ? null : (
        <ul class="parse-errors" aria-label={`Errors in rule set ${name}`}>
          {candidate.errors.map((e, i) => (
            <li key={i}>
              {lineButton(e.line)} {e.message}
              {e.kiroRefuses ? ' Kiro refuses a file with this defect, so these rules describe no run of Kiro.' : ''}
            </li>
          ))}
        </ul>
      )}
      {candidate.invalid.length === 0 ? null : (
        <div class="invalid-rules">
          <h4>Invalid rules (not used for any verdict)</h4>
          <ul>
            {candidate.invalid.map((r, i) => (
              <li key={i}>
                {lineButton(r.line)} {r.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
      {candidate.unmodelled.length === 0 ? null : (
        <div class="unmodelled">
          <h4>Cannot assess</h4>
          <p>{UNMODELLED_NOTE}</p>
          <ul>
            {candidate.unmodelled.map((u, i) => (
              <li key={i}>
                {lineButton(u.line)} {u.key === null ? '' : `${u.key}: `}
                {u.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
      <RuleList candidate={candidate} {...(renderCopy === undefined ? {} : { renderCopy })} />
    </div>
  );
}
