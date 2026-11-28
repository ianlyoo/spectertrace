import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { scrollToReveal, visibleRange } from '../../src/nav/window';

describe('window', () => {
  it('[4.8, 4.10] P-13 visibleRange is in range, covers the required slot, and is bounded', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 20000 }),
        fc.integer({ min: 1, max: 3000 }),
        fc.integer({ min: 1, max: 100 }),
        fc.integer({ min: 1, max: 6000 }),
        fc.integer({ min: 0, max: 20 }),
        fc.nat(),
        fc.boolean(),
        (offset, viewport, pitch, count, overscan, seed, useMust) => {
          const must = useMust ? seed % count : null;
          const base = visibleRange(offset, viewport, pitch, count, overscan, null);
          const segs = visibleRange(offset, viewport, pitch, count, overscan, must);
          expect(segs.length).toBeLessThanOrEqual(2);
          let prevEnd = 0;
          let total = 0;
          for (const s of segs) {
            expect(s.start).toBeGreaterThanOrEqual(prevEnd);
            expect(s.start).toBeLessThan(s.end);
            expect(s.end).toBeLessThanOrEqual(count);
            prevEnd = s.end;
            total += s.end - s.start;
          }
          const covers = (i: number) => segs.some((s) => i >= s.start && i < s.end);
          const inBase = (i: number) => base.some((s) => i >= s.start && i < s.end);
          if (must !== null) expect(covers(must)).toBe(true);
          const bound = Math.ceil(viewport / pitch) + 2 * overscan + 1;
          const extra = must !== null && !inBase(must) ? 1 : 0;
          expect(total).toBeLessThanOrEqual(bound + extra);
        },
      ),
    );
  });

  it('[4.8, 4.10] P-13 a distant required slot is a separate single-slot segment', () => {
    expect(visibleRange(1000, 300, 10, 5000, 3, 4000)).toEqual([
      { start: 97, end: 133 },
      { start: 4000, end: 4001 },
    ]);
    expect(visibleRange(1000, 300, 10, 5000, 3, 5)).toEqual([
      { start: 5, end: 6 },
      { start: 97, end: 133 },
    ]);
  });

  it('[4.8, 4.10] P-13 a required slot adjacent to the natural window adds one slot', () => {
    const [base] = visibleRange(1000, 300, 10, 5000, 3, null);
    if (base === undefined) throw new Error('expected a natural window segment');
    const segs = visibleRange(1000, 300, 10, 5000, 3, base.end);
    expect(segs).toEqual([{ start: base.start, end: base.end + 1 }]);
  });

  it('[4.8, 8.12] P-13 scrollToReveal shows the index, stays in range, and keeps a visible offset', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 100 }),
        fc.integer({ min: 1, max: 6000 }),
        fc.integer({ min: 1, max: 3000 }),
        fc.nat(),
        fc.nat(),
        (pitch, count, viewport, iSeed, oSeed) => {
          const index = iSeed % count;
          const max = Math.max(0, count * pitch - viewport);
          const offset = oSeed % (max + 1);
          const out = scrollToReveal(offset, viewport, pitch, index);
          expect(out).toBeGreaterThanOrEqual(0);
          expect(out).toBeLessThanOrEqual(max);
          if (viewport >= pitch) {
            expect(out).toBeLessThanOrEqual(index * pitch);
            expect(out + viewport).toBeGreaterThanOrEqual((index + 1) * pitch);
          }
          const alreadyVisible = viewport >= pitch && offset <= index * pitch && offset + viewport >= (index + 1) * pitch;
          if (alreadyVisible) expect(out).toBe(offset);
          else if (viewport >= pitch) expect(scrollToReveal(out, viewport, pitch, index)).toBe(out);
        },
      ),
    );
  });

  it('[4.8] scrollToReveal picks the smallest offset on each side', () => {
    expect(scrollToReveal(0, 100, 10, 20)).toBe(110);
    expect(scrollToReveal(500, 100, 10, 3)).toBe(30);
    expect(scrollToReveal(30, 100, 10, 5)).toBe(30);
  });

  it('[4.10] visibleRange with count 0 is empty', () => {
    expect(visibleRange(0, 500, 10, 0, 3, null)).toEqual([]);
    expect(visibleRange(0, 500, 10, 0, 3, 0)).toEqual([]);
  });

  it('[4.10] visibleRange with a viewport larger than the content covers all slots', () => {
    expect(visibleRange(0, 10000, 10, 5, 2, null)).toEqual([{ start: 0, end: 5 }]);
    expect(scrollToReveal(0, 10000, 10, 4)).toBe(0);
  });
});
