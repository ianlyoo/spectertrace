import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { checkSize, MAX_FILE_BYTES, mbText } from '../../src/load/gate';

describe('[1.11] size gate', () => {
  it('[1.11] checkSize is not ok exactly when the size is over the limit and the override is false', () => {
    fc.assert(
      fc.property(fc.nat({ max: 100_000_000 }), fc.boolean(), (size, override) => {
        expect(checkSize(size, override).ok).toBe(override || size <= MAX_FILE_BYTES);
      }),
    );
  });

  it('[1.11] the message holds both numbers, with one decimal', () => {
    const r = checkSize(31_250_000, false);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.message).toContain('31.3 MB');
      expect(r.message).toContain('25.0 MB');
      expect(r.size).toBe(31_250_000);
      expect(r.limit).toBe(25_000_000);
    }
    expect(mbText(0)).toBe('0.0 MB');
  });

  it('[1.11] the override loads', () => {
    expect(checkSize(MAX_FILE_BYTES + 1, true)).toEqual({ ok: true });
    expect(checkSize(MAX_FILE_BYTES, false)).toEqual({ ok: true });
    expect(checkSize(MAX_FILE_BYTES + 1, false).ok).toBe(false);
  });
});
