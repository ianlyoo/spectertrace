import { Icon } from './icons';

// The Conformance row ids behind a sentence (3.4a, 9.2). They are for people who want to look the row up, so they sit
// inside a disclosure and are never the main text of a line. Nothing is shown when there is no id.
export function CheckedAgainst({ ids }: { readonly ids: readonly string[] }) {
  if (ids.length === 0) return null;
  return (
    <details class="checked-against">
      <summary>
        checked against
        <Icon name="chevron" class="icon-chevron" />
      </summary>
      <p class="mono">{ids.join(', ')}</p>
    </details>
  );
}
