import { KEY_BINDINGS } from '../nav/keys';

export function ShortcutsHelp() {
  return (
    <details class="shortcuts">
      <summary>Keyboard shortcuts</summary>
      <ul>
        <li>
          <kbd>Left</kbd> and <kbd>Right</kbd>: previous and next marker (timeline focused)
        </li>
        <li>
          <kbd>Home</kbd> and <kbd>End</kbd>: first and last marker (timeline focused)
        </li>
        <li>
          <kbd>Enter</kbd> or <kbd>Space</kbd>: select the event at the cursor
        </li>
        {KEY_BINDINGS.map((b) => (
          <li key={b.keyLabel}>
            <kbd>{b.keyLabel}</kbd>: {b.label}
          </li>
        ))}
      </ul>
    </details>
  );
}
