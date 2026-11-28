import { useEffect, useRef } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { Candidate, RuleEntry } from '../rules/candidate';
import { Icon } from './icons';
import { plain } from '../model/plain';
import { CheckedAgainst } from './CheckedAgainst';
import { RuleList } from './RuleList';
import { SyntaxHelp } from './SyntaxHelp';
import { RULES_PLACEHOLDER } from '../model/syntax';

export interface RuleEditorProps {
  readonly candidate: Candidate;
  // The text as typed. The model sees a debounced copy of it.
  readonly text: string;
  readonly onText: (text: string) => void;
  readonly renderCopy?: (entry: RuleEntry) => ComponentChildren;
  // The visible label. Absent: "Rule set A (permissions.yaml)".
  readonly label?: string;
  // The "Rule syntax" disclosure starts open (Permission Golf).
  readonly syntaxOpen?: boolean;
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

// 3.16: the editor is as tall as its text, between these two numbers of lines, and scrolls inside beyond the larger.
export const MIN_LINES = 6;
export const MAX_LINES = 14;
export const rowsFor = (text: string): number => Math.min(MAX_LINES, Math.max(MIN_LINES, text.split('\n').length));

export const lineNumbers = (text: string): string => Array.from({ length: text.split('\n').length }, (_, i) => String(i + 1)).join('\n');

// The live line of the panel header: the parse error (3.3), or how many valid rules Core read.
export function countText(candidate: Candidate): string {
  if (candidate.errors.length > 0) return `parse error on line ${candidate.errors[0]?.line ?? 1}`;
  const n = candidate.entries.length;
  return `${n} ${n === 1 ? 'rule' : 'rules'}`;
}

// A panel with a header (badge, label, live count), a text area with a line-number gutter, and a footer with Core's
// reading of the text (3.1 to 3.10). Wards does not judge the text.
export function RuleEditor({ candidate, text, onText, renderCopy, label, syntaxOpen = false }: RuleEditorProps) {
  const area = useRef<HTMLTextAreaElement>(null);
  const gutter = useRef<HTMLDivElement>(null);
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
    <button type="button" class="line-button target btn-quiet" onClick={() => select(line)}>
      line {line}
    </button>
  );
  const copyable = candidate.entries.filter((e) => e.copy.checked).length;
  const total = candidate.entries.length;
  const failed = candidate.errors.length > 0;
  return (
    <div class="rule-editor panel" data-candidate={name}>
      <div class="panel-head">
        {name === 'A' || name === 'B' ? (
          <span class={`letter-badge letter-${name}`} aria-hidden="true">
            {name}
          </span>
        ) : null}
        <label for={`rules-${name}`}>{label ?? `Rule set ${name} (permissions.yaml)`}</label>
        <span class={`rule-count${failed ? ' is-error' : ''}`} data-error={failed ? 'true' : undefined}>
          {countText(candidate)}
        </span>
      </div>
      <div class="editor-body">
        <div class="gutter" ref={gutter} aria-hidden="true">
          {lineNumbers(text)}
        </div>
        <textarea
          id={`rules-${name}`}
          ref={area}
          class="rule-text"
          wrap="off"
          value={text}
          rows={rowsFor(text)}
          placeholder={RULES_PLACEHOLDER}
          onInput={(e) => onText(e.currentTarget.value)}
          onScroll={(e) => {
            if (gutter.current !== null) gutter.current.scrollTop = e.currentTarget.scrollTop;
          }}
        />
      </div>
      <div class="panel-foot">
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
              {lineButton(e.line)} {plain(e.message).text}
              {e.kiroRefuses && !/Kiro refuses/.test(e.message) ? ' Kiro refuses a file with this defect, so these rules describe no run of Kiro.' : ''}
              <CheckedAgainst ids={plain(e.message).ids} />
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
                {lineButton(r.line)} {plain(r.reason).text}
                <CheckedAgainst ids={plain(r.reason).ids} />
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
                {plain(u.reason).text}
                <CheckedAgainst ids={plain(u.reason).ids} />
              </li>
            ))}
          </ul>
        </div>
      )}
        {candidate.entries.length === 0 ? null : (
          <details class="copy-list">
            <summary>
              Rules you can copy ({copyable === 0 ? `0 of ${total}` : copyable})
              <Icon name="chevron" class="icon-chevron" />
            </summary>
            <RuleList candidate={candidate} {...(renderCopy === undefined ? {} : { renderCopy })} />
          </details>
        )}
        <SyntaxHelp open={syntaxOpen} />
      </div>
    </div>
  );
}
