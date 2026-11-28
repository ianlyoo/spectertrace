import { useState } from 'preact/hooks';
import { lineAt } from '../core';
import type { SourcePointer } from '../core';
import { tokenizeRecord } from '../session/tokenize';
import { CopyButton } from './CopyButton';

/** A record longer than this is held to 12 lines of height, with `Show all` (6.17). Shorter ones are never clamped. */
export const RAW_CLAMP_CHARS = 600;

/** The source line of one record, as a key-highlighted block with a copy button (6.3, 10.13). Text children only (6.14). */
export function Raw({ text, pointer, caption }: { text: string; pointer: SourcePointer; caption?: string }) {
  const line = lineAt(text, pointer);
  const [all, setAll] = useState(false);
  const where = pointer.unit === 'line' ? `line ${pointer.position}` : `stream index ${pointer.position}`;
  const long = line !== null && line.length > RAW_CLAMP_CHARS;
  return (
    <section class="raw" aria-label={caption ?? 'Source record'}>
      <h3>
        {caption ?? 'Source record'}, {where} of {pointer.label}
      </h3>
      {line === null ? (
        <p>The source line is not available.</p>
      ) : (
        <>
          <div class="raw-actions">
            <CopyButton text={line} label={`Copy ${(caption ?? 'source record').toLowerCase()}`} />
            {long ? (
              <button type="button" class="show-more" aria-expanded={all} onClick={() => setAll(!all)}>
                {all ? 'Show fewer' : `Show all (${line.length.toLocaleString('en-US')} characters)`}
              </button>
            ) : null}
          </div>
          <pre class={`raw-view source-block${long && !all ? ' is-clamped' : ''}`}>
            {tokenizeRecord(line).map((t, i) => (t.cls === 'plain' ? t.text : <span key={i} class={`tok-${t.cls}`}>{t.text}</span>))}
          </pre>
        </>
      )}
    </section>
  );
}
