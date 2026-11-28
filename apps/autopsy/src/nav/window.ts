/** Pure windowing helpers for the virtualized timeline and lists (4.8, 4.10, 8.12). */

export interface SlotRange {
  /** First slot to render (inclusive). */
  readonly start: number;
  /** One past the last slot to render (exclusive). */
  readonly end: number;
}

/**
 * Slots to mount, as at most two segments in ascending, non-overlapping order:
 * the natural window (slots intersecting the viewport plus `overscan` on each side,
 * clamped to `[0, count)`), then, when `mustInclude` (the cursor slot) lies in
 * `[0, count)` outside that window, that single slot as its own segment. A required
 * slot adjacent to the window is merged into it. Never spans the gap between them.
 * Empty array when nothing is mounted. `pitch` must be positive.
 */
export function visibleRange(
  scrollOffset: number,
  viewportSize: number,
  pitch: number,
  count: number,
  overscan: number,
  mustInclude: number | null,
): SlotRange[] {
  if (!(count > 0) || !(pitch > 0)) return [];
  const over = Math.max(0, Math.floor(overscan));
  const offset = Math.max(0, scrollOffset);
  const viewport = Math.max(0, viewportSize);
  let start = Math.floor(offset / pitch) - over;
  let end = Math.ceil((offset + viewport) / pitch) + over;
  start = Math.min(Math.max(start, 0), count);
  end = Math.min(Math.max(end, start), count);
  const segments: SlotRange[] = start < end ? [{ start, end }] : [];
  if (mustInclude === null || !Number.isInteger(mustInclude) || mustInclude < 0 || mustInclude >= count) {
    return segments;
  }
  if (start <= mustInclude && mustInclude < end) return segments;
  if (segments.length === 0) return [{ start: mustInclude, end: mustInclude + 1 }];
  if (mustInclude === end) return [{ start, end: end + 1 }];
  if (mustInclude === start - 1) return [{ start: mustInclude, end }];
  const extra = { start: mustInclude, end: mustInclude + 1 };
  return mustInclude < start ? [extra, { start, end }] : [{ start, end }, extra];
}

/**
 * Smallest scroll offset at which slot `index` is fully visible. Returns `offset`
 * unchanged when it already is. If the viewport is smaller than one slot, aligns
 * the slot start with the viewport start.
 */
export function scrollToReveal(offset: number, viewport: number, pitch: number, index: number): number {
  const slotStart = index * pitch;
  const slotEnd = slotStart + pitch;
  if (viewport < pitch) return slotStart;
  if (offset > slotStart) return slotStart;
  if (offset + viewport < slotEnd) return Math.max(0, slotEnd - viewport);
  return offset;
}

/** Where a jump puts the target: the middle of its slot at this share of the visible track (5.13). */
export const PLACE_AT = 0.4;
/** A target already between these shares of the visible track stays where it is (5.13). */
const PLACE_BAND = [0.3, 0.5] as const;

/**
 * Scroll offset that puts the middle of slot `index` at `PLACE_AT` of the visible track, clamped to the track
 * `[0, count * pitch - viewport]`, so a target near either end lands as near 40 % as the track allows. A target whose
 * middle is already between 30 % and 50 % keeps `offset`. Pure and total: a bad size gives back `offset`.
 */
export function scrollToPlace(offset: number, viewport: number, pitch: number, index: number, count: number): number {
  if (!(viewport > 0) || !(pitch > 0) || !(count > 0) || !Number.isFinite(index) || !Number.isFinite(offset)) return offset;
  const middle = index * pitch + pitch / 2;
  const share = (middle - offset) / viewport;
  if (share >= PLACE_BAND[0] && share <= PLACE_BAND[1]) return offset;
  const longest = Math.max(0, count * pitch - viewport);
  return Math.min(Math.max(Math.round(middle - PLACE_AT * viewport), 0), longest);
}
