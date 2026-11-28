import { useState } from 'preact/hooks';
import { Icon } from './Icon';

export interface CopyButtonProps {
  /** The exact text to copy. */
  readonly text: string;
  readonly label: string;
}

type State = 'idle' | 'copied' | 'failed';

/** The only place Autopsy touches the clipboard. It writes the text it is given and keeps nothing. */
export function CopyButton({ text, label }: CopyButtonProps) {
  const [state, setState] = useState<State>('idle');
  const copy = () => {
    const board = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
    if (board === undefined || typeof board.writeText !== 'function') {
      setState('failed');
      return;
    }
    board.writeText(text).then(
      () => setState('copied'),
      () => setState('failed'),
    );
  };
  return (
    <span class="copy">
      <button type="button" class="copy-button" aria-label={label} onClick={copy}>
        <Icon name={state === 'copied' ? 'check' : 'copy'} />
        <span>Copy</span>
      </button>
      <span class="copy-state" role="status">
        {state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : ''}
      </span>
    </span>
  );
}
