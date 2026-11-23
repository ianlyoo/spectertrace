import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { checkSize, MAX_FILE_BYTES, mbText } from '../src/load/gate';

describe('size gate', () => {
  it('[1.10] limit constant is 25,000,000 bytes and MB text has one decimal', () => {
    expect(MAX_FILE_BYTES).toBe(25_000_000);
    expect(mbText(26_250_000)).toBe('26.3 MB');
    expect(mbText(MAX_FILE_BYTES)).toBe('25.0 MB');
  });

  it('[1.10] P-7 size half: not ok exactly when over limit without override; message holds both sizes', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 200_000_000 }),
        fc.integer({ min: 1, max: 100_000_000 }),
        (bytes, limit) => {
          const r = checkSize(bytes, limit, false);
          expect(r.ok).toBe(bytes <= limit);
          if (!r.ok) {
            expect(r.message).toContain(mbText(bytes));
            expect(r.message).toContain(mbText(limit));
          }
        },
      ),
    );
  });

  it('[1.10] a file one byte over the default limit is refused, at the limit is accepted', () => {
    expect(checkSize(MAX_FILE_BYTES, MAX_FILE_BYTES, false).ok).toBe(true);
    const r = checkSize(MAX_FILE_BYTES + 1, MAX_FILE_BYTES, false);
    expect(r.ok).toBe(false);
  });

  it('[1.15] override loads any size', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1_000_000_000 }), (bytes) => {
        expect(checkSize(bytes, MAX_FILE_BYTES, true)).toEqual({ ok: true });
      }),
    );
    const r = checkSize(30_000_000, MAX_FILE_BYTES, false);
    expect(r.ok).toBe(false);
    expect(checkSize(30_000_000, MAX_FILE_BYTES, true).ok).toBe(true);
  });
});
