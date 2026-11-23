import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { parseIsoTimestamp } from '../src/contract/time.js';

const pad = (n: number, width: number): string => String(n).padStart(width, '0');

function format(p: { y: number; mo: number; d: number; h: number; mi: number; s: number; frac?: string | undefined; z?: string }): string {
  const frac = p.frac === undefined || p.frac === '' ? '' : `.${p.frac}`;
  return `${pad(p.y, 4)}-${pad(p.mo, 2)}-${pad(p.d, 2)}T${pad(p.h, 2)}:${pad(p.mi, 2)}:${pad(p.s, 2)}${frac}${p.z ?? 'Z'}`;
}

// Independent oracles, written differently from the implementation.
const STRICT_SHAPE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?Z$/;
const lastDayOfMonth = (y: number, mo: number): number => new Date(Date.UTC(y, mo, 0)).getUTCDate();
const millisFromFraction = (frac: string | undefined): number =>
  frac === undefined || frac === '' ? 0 : Number(`${frac}00`.slice(0, 3));

describe('parseIsoTimestamp: unit cases', () => {
  it('[1.5] parses a plain UTC timestamp', () => {
    expect(parseIsoTimestamp('2026-11-23T05:22:37Z')).toEqual({ known: true, epochMs: Date.UTC(2026, 10, 23, 5, 22, 37) });
  });

  it('[1.5] parses the epoch itself', () => {
    expect(parseIsoTimestamp('1970-01-01T00:00:00Z')).toEqual({ known: true, epochMs: 0 });
    expect(parseIsoTimestamp('1970-01-01T00:00:00.000Z')).toEqual({ known: true, epochMs: 0 });
  });

  it('[1.5] parses dates before the epoch and the year 0000', () => {
    expect(parseIsoTimestamp('1969-12-31T23:59:59Z')).toEqual({ known: true, epochMs: -1000 });
    expect(parseIsoTimestamp('1900-01-01T00:00:00Z')).toEqual({ known: true, epochMs: Date.UTC(1900, 0, 1) });
    const y0 = parseIsoTimestamp('0000-03-01T00:00:00Z');
    expect(y0.known).toBe(true);
  });

  it('[1.5] truncates fractions to milliseconds, for 1 to 9 digits', () => {
    const base = Date.UTC(2026, 0, 2, 3, 4, 5);
    expect(parseIsoTimestamp('2026-01-02T03:04:05.1Z')).toEqual({ known: true, epochMs: base + 100 });
    expect(parseIsoTimestamp('2026-01-02T03:04:05.12Z')).toEqual({ known: true, epochMs: base + 120 });
    expect(parseIsoTimestamp('2026-01-02T03:04:05.123Z')).toEqual({ known: true, epochMs: base + 123 });
    expect(parseIsoTimestamp('2026-01-02T03:04:05.1239Z')).toEqual({ known: true, epochMs: base + 123 });
    expect(parseIsoTimestamp('2026-01-02T03:04:05.999999999Z')).toEqual({ known: true, epochMs: base + 999 });
    expect(parseIsoTimestamp('2026-01-02T03:04:05.000000001Z')).toEqual({ known: true, epochMs: base });
  });

  it('[1.5] handles leap days by the Gregorian rule', () => {
    expect(parseIsoTimestamp('2024-02-29T00:00:00Z').known).toBe(true);
    expect(parseIsoTimestamp('2000-02-29T00:00:00Z').known).toBe(true);
    expect(parseIsoTimestamp('2023-02-29T00:00:00Z').known).toBe(false);
    expect(parseIsoTimestamp('1900-02-29T00:00:00Z').known).toBe(false);
    expect(parseIsoTimestamp('2100-02-29T00:00:00Z').known).toBe(false);
    expect(parseIsoTimestamp('2024-02-30T00:00:00Z').known).toBe(false);
  });

  it('[1.5] rejects out-of-range parts', () => {
    for (const s of [
      '2026-13-01T00:00:00Z', // month 13
      '2026-00-10T00:00:00Z', // month 0
      '2026-01-00T00:00:00Z', // day 0
      '2026-04-31T00:00:00Z', // April has 30 days
      '2026-01-01T24:00:00Z', // hour 24
      '2026-01-01T00:60:00Z', // minute 60
      '2026-01-01T00:00:60Z', // second 60 (leap second is not accepted)
    ]) {
      expect(parseIsoTimestamp(s), s).toEqual({ known: false });
    }
  });

  it('[1.5] rejects anything that is not the strict UTC shape', () => {
    for (const s of [
      '',
      ' ',
      '2026-01-01T00:00:00', // missing Z
      '2026-01-01T00:00:00+00:00', // offset
      '2026-01-01T00:00:00-05:00',
      '2026-01-01 00:00:00Z', // space instead of T
      '2026-01-01t00:00:00z', // lowercase
      '2026-01-01T00:00Z', // no seconds
      '2026-01-01T00:00:00.Z', // empty fraction
      '2026-01-01T00:00:00.1234567890Z', // 10 digits
      '2026-1-1T00:00:00Z', // short fields
      '26-01-01T00:00:00Z',
      '+002026-01-01T00:00:00Z', // extended year
      ' 2026-01-01T00:00:00Z', // leading space
      '2026-01-01T00:00:00Z ', // trailing space
      '2026-01-01T00:00:00Z\n',
      '1700000000',
      'not a time',
      '２０２６-01-01T00:00:00Z', // full-width digits
    ]) {
      expect(parseIsoTimestamp(s), JSON.stringify(s)).toEqual({ known: false });
    }
  });
});

describe('parseIsoTimestamp: properties', () => {
  it('P-0a [1.5] for any string it does not throw, and is known only for the strict shape', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), (s) => {
        const t = parseIsoTimestamp(s);
        if (t.known) return STRICT_SHAPE.test(s);
        return true;
      }),
    );
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 40 }), (s) => {
        const t = parseIsoTimestamp(s);
        return !t.known || STRICT_SHAPE.test(s);
      }),
    );
  });

  it('P-0b [1.5] a string that is not the strict shape is never known (mutations of valid timestamps)', () => {
    const valid = fc
      .tuple(
        fc.integer({ min: 1000, max: 9999 }),
        fc.integer({ min: 1, max: 12 }),
        fc.integer({ min: 1, max: 28 }),
        fc.integer({ min: 0, max: 23 }),
        fc.integer({ min: 0, max: 59 }),
        fc.integer({ min: 0, max: 59 }),
      )
      .map(([y, mo, d, h, mi, s]) => format({ y, mo, d, h, mi, s }));
    fc.assert(
      fc.property(valid, fc.nat({ max: 30 }), fc.string({ maxLength: 2 }), fc.constantFrom('replace', 'insert', 'delete'), (v, at, ch, op) => {
        const i = at % (v.length + 1);
        const mutated =
          op === 'replace' ? v.slice(0, i) + ch + v.slice(i + 1) : op === 'insert' ? v.slice(0, i) + ch + v.slice(i) : v.slice(0, i) + v.slice(i + 1);
        const t = parseIsoTimestamp(mutated);
        return STRICT_SHAPE.test(mutated) || !t.known;
      }),
    );
  });

  it('P-0c [1.5] for valid parts, epochMs equals an independent computation (years 1000 to 9999)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1000, max: 9999 }),
        fc.integer({ min: 1, max: 12 }),
        fc.integer({ min: 1, max: 28 }),
        fc.integer({ min: 0, max: 23 }),
        fc.integer({ min: 0, max: 59 }),
        fc.integer({ min: 0, max: 59 }),
        fc.option(fc.stringMatching(/^[0-9]{1,9}$/), { nil: undefined }),
        (y, mo, d, h, mi, s, frac) => {
          const t = parseIsoTimestamp(format({ y, mo, d, h, mi, s, frac }));
          return t.known && t.epochMs === Date.UTC(y, mo - 1, d, h, mi, s, millisFromFraction(frac));
        },
      ),
    );
  });

  it('P-0d [1.5] a day is accepted exactly when it exists in that month and year', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1000, max: 9999 }), fc.integer({ min: 1, max: 12 }), fc.integer({ min: 1, max: 31 }), (y, mo, d) => {
        const t = parseIsoTimestamp(format({ y, mo, d, h: 0, mi: 0, s: 0 }));
        return t.known === d <= lastDayOfMonth(y, mo);
      }),
    );
  });

  it('P-0e [1.5] an out-of-range month, hour, minute or second is never known', () => {
    const base = { y: 2026, mo: 6, d: 15, h: 12, mi: 30, s: 30 };
    fc.assert(
      fc.property(
        fc.constantFrom('mo', 'h', 'mi', 's') as fc.Arbitrary<'mo' | 'h' | 'mi' | 's'>,
        fc.integer({ min: 0, max: 99 }),
        (field, value) => {
          const limit = { mo: [1, 12], h: [0, 23], mi: [0, 59], s: [0, 59] }[field] as [number, number];
          const t = parseIsoTimestamp(format({ ...base, [field]: value }));
          return t.known === (value >= limit[0] && value <= limit[1]);
        },
      ),
    );
  });
});
