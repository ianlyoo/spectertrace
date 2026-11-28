import { EXAMPLE_EXCLUDE, EXAMPLE_EXCLUDE_NOTE, EXAMPLE_MATCH, EXAMPLE_MATCH_NOTE, WINNER_TEXT, SYNTAX_FIELDS, SYNTAX_SUMMARY } from '../model/syntax';
import { Icon } from './icons';

export interface SyntaxHelpProps {
  // Open when the panel first shows (Permission Golf, where a blank editor is the start of the game).
  readonly open?: boolean;
}

// A compact quick reference for the rule file (3.14): the four fields and their values, one example with `match`, one
// with `exclude`, and the precedence. The text is fixed; nothing in it comes from a log.
export function SyntaxHelp({ open = false }: SyntaxHelpProps) {
  return (
    <details class="syntax-help" open={open}>
      <summary>
        {SYNTAX_SUMMARY}
        <Icon name="chevron" class="icon-chevron" />
      </summary>
      <dl class="syntax-fields">
        {SYNTAX_FIELDS.map((f) => (
          <div key={f.name}>
            <dt class="mono">{f.name}</dt>
            <dd>{f.text}</dd>
          </div>
        ))}
      </dl>
      <p class="syntax-note">{EXAMPLE_MATCH_NOTE}</p>
      <pre class="snippet">{EXAMPLE_MATCH}</pre>
      <p class="syntax-note">{EXAMPLE_EXCLUDE_NOTE}</p>
      <pre class="snippet">{EXAMPLE_EXCLUDE}</pre>
      <p class="syntax-winner">{WINNER_TEXT}</p>
    </details>
  );
}
