import { useState } from 'preact/hooks';
import type { Name, RuleEntry } from '../rules/candidate';

export interface CopyButtonProps {
  readonly entry: RuleEntry;
  readonly name: Name;
}

export const COPY_INTRO = 'For your own ~/.kiro/settings/permissions.yaml';
export const COPIED_TEXT = 'Copied this rule to the clipboard.';
export const COPY_FAILED_TEXT = 'copy failed: select and copy this text';

type Outcome = 'copied' | 'failed';

// The copy-out of a rule whose shape Core has checked (Requirement 9). The snippet is Core's `formatRules` output,
// already in `entry.text`. The clipboard is written on a click and nowhere else (2.7).
export function CopyButton({ entry, name }: CopyButtonProps) {
  // The outcome belongs to the snippet it was for: a changed rule is another snippet, and the old outcome does not apply.
  const [done, setDone] = useState<{ readonly text: string; readonly outcome: Outcome } | null>(null);
  const state: Outcome | 'idle' = done !== null && done.text === entry.text ? done.outcome : 'idle';
  const copy = async (): Promise<void> => {
    const text = entry.text;
    try {
      await navigator.clipboard.writeText(text);
      setDone({ text, outcome: 'copied' });
    } catch {
      setDone({ text, outcome: 'failed' });
    }
  };
  return (
    <div class="copy-out">
      <p>{COPY_INTRO}</p>
      <pre class="snippet">{entry.text}</pre>
      <button type="button" class="target" onClick={() => void copy()}>
        Copy rule from line {entry.line} of rule set {name}
      </button>
      <p role="status" class="copy-status">
        {state === 'copied' ? COPIED_TEXT : ''}
      </p>
      {state === 'failed' ? (
        <div class="copy-failed">
          <p role="alert">{COPY_FAILED_TEXT}</p>
          <textarea readOnly aria-label={`Snippet of the rule from line ${entry.line} of rule set ${name}`} value={entry.text} rows={Math.min(8, entry.text.split('\n').length + 1)} />
        </div>
      ) : null}
    </div>
  );
}
