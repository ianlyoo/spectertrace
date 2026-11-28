import { useRef } from 'preact/hooks';
import { VirtualList } from './VirtualList';
import { hitTest } from '../nav/moves';
import { Icon } from './Icon';
import type { MarkerView, SlotView } from '../app/view';

/** Every slot is this wide (design: Visual system). A chip, a turn rule and a gap tick all use one pitch. */
export const SLOT_PITCH = 144;

export interface TimelineProps {
  readonly slots: readonly SlotView[];
  readonly onNavigate: (eventIndex: number) => void;
  readonly onIssue: (key: string) => void;
  readonly onKey: (e: KeyboardEvent) => void;
  /** Changes when the Cursor moved by a jump, so the Marker is placed at 40 % of the track (5.13). */
  readonly place?: number;
}

function Marker({ m, slotIndex }: { m: MarkerView; slotIndex: number }) {
  const classes = ['marker', `kind-${m.text.kind.replace('.', '')}`, `tone-${m.tone}`];
  if (m.cursor) classes.push('is-cursor');
  if (m.selected) classes.push('is-selected');
  if (m.open) classes.push('is-open');
  if (m.unrecognized) classes.push('is-unrecognized');
  if (m.permission) classes.push('is-permission');
  if (m.rule) classes.push('is-rule');
  return (
    <div
      class={classes.join(' ')}
      role="option"
      id={`marker-${m.itemIndex}`}
      aria-selected={m.selected}
      aria-label={m.label}
      data-event-order={m.firstEvent}
      data-slot={slotIndex}
      title={`${m.short} (${m.text.actorWord})`}
    >
      <span class="marker-top">
        <Icon name={m.icon} />
        <span class="num">
          {m.text.order}
          {m.text.merged !== null ? ` ${m.text.merged}` : ''}
        </span>
      </span>
      <span class="marker-actor">
        <Icon name={m.actorIcon} />
        <span class="visually-hidden">{m.text.actorWord}</span>
      </span>
      <span class="marker-kind">{m.short}</span>
      {m.open ? <span class="marker-open">open</span> : null}
      {m.moment ? <span class="marker-moment">moment</span> : null}
      <span class="marker-state visually-hidden">
        {m.cursor ? 'cursor' : ''}
        {m.cursor && m.selected ? ' ' : ''}
        {m.selected ? 'selected' : ''}
      </span>
    </div>
  );
}

function Gap({ g, onIssue }: { g: Extract<SlotView, { type: 'gap' }>; onIssue: (key: string) => void }) {
  return (
    <div class="gap-tick" aria-hidden="true" onClick={() => onIssue(g.issueKey)}>
      <Icon name="unrecognized" />
      <span>{g.text}</span>
    </div>
  );
}

export function Timeline({ slots, onNavigate, onIssue, onKey, place }: TimelineProps) {
  const el = useRef<HTMLDivElement | null>(null);
  const capturing = useRef(false);
  const cursorSlot = slots.findIndex((s) => s.type === 'marker' && s.cursor);
  const active = cursorSlot >= 0 ? (slots[cursorSlot] as MarkerView) : null;

  const targetAt = (clientX: number): number | null => {
    const node = el.current;
    if (!node) return null;
    const index = hitTest(clientX, node.scrollLeft, node.getBoundingClientRect().left, SLOT_PITCH, slots.length);
    const slot = index === null ? undefined : slots[index];
    return slot !== undefined && slot.type === 'marker' ? slot.firstEvent : null;
  };

  return (
    <VirtualList
      class="timeline-scroll"
      orientation="horizontal"
      pitch={SLOT_PITCH}
      count={slots.length}
      mustInclude={cursorSlot >= 0 ? cursorSlot : null}
      reveal={cursorSlot >= 0 ? cursorSlot : null}
      place={place ?? 0}
      containerRef={(n) => (el.current = n)}
      containerProps={{
        role: 'listbox',
        'aria-label': 'Timeline',
        'aria-orientation': 'horizontal',
        'aria-activedescendant': active ? `marker-${active.itemIndex}` : undefined,
        tabIndex: 0,
        onKeyDown: (e: KeyboardEvent) => onKey(e),
        onPointerDown: (e: PointerEvent) => {
          const target = targetAt(e.clientX);
          if (target !== null) onNavigate(target);
          capturing.current = true;
          try {
            el.current?.setPointerCapture(e.pointerId);
          } catch {
            // not every environment supports capture; dragging then works only while the pointer stays inside
          }
        },
        onPointerMove: (e: PointerEvent) => {
          if (!capturing.current) return;
          const target = targetAt(e.clientX);
          if (target !== null) onNavigate(target);
        },
        onPointerUp: () => {
          capturing.current = false;
        },
        onPointerCancel: () => {
          capturing.current = false;
        },
      }}
      renderItem={(i) => {
        const s = slots[i]!;
        return s.type === 'marker' ? (
          <div class="marker-hit" onClick={() => onNavigate(s.firstEvent)}>
            <Marker m={s} slotIndex={i} />
          </div>
        ) : (
          <Gap g={s} onIssue={onIssue} />
        );
      }}
    />
  );
}
