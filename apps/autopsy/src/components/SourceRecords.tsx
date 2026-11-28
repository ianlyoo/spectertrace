// The records that make up one tool call (6.16): its first record and every record folded into it (replay-core 2.17).
import { useState } from 'preact/hooks';
import type { ToolCallEvent } from '../core';
import { describeSource } from '../session/describe';
import { argumentsRecord } from '../session/links';
import { Raw } from './Raw';

export interface SourceRecordsProps {
  readonly event: ToolCallEvent;
  readonly text: string;
}

export function SourceRecords({ event, text }: SourceRecordsProps) {
  const parts = [{ source: event.source, phase: event.data.phase, status: event.data.status }, ...event.data.updates];
  // The record the Arguments came from is shown (6.20), so the line on screen is the one with the input. The caller keys this by the Event.
  const [shown, setShown] = useState<ReadonlySet<number>>(() => new Set([argumentsRecord(event)]));
  const toggle = (i: number) =>
    setShown((current) => {
      const next = new Set(current);
      if (!next.delete(i)) next.add(i);
      return next;
    });
  return (
    <section class="records" aria-label="Records of this call">
      <h3>Records of this call ({parts.length})</h3>
      <ol>
        {parts.map((p, i) => (
          <li key={`${p.source.unit}-${p.source.position}`}>
            <div class="record-head">
              <span class="record-what">
                {i === 0 ? 'Call' : `Update ${i}`}
                {`, ${p.status ?? 'no status recorded'}`}
              </span>
              <span class="record-where">{describeSource(p.source)}</span>
              <button type="button" aria-expanded={shown.has(i)} aria-label={`${shown.has(i) ? 'Hide' : 'Show'} line of ${i === 0 ? 'the call' : `update ${i}`}`} onClick={() => toggle(i)}>
                {shown.has(i) ? 'Hide line' : 'Show line'}
              </button>
            </div>
            {shown.has(i) ? <Raw text={text} pointer={p.source} caption={i === 0 ? 'Source record' : `Source record of update ${i}`} /> : null}
          </li>
        ))}
      </ol>
    </section>
  );
}
