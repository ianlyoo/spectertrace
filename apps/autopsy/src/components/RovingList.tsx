import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChild } from 'preact';
import { VirtualList } from './VirtualList';

export const ROW_PITCH = 96;

export interface RovingListProps {
  readonly id: string;
  readonly label: string;
  readonly count: number;
  readonly renderRow: (index: number) => ComponentChild;
  readonly onActivate: (index: number) => void;
  /** Row that is the current one (for example the active issue), or null. */
  readonly current?: number | null;
  /** Extra classes for a row, for example its tone. */
  readonly rowClass?: (index: number) => string;
}

/** A windowed list with one tab stop. Up, Down, Home, End move focus; Enter and Space activate (7.4, 8.5, 8.12). */
export function RovingList({ id, label, count, renderRow, onActivate, current = null, rowClass }: RovingListProps) {
  const box = useRef<HTMLDivElement | null>(null);
  const [active, setActive] = useState(0);
  const at = Math.min(active, Math.max(0, count - 1));

  // Move DOM focus with the roving index, but only when focus is already inside the list.
  useEffect(() => {
    const el = box.current;
    if (!el || !el.contains(document.activeElement)) return;
    document.getElementById(`${id}-${at}`)?.focus();
  }, [at, id]);

  const move = (to: number) => setActive(Math.min(Math.max(to, 0), count - 1));
  return (
    <VirtualList
      class="roving"
      orientation="vertical"
      pitch={ROW_PITCH}
      count={count}
      mustInclude={count > 0 ? at : null}
      reveal={count > 0 ? at : null}
      containerRef={(n) => (box.current = n)}
      containerProps={{
        role: 'listbox',
        'aria-label': label,
        onKeyDown: (e: KeyboardEvent) => {
          if (e.key === 'ArrowDown') move(at + 1);
          else if (e.key === 'ArrowUp') move(at - 1);
          else if (e.key === 'Home') move(0);
          else if (e.key === 'End') move(count - 1);
          else if (e.key === 'PageDown') move(at + 8);
          else if (e.key === 'PageUp') move(at - 8);
          else if ((e.key === 'Enter' || e.key === ' ') && count > 0) onActivate(at);
          else return;
          e.preventDefault();
        },
      }}
      renderItem={(i) => (
        <div
          class={rowClass === undefined ? 'roving-row' : `roving-row ${rowClass(i)}`}
          role="option"
          id={`${id}-${i}`}
          tabIndex={i === at ? 0 : -1}
          aria-selected={current === i}
          aria-current={current === i ? 'true' : undefined}
          onFocus={() => setActive(i)}
          onClick={() => {
            setActive(i);
            onActivate(i);
          }}
        >
          {renderRow(i)}
        </div>
      )}
    />
  );
}
