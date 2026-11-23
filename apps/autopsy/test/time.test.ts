import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { timeText } from '../src/session/time';

describe('time text', () => {
  it('[4.9] P-19 time half: known time gives ISO-8601 UTC text', () => {
    fc.assert(
      fc.property(fc.date({ min: new Date('1970-01-01T00:00:00Z'), max: new Date('2999-12-31T23:59:59Z'), noInvalidDate: true }), (d) => {
        const text = timeText({ known: true, epochMs: d.getTime() });
        expect(text).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
        expect(new Date(text).getTime()).toBe(d.getTime());
      }),
    );
  });

  it('[4.9] P-19 time half: unknown time gives `time unknown` with no date digits', () => {
    const text = timeText({ known: false });
    expect(text).toBe('time unknown');
    expect(text).not.toMatch(/\d/);
  });

  it('[4.9] a known example is rendered in UTC regardless of locale', () => {
    expect(timeText({ known: true, epochMs: 1_700_000_000_123 })).toBe('2023-11-14T22:13:20.123Z');
  });
});
