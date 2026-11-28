// The arguments of a tool call as labelled values (6.17): a string keeps its real line breaks, any other value is
// pretty JSON, and every value is cut to 12 lines with a disclosure.
import type { JsonObject } from '../core';
import { LongText, jsonText } from './LongText';

export function ArgumentsView({ args }: { args: JsonObject }) {
  const entries = Object.entries(args);
  if (entries.length === 0) return <pre class="raw-view long-block">{'{}'}</pre>;
  return (
    <dl class="args">
      {entries.map(([key, value]) => (
        <div class="arg" key={key}>
          <dt>{key}</dt>
          <dd>
            <LongText text={typeof value === 'string' ? value : jsonText(value)} />
          </dd>
        </div>
      ))}
    </dl>
  );
}
