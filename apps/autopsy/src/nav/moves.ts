// Cursor moves over markers (5.1 to 5.4). Pure; each returns the event index to navigate to, or null for "no change".
import type { SessionModel } from '../session/build';

// A merged item is one marker: its first event is the stop. From a member in the middle (the stepper), the next
// marker is the next item.
export function moveByMarker(session: Pick<SessionModel, 'itemOfEvent' | 'firstEventOfItem'>, cursor: number, delta: -1 | 1): number | null {
  const item = session.itemOfEvent[cursor];
  if (item === undefined) return null;
  const target = session.firstEventOfItem[item + delta];
  if (target === undefined || target === cursor) return null;
  return target;
}

export function moveToEdge(session: Pick<SessionModel, 'firstEventOfItem'>, edge: 'first' | 'last', cursor: number): number | null {
  const items = session.firstEventOfItem;
  const target = edge === 'first' ? items[0] : items[items.length - 1];
  if (target === undefined || target === cursor) return null;
  return target;
}

// The slot index under a pointer, or null outside the slots. `x` is clientX, `left` the lane's left edge.
export function hitTest(x: number, scrollLeft: number, left: number, pitch: number, slotCount: number): number | null {
  if (!(pitch > 0) || !Number.isFinite(x)) return null;
  const index = Math.floor((x - left + scrollLeft) / pitch);
  return index >= 0 && index < slotCount ? index : null;
}

// The event a slot navigates to: a marker's first event. A gap is not a target.
export function slotTarget(session: Pick<SessionModel, 'slots' | 'firstEventOfItem'>, slotIndex: number): number | null {
  const slot = session.slots[slotIndex];
  return slot !== undefined && slot.type === 'marker' ? (session.firstEventOfItem[slot.itemIndex] ?? null) : null;
}
