import { lineAt } from '../core';
import type { SourcePointer } from '../core';
import { tokenizeRecord } from '../session/tokenize';
import { CopyButton } from './CopyButton';

/** The source line of one record, as a key-highlighted block with a copy button (6.3, 10.13). Text children only (6.14). */
export function Raw({ text, pointer, caption }: { text: string; pointer: SourcePointer; caption?: string }) {
  const line = lineAt(text, pointer);
  const where = pointer.unit === 'line' ? `line ${pointer.position}` : `stream index ${pointer.position}`;
  return (
    <section class="raw" aria-label={caption ?? 'Source record'}>
      <h3>
        {caption ?? 'Source record'}, {where} of {pointer.label}
      </h3>
      {line === null ? (
        <p>The source line is not available.</p>
      ) : (
        <>
          <CopyButton text={line} label={`Copy ${(caption ?? 'source record').toLowerCase()}`} />
          <pre class="raw-view source-block">
            {tokenizeRecord(line).map((t, i) => (t.cls === 'plain' ? t.text : <span key={i} class={`tok-${t.cls}`}>{t.text}</span>))}
          </pre>
        </>
      )}
    </section>
  );
}
