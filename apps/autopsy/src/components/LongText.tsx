// A text value with its real line breaks in a mono block, cut to 12 lines with a disclosure for the rest (6.17).
// The value is a text child, never markup (6.14).
import { useState } from 'preact/hooks';

/** The most lines shown before `Show all`. */
export const MAX_LINES = 12;

export interface LongTextProps {
  readonly text: string;
  /** Extra class for the block. */
  readonly class?: string;
}

export function LongText({ text, class: extra }: LongTextProps) {
  const [all, setAll] = useState(false);
  const lines = text.split('\n');
  const cut = lines.length > MAX_LINES;
  const shown = cut && !all ? lines.slice(0, MAX_LINES).join('\n') : text;
  return (
    <div class="long-text">
      <pre class={`raw-view long-block${extra ? ` ${extra}` : ''}`}>{shown}</pre>
      {cut ? (
        <button type="button" class="show-more" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all (${lines.length} lines)`}
        </button>
      ) : null}
    </div>
  );
}

/** Pretty JSON for a value that is not a string: objects, arrays, numbers. */
export function jsonText(value: unknown): string {
  return JSON.stringify(value, null, 2) ?? String(value);
}
