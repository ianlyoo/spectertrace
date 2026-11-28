import { useEffect, useRef } from 'preact/hooks';
import { mbText } from '../load/gate';
import type { Notice } from '../app/state';

export interface NoticeBarProps {
  readonly notice: Notice | null;
  readonly onLoadAnyway: () => void;
  readonly onCancel: () => void;
  readonly onDismiss: () => void;
}

export function NoticeBar({ notice, onLoadAnyway, onCancel, onDismiss }: NoticeBarProps) {
  const ref = useRef<HTMLParagraphElement>(null);
  const focusable = notice !== null && notice.type !== 'ignored-files';
  useEffect(() => {
    if (focusable) ref.current?.focus();
  }, [notice, focusable]);
  if (notice === null) return null;
  if (notice.type === 'ignored-files') {
    return (
      <p class="notice" role="status">
        Loaded {notice.kept}. {notice.ignored === 1 ? '1 other file was' : `${notice.ignored} other files were`} ignored.{' '}
        <button type="button" onClick={onDismiss}>
          Dismiss
        </button>
      </p>
    );
  }
  if (notice.type === 'oversize') {
    return (
      <div class="notice" role="alert">
        <p ref={ref} tabIndex={-1}>
          {notice.label} is {mbText(notice.bytes)}, which is over the {mbText(notice.limit)} limit. Loading it may be slow.
        </p>
        <button type="button" onClick={onLoadAnyway}>
          Load anyway
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    );
  }
  return (
    <div class="notice" role="alert">
      <p ref={ref} tabIndex={-1}>
        {notice.message}
      </p>
      <button type="button" onClick={onDismiss}>
        Dismiss
      </button>
    </div>
  );
}
