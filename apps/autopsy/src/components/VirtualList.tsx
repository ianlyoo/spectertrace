import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChild } from 'preact';
import { scrollToPlace, scrollToReveal, visibleRange } from '../nav/window';

export interface VirtualListProps {
  readonly count: number;
  /** Slot size along the scroll axis, in CSS px. */
  readonly pitch: number;
  readonly orientation: 'horizontal' | 'vertical';
  readonly overscan?: number;
  /** Slot that must stay mounted (the cursor), or null. */
  readonly mustInclude: number | null;
  /** Slot to scroll into view whenever this value changes, or null. */
  readonly reveal: number | null;
  /** A counter. When it changes together with `reveal`, the slot is placed at 40 % of the track and not just revealed (5.13). */
  readonly place?: number;
  readonly renderItem: (index: number) => ComponentChild;
  readonly containerProps?: Record<string, unknown>;
  readonly containerRef?: (el: HTMLDivElement | null) => void;
  readonly class?: string;
}

const OVERSCAN = 5;

/** Renders only the slots near the viewport inside a spacer of full length (4.8, 4.10, 8.12). */
export function VirtualList(props: VirtualListProps) {
  const { count, pitch, orientation, mustInclude, reveal, renderItem } = props;
  const horizontal = orientation === 'horizontal';
  const ref = useRef<HTMLDivElement | null>(null);
  const [offset, setOffset] = useState(0);
  const [viewport, setViewport] = useState(0);
  const lastPlace = useRef(props.place ?? 0);

  const measure = () => {
    const el = ref.current;
    if (el) setViewport(horizontal ? el.clientWidth : el.clientHeight);
  };
  useEffect(() => {
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [horizontal]);

  useEffect(() => {
    const el = ref.current;
    if (reveal === null || !el) return;
    const size = horizontal ? el.clientWidth : el.clientHeight;
    const current = horizontal ? el.scrollLeft : el.scrollTop;
    const placed = (props.place ?? 0) !== lastPlace.current;
    lastPlace.current = props.place ?? 0;
    const next = placed ? scrollToPlace(current, size, pitch, reveal, count) : scrollToReveal(current, size, pitch, reveal);
    if (next !== current) {
      if (horizontal) el.scrollLeft = next;
      else el.scrollTop = next;
    }
    setViewport(size);
    setOffset(next);
  }, [reveal, props.place, pitch, horizontal]);

  const segments = visibleRange(offset, viewport, pitch, count, props.overscan ?? OVERSCAN, mustInclude);
  const slots: ComponentChild[] = [];
  for (const seg of segments) {
    for (let i = seg.start; i < seg.end; i++) {
      const style: Record<string, string | number> = horizontal
        ? { position: 'absolute', left: `${i * pitch}px`, top: 0, width: `${pitch}px`, height: '100%' }
        : { position: 'absolute', top: `${i * pitch}px`, left: 0, right: 0, height: `${pitch}px` };
      slots.push(
        <div class="vl-slot" key={i} style={style}>
          {renderItem(i)}
        </div>,
      );
    }
  }
  const spacer: Record<string, string | number> = horizontal
    ? { position: 'relative', width: `${count * pitch}px`, height: '100%' }
    : { position: 'relative', height: `${count * pitch}px` };
  return (
    <div
      {...props.containerProps}
      class={props.class}
      ref={(el: HTMLDivElement | null) => {
        ref.current = el;
        props.containerRef?.(el);
      }}
      onScroll={(e) => {
        const el = e.currentTarget as HTMLDivElement;
        setOffset(horizontal ? el.scrollLeft : el.scrollTop);
      }}
    >
      <div style={spacer}>{slots}</div>
    </div>
  );
}
