import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { lineAt, loadLog, parseAcpStream, parseSessionJsonl } from '../src/index.js';
import type { SourcePointer } from '../src/index.js';
import { excerptOf, readLines } from '../src/adapters/lines.js';
import { arbAcpText, arbRawText, arbSessionText } from './support/arbitraries-text.js';

const line = (position: number, label = 'f'): SourcePointer => ({ label, unit: 'line', position });
const idx = (position: number, label = 'f'): SourcePointer => ({ label, unit: 'stream-index', position });

describe('lineAt: unit tests', () => {
  it('[10.5] the unit line counts from 1 and stream-index from 0', () => {
    const text = 'a\nb\nc\n';
    expect([1, 2, 3].map((p) => lineAt(text, line(p)))).toEqual(['a', 'b', 'c']);
    expect([0, 1, 2].map((p) => lineAt(text, idx(p)))).toEqual(['a', 'b', 'c']);
  });

  it('[10.5] position 0 is no line for the unit line, and a position past the end is no line for either unit', () => {
    expect(lineAt('a\nb\n', line(0))).toBeNull();
    expect(lineAt('a\nb\n', line(3))).toBeNull();
    expect(lineAt('a\nb\n', idx(2))).toBeNull();
    expect(lineAt('a\nb\n', idx(-1))).toBeNull();
    expect(lineAt('a\nb\n', line(-1))).toBeNull();
  });

  it('[10.5] a leading byte order mark is removed, and CRLF endings lose their \\r (one only)', () => {
    expect(lineAt('\ufeffa\r\nb\r\r\nc', line(1))).toBe('a');
    expect(lineAt('\ufeffa\r\nb\r\r\nc', line(2))).toBe('b\r');
    expect(lineAt('\ufeffa\r\nb\r\r\nc', line(3))).toBe('c');
    expect(lineAt('a\rb\n', line(1))).toBe('a\rb');
  });

  it('[10.5] a final line with and without a newline, and no empty segment after the final newline', () => {
    expect(lineAt('a\nb', line(2))).toBe('b');
    expect(lineAt('a\nb\n', line(2))).toBe('b');
    expect(lineAt('a\nb\n', line(3))).toBeNull();
    expect(lineAt('a\n\n', line(2))).toBe('');
    expect(lineAt('a\n\n', line(3))).toBeNull();
  });

  it('[10.5] blank lines count, and empty text and a lone byte order mark have no line', () => {
    expect(lineAt('a\n\n\nb', line(3))).toBe('');
    expect(lineAt('a\n\n\nb', line(4))).toBe('b');
    expect(lineAt('', line(1))).toBeNull();
    expect(lineAt('', idx(0))).toBeNull();
    expect(lineAt('\ufeff', line(1))).toBeNull();
    expect(lineAt('\n', line(1))).toBe('');
  });

  it('[10.5] the whole line is returned, not the 200-character excerpt', () => {
    const long = 'x'.repeat(5000);
    expect(lineAt(`${long}\n`, line(1))).toBe(long);
  });

  it('[10.5] the label is not checked: the caller passes the text the label names', () => {
    expect(lineAt('a\n', line(1, 'other file'))).toBe('a');
    expect(lineAt('a\n', line(1, ''))).toBe('a');
  });

  it('[10.5] a position that is not a safe integer is no line', () => {
    for (const p of [1.5, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 2, 2 ** 53, -0.5, 1e21]) {
      expect(lineAt('a\nb\n', line(p)), String(p)).toBeNull();
      expect(lineAt('a\nb\n', idx(p)), String(p)).toBeNull();
    }
  });

  it('[10.5] negative zero is position 0', () => {
    expect(lineAt('a\n', idx(-0))).toBe('a');
    expect(lineAt('a\n', line(-0))).toBeNull();
  });

  it('[10.5] a pointer that is not well formed is no line: not an object, a missing or wrong field, another unit', () => {
    const bad: unknown[] = [null, undefined, 5, 'x', [], true, {}, { label: 'f', unit: 'line' }, { label: 'f', position: 1 }, { unit: 'line', position: 1 }, { label: 5, unit: 'line', position: 1 }, { label: 'f', unit: 'row', position: 1 }, { label: 'f', unit: 'line', position: '1' }, { label: 'f', unit: 'line', position: null }, { label: 'f', unit: 'line', position: 1n }];
    for (const p of bad) expect(lineAt('a\nb\n', p as SourcePointer), JSON.stringify(p, (_k, v) => (typeof v === 'bigint' ? 'bigint' : v))).toBeNull();
  });

  it('[10.5] inherited fields do not make a pointer', () => {
    const proto = { label: 'f', unit: 'line', position: 1 };
    expect(lineAt('a\n', Object.create(proto) as SourcePointer)).toBeNull();
  });

  it('[10.5] a text that is not a string is no line, and an extra field on the pointer is ignored', () => {
    for (const t of [null, undefined, 5, {}, []]) expect(lineAt(t as never, line(1))).toBeNull();
    expect(lineAt('a\n', { ...line(1), extra: 1 } as unknown as SourcePointer)).toBe('a');
  });

  it('[10.5] a getter that throws does not escape', () => {
    const hostile = {} as SourcePointer;
    Object.defineProperty(hostile, 'label', { get() { throw new Error('x'); }, enumerable: true });
    expect(lineAt('a\n', hostile)).toBeNull();
  });

  it('[10.5] a line that contains the other unit\'s separators or JSON text is returned as it is', () => {
    expect(lineAt('{"a":"x\\ny"}\n{"b":1}\n', line(1))).toBe('{"a":"x\\ny"}');
  });
});

describe('lineAt: properties', () => {
  it('[10.5] it equals the readLines line at every position of any text, for both units', () => {
    fc.assert(
      fc.property(fc.oneof(arbRawText, fc.string({ unit: 'binary', maxLength: 80 })), (text) => {
        const lines = readLines(text, 'f', { unit: 'line', diagnostics: false });
        const all = [...lines.parsed.map((p) => [p.source.position, p.record] as const)];
        // every physical line: parsed or rejected, in order
        const positions = [...lines.parsed.map((p) => p.source.position), ...lines.rejected.map((r) => r.source.position)].sort((a, b) => a - b);
        expect(positions).toEqual(Array.from({ length: lines.recordsRead }, (_, i) => i + 1));
        for (const position of positions) expect(lineAt(text, line(position)), String(position)).not.toBeNull();
        expect(lineAt(text, line(lines.recordsRead + 1))).toBeNull();
        expect(lineAt(text, idx(lines.recordsRead))).toBeNull();
        for (const [position, record] of all) expect(JSON.parse(lineAt(text, line(position)) as string)).toEqual(record);
      }),
    );
  });

  it('[10.5] for every Event of any session text, the line parses to the Event\'s raw, and for every rejected record the excerpt matches', () => {
    fc.assert(
      fc.property(arbSessionText, (text) => {
        const r = parseSessionJsonl(text, 'f');
        for (const e of r.events) expect(JSON.parse(lineAt(text, e.source) as string)).toEqual(e.raw);
        for (const x of r.rejected) expect(excerptOf(lineAt(text, x.source) as string)).toBe(x.excerpt);
      }),
    );
  });

  it('[10.5] the same for any ACP text, whose pointers are stream indexes', () => {
    fc.assert(
      fc.property(arbAcpText, (text) => {
        const r = parseAcpStream(text, 'f');
        for (const e of r.events) {
          expect(e.source.unit).toBe('stream-index');
          expect(JSON.parse(lineAt(text, e.source) as string)).toEqual(e.raw);
        }
        for (const x of r.rejected) expect(excerptOf(lineAt(text, x.source) as string)).toBe(x.excerpt);
      }),
    );
  });

  it('[10.5] it agrees with loadLog for a loaded text, whichever format was detected', () => {
    fc.assert(
      fc.property(fc.oneof(arbSessionText, arbAcpText), (text) => {
        const loaded = loadLog(text, 'f');
        for (const e of loaded.events) expect(JSON.parse(lineAt(text, e.source) as string)).toEqual(e.raw);
      }),
    );
  });

  it('[10.5] it never throws for any text and any value as the pointer', () => {
    fc.assert(
      fc.property(fc.oneof(fc.string({ unit: 'binary', maxLength: 60 }), fc.anything()), fc.anything(), (text, pointer) => {
        const out = lineAt(text as string, pointer as SourcePointer);
        expect(out === null || typeof out === 'string').toBe(true);
      }),
    );
  });

  it('[10.5] it returns a string exactly when the pointer is well formed and in range', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 60 }), fc.constantFrom<'line' | 'stream-index'>('line', 'stream-index'), fc.integer({ min: -3, max: 12 }), (text, unit, position) => {
        const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
        const parts = body === '' ? [] : body.split('\n');
        if (body.endsWith('\n')) parts.pop();
        const index = unit === 'line' ? position - 1 : position;
        const expected = index >= 0 && index < parts.length ? (parts[index] as string).replace(/\r$/, '') : null;
        expect(lineAt(text, { label: 'f', unit, position })).toBe(expected);
      }),
    );
  });
});
