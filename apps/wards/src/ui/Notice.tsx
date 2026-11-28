import { mbText } from '../load/gate';
import type { Notice as NoticeState } from '../app/state';

export interface NoticeProps {
  readonly notice: NoticeState | null;
  readonly onDismiss: () => void;
  readonly onLoadAnyway: () => void;
  readonly onCancel: () => void;
}

// A load error, the files that were ignored, or the size prompt (1.9, 1.10, 1.11).
export function Notice({ notice, onDismiss, onLoadAnyway, onCancel }: NoticeProps) {
  if (notice === null) return null;
  if (notice.kind === 'oversize') {
    return (
      <div class="notice" role="alert" id="notice" tabIndex={-1}>
        <p>
          The file {notice.file} is {mbText(notice.size)}, over the limit of {mbText(notice.limit)}. It is not loaded unless you choose to. The log that is open stays open.
        </p>
        <button type="button" class="target" onClick={onLoadAnyway}>
          Load anyway
        </button>{' '}
        <button type="button" class="target" onClick={onCancel}>
          Cancel
        </button>
      </div>
    );
  }
  return (
    <div class="notice" role="alert" id="notice" tabIndex={-1}>
      {notice.kind === 'error' ? (
        <p>
          The file {notice.file} could not be loaded: {notice.message}. The log that was open stays open.
        </p>
      ) : (
        <p>
          Only the first file was loaded. Ignored: {notice.names.join(', ')}.
        </p>
      )}
      <button type="button" class="target" onClick={onDismiss}>
        Dismiss
      </button>
    </div>
  );
}
