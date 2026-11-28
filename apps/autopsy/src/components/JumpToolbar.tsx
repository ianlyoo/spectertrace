import type { JumpName, JumpState } from '../nav/jumps';

interface Spec {
  readonly name: JumpName;
  readonly text: string;
  readonly key: string;
  readonly keyLabel: string;
}
const SPECS: readonly Spec[] = [
  { name: 'previousPermission', text: 'Previous permission request', key: 'Shift+P', keyLabel: 'Shift+P' },
  { name: 'nextPermission', text: 'Next permission request', key: 'p', keyLabel: 'p' },
  { name: 'previousIssue', text: 'Previous issue', key: 'Shift+I', keyLabel: 'Shift+I' },
  { name: 'nextIssue', text: 'Next issue', key: 'i', keyLabel: 'i' },
];

export interface JumpToolbarProps {
  readonly controls: Record<JumpName, JumpState>;
  readonly note: string;
  readonly onJump: (name: JumpName) => void;
}

export function JumpToolbar({ controls, note, onJump }: JumpToolbarProps) {
  return (
    <div class="jump-toolbar" role="group" aria-label="Jump controls">
      {SPECS.map((s) => {
        const state = controls[s.name];
        return (
          <button
            type="button"
            key={s.name}
            aria-keyshortcuts={s.key}
            aria-disabled={state.enabled ? undefined : 'true'}
            title={state.reason ?? undefined}
            onClick={() => onJump(s.name)}
          >
            {s.text} <kbd>{s.keyLabel}</kbd>
          </button>
        );
      })}
      <span class="jump-note" role="status">
        {note}
      </span>
    </div>
  );
}
