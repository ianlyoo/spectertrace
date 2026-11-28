import type { JumpName, JumpState } from '../nav/jumps';
import { Icon } from './Icon';
import type { IconName } from '../session/tones';

interface Spec {
  readonly name: JumpName;
  readonly text: string;
  readonly key: string;
  readonly keyLabel: string;
  readonly arrow: IconName;
  readonly target: IconName;
}
const SPECS: readonly Spec[] = [
  { name: 'previousPermission', text: 'Previous permission request', key: 'Shift+P', keyLabel: 'Shift+P', arrow: 'chevron-left', target: 'request' },
  { name: 'nextPermission', text: 'Next permission request', key: 'p', keyLabel: 'p', arrow: 'chevron-right', target: 'request' },
  { name: 'previousIssue', text: 'Previous issue', key: 'Shift+I', keyLabel: 'Shift+I', arrow: 'chevron-left', target: 'unrecognized' },
  { name: 'nextIssue', text: 'Next issue', key: 'i', keyLabel: 'i', arrow: 'chevron-right', target: 'unrecognized' },
];

export interface JumpToolbarProps {
  readonly controls: Record<JumpName, JumpState>;
  readonly note: string;
  readonly onJump: (name: JumpName) => void;
}

export function JumpToolbar({ controls, note, onJump }: JumpToolbarProps) {
  return (
    <div class="jump-toolbar" role="group" aria-label="Jump controls">
      <div class="segmented">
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
            <Icon name={s.arrow} />
            <Icon name={s.target} />
            <span class="jump-text">{s.text}</span> <kbd>{s.keyLabel}</kbd>
          </button>
        );
      })}
      </div>
      <span class="jump-note" role="status">
        {note}
      </span>
    </div>
  );
}
