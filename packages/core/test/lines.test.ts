import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { EXCERPT_LENGTH, MAX_LINE_LENGTH, excerptOf, inspectJson, readLines } from '../src/adapters/lines.js';
import type { ReadLinesOptions } from '../src/adapters/lines.js';
import type { LineRead } from '../src/adapters/lines.js';
import { validateEvents } from '../src/index.js';
import { promptEv } from './support/builders.js';
import { arbJsonObject } from './support/arbitraries.js';
import { arbOneLine, arbRawText, arbTokenSoup } from './support/arbitraries-text.js';

const session: ReadLinesOptions = { unit: 'line', diagnostics: false };
const acp: ReadLinesOptions = { unit: 'stream-index', diagnostics: true };

const read = (text: string, options: ReadLinesOptions = session): LineRead => readLines(text, 'f', options);
const reasons = (r: LineRead): string[] => r.rejected.map((x) => `${x.source.position}:${x.reason}`);
const nested = (levels: number): string => '{"a":'.repeat(levels - 1) + '{}' + '}'.repeat(levels - 1);

describe('readLines: line splitting', () => {
  it('[2.1] empty text has no lines', () => {
    expect(read('')).toEqual({ parsed: [], rejected: [], recordsRead: 0 });
    expect(read('\uFEFF')).toEqual({ parsed: [], rejected: [], recordsRead: 0 });
  });

  it('[2.11] a final line without a newline is read when it parses', () => {
    const r = read('{"a":1}\n{"b":2}');
    expect(r.recordsRead).toBe(2);
    expect(r.parsed.map((p) => p.record)).toEqual([{ a: 1 }, { b: 2 }]);
    expect(r.rejected).toEqual([]);
  });

  it('[2.1] an empty last line with no newline is not a line, but a whitespace-only one is', () => {
    expect(read('{"a":1}\n').recordsRead).toBe(1);
    expect(read('{"a":1}\n ').recordsRead).toBe(2);
    expect(reasons(read('{"a":1}\n '))).toEqual(['2:blank-line']);
    expect(read('{"a":1}\n\n').recordsRead).toBe(2);
  });

  it('[2.11] a line is truncated only when it is the last one and has no newline of its own', () => {
    expect(reasons(read('@\n'))).toEqual(['1:invalid-json']);
    expect(reasons(read('@\n '))).toEqual(['1:invalid-json', '2:blank-line']);
    expect(reasons(read('@'))).toEqual(['1:truncated-final-line']);
  });

  it('[2.1] a final newline does not add an empty line', () => {
    expect(read('{"a":1}\n').recordsRead).toBe(1);
    expect(read('{"a":1}\n\n').recordsRead).toBe(2); // the second line is blank
    expect(reasons(read('{"a":1}\n\n'))).toEqual(['2:blank-line']);
    expect(read('\n').recordsRead).toBe(1);
  });

  it('[2.11] a final line without a newline is rejected as truncated when it does not parse', () => {
    const r = read('{"a":1}\n{"b":');
    expect(reasons(r)).toEqual(['2:truncated-final-line']);
    expect(r.rejected[0]).toMatchObject({ class: 'malformed', excerpt: '{"b":' });
  });

  it('[2.8] a bad line that has its newline is invalid-json, not truncated', () => {
    expect(reasons(read('{"b":\n{"a":1}\n'))).toEqual(['1:invalid-json']);
    expect(reasons(read('{"b":\n{"a":1}'))).toEqual(['1:invalid-json']); // not the last line
    expect(reasons(read('{"b":\n'))).toEqual(['1:invalid-json']); // newline present: not truncated
    expect(reasons(read('{"b":'))).toEqual(['1:truncated-final-line']);
  });

  it('[2.8] CRLF line endings are accepted, and only one \\r is removed', () => {
    const r = read('{"a":1}\r\n{"b":2}\r\n');
    expect(r.parsed.map((p) => p.record)).toEqual([{ a: 1 }, { b: 2 }]);
    expect(r.recordsRead).toBe(2);
    expect(read('\r\n').rejected[0]?.reason).toBe('blank-line');
    expect(read('{"a":1}\r').parsed).toHaveLength(1); // a lone \r before the end of text
  });

  it('[2.8] a byte order mark at the start is removed, and one inside a line is not', () => {
    expect(read('\uFEFF{"a":1}\n').parsed.map((p) => p.record)).toEqual([{ a: 1 }]);
    expect(reasons(read('{"a":1}\n\uFEFF{"b":2}\n'))).toEqual(['2:invalid-json']);
    expect(read('\uFEFF\uFEFF{"a":1}\n').parsed).toHaveLength(0); // only one is removed
  });

  it('[2.10] session lines are numbered from 1, stream lines from 0, and blank lines count', () => {
    const text = '\n{"a":1}\n\n{"b":2}\n';
    expect(read(text).parsed.map((p) => p.source)).toEqual([
      { label: 'f', unit: 'line', position: 2 },
      { label: 'f', unit: 'line', position: 4 },
    ]);
    expect(read(text, acp).parsed.map((p) => p.source)).toEqual([
      { label: 'f', unit: 'stream-index', position: 1 },
      { label: 'f', unit: 'stream-index', position: 3 },
    ]);
    expect(read(text).rejected.map((x) => x.source.position)).toEqual([1, 3]);
    expect(read(text, acp).rejected.map((x) => x.source.position)).toEqual([0, 2]);
  });

  it('[2.10] the source label is the one the caller passed', () => {
    expect(readLines('{"a":1}', 'my file.jsonl', session).parsed[0]?.source.label).toBe('my file.jsonl');
  });
});

describe('readLines: classes of rejected lines', () => {
  it('[2.8] blank and whitespace-only lines are rejected as blank', () => {
    const r = read('\n   \n\t\n \u00a0 \n{"a":1}');
    expect(reasons(r)).toEqual(['1:blank-line', '2:blank-line', '3:blank-line', '4:blank-line']);
    expect(r.rejected.every((x) => x.class === 'blank')).toBe(true);
  });

  it('[2.8] text that is not JSON is invalid-json', () => {
    for (const bad of ['abc', '{', '{"a":}', "{'a':1}", '{"a":1,}', '{"a":1} extra', '\u0000', '{"a":NaN}', 'undefined']) {
      expect(reasons(read(bad + '\n')), bad).toEqual(['1:invalid-json']);
    }
  });

  it('[2.8] valid JSON that is not an object is not-object', () => {
    for (const v of ['[]', '[{"a":1}]', '"text"', '5', '-0.5', 'null', 'true', 'false']) {
      expect(reasons(read(v + '\n')), v).toEqual(['1:not-object']);
    }
  });

  it('[2.9] nesting of 64 levels is read and 65 is too-deep', () => {
    expect(read(nested(64) + '\n').parsed).toHaveLength(1);
    expect(reasons(read(nested(65) + '\n'))).toEqual(['1:too-deep']);
    const arrayInObject = '{"a":' + '['.repeat(63) + ']'.repeat(63) + '}';
    expect(read(arrayInObject + '\n').parsed).toHaveLength(1); // 1 + 63 levels
    expect(reasons(read('{"a":' + '['.repeat(64) + ']'.repeat(64) + '}\n'))).toEqual(['1:too-deep']);
  });

  it('[2.9] a record the reader accepts at the depth limit is a valid raw field for an Event', () => {
    const accepted = read(nested(64) + '\n').parsed[0]?.record;
    expect(accepted).toBeDefined();
    const event = { ...promptEv(0), raw: accepted };
    expect(validateEvents([event])).toEqual([]);
    const tooDeep = JSON.parse(nested(65)) as Record<string, unknown>;
    expect(validateEvents([{ ...promptEv(0), raw: tooDeep }]).map((v) => v.code)).toEqual(['too-deep']);
  });

  it('[1.10] negative zero is read as 0, and a number that is not finite rejects the line', () => {
    const r = read('{"a":-0,"b":[-0.0,{"c":-0e5}]}\n{"a":1e999}\n{"a":[-1e999]}\n{"a":1e-999}\n{"a":1e308}\n');
    expect(reasons(r)).toEqual(['2:number-out-of-range', '3:number-out-of-range']);
    expect(r.rejected.every((x) => x.class === 'malformed')).toBe(true);
    expect(r.parsed).toHaveLength(3);
    expect(JSON.stringify(r.parsed[0]?.record)).toBe('{"a":0,"b":[0,{"c":0}]}');
    expect(Object.is((r.parsed[0]?.record as { a: number }).a, 0)).toBe(true);
    expect(r.parsed[1]?.record).toEqual({ a: 0 }); // underflow gives 0, which is finite
    expect(r.parsed[2]?.record).toEqual({ a: 1e308 });
  });

  it('[1.10] a record the reader accepts always passes the contract validator as raw', () => {
    const line = '{"n":[-0,5e-324,1.7976931348623157e308],"s":"-0"}\n';
    const record = read(line).parsed[0]?.record;
    expect(validateEvents([{ ...promptEv(0), raw: record }])).toEqual([]);
  });

  it('[2.9] very deep nesting is rejected quickly, without a stack overflow', () => {
    const n = 100_000;
    expect(reasons(read('{"a":'.repeat(n) + '1' + '}'.repeat(n) + '\n'))).toEqual(['1:too-deep']);
    expect(['1:invalid-json', '1:not-object']).toContain(reasons(read('['.repeat(n) + ']'.repeat(n) + '\n'))[0]);
    expect(reasons(read('['.repeat(n) + '\n'))).toEqual(['1:invalid-json']);
    expect(reasons(read('['.repeat(n)))).toEqual(['1:truncated-final-line']);
  });

  it('[2.9] a line of exactly the maximum length is read and one unit longer is rejected', () => {
    const wrap = (n: number): string => {
      const head = '{"a":"';
      const tail = '"}';
      return head + 'x'.repeat(n - head.length - tail.length) + tail;
    };
    const atLimit = wrap(MAX_LINE_LENGTH);
    expect(atLimit).toHaveLength(MAX_LINE_LENGTH);
    expect(read(atLimit + '\n').parsed).toHaveLength(1);
    const over = read(wrap(MAX_LINE_LENGTH + 1) + '\n{"b":2}\n');
    expect(reasons(over)).toEqual(['1:line-too-long']);
    expect(over.rejected[0]).toMatchObject({ class: 'malformed' });
    expect(over.rejected[0]?.excerpt).toHaveLength(EXCERPT_LENGTH);
    expect(over.parsed).toHaveLength(1);
  });

  it('[3.14] with diagnostics on, a bracketed log level is a diagnostic line', () => {
    for (const level of ['INFO', 'WARN', 'ERROR', 'DEBUG', 'TRACE']) {
      const r = read(`[${level}] [KRS] <-- done totalEvents=7\n{"a":1}\n`, acp);
      expect(r.rejected).toHaveLength(1);
      expect(r.rejected[0]).toMatchObject({ reason: 'diagnostic-line', class: 'diagnostic', source: { position: 0 } });
      expect(r.parsed).toHaveLength(1);
    }
  });

  it('[3.14] a diagnostic line may have leading spaces, and is a diagnostic even without a newline', () => {
    expect(reasons(read('  [INFO] x\n', acp))).toEqual(['0:diagnostic-line']);
    expect(reasons(read('{"a":1}\n[INFO] cut off', acp))).toEqual(['1:diagnostic-line']);
  });

  it('[3.14] without the option, or with other text, a bracketed line is just invalid JSON', () => {
    expect(reasons(read('[INFO] x\n'))).toEqual(['1:invalid-json']);
    expect(reasons(read('[info] x\n', acp))).toEqual(['0:invalid-json']);
    expect(reasons(read('[INFOX] x\n', acp))).toEqual(['0:invalid-json']);
    expect(reasons(read('x [INFO] x\n', acp))).toEqual(['0:invalid-json']);
  });

  it('[3.14] a JSON array that starts with a bracket is not a diagnostic', () => {
    expect(reasons(read('[1,2]\n["INFO"]\n', acp))).toEqual(['0:not-object', '1:not-object']);
  });

  it('[2.8, 3.9] a rejected line keeps at most 200 characters, and never half of a surrogate pair', () => {
    const long = 'x'.repeat(500);
    expect(read(long + '\n').rejected[0]?.excerpt).toBe('x'.repeat(200));
    expect(read('short\n').rejected[0]?.excerpt).toBe('short');
    const pair = '😀';
    const cut = 'a'.repeat(EXCERPT_LENGTH - 1) + pair + 'tail';
    const ex = read(cut + '\n').rejected[0]?.excerpt ?? '';
    expect(ex).toBe('a'.repeat(EXCERPT_LENGTH - 1));
    expect(excerptOf('a'.repeat(EXCERPT_LENGTH - 2) + pair + 'tail')).toBe('a'.repeat(EXCERPT_LENGTH - 2) + pair);
    expect(excerptOf('x'.repeat(200))).toHaveLength(200);
  });
});

describe('readLines: odd characters', () => {
  it('[2.9] lone surrogates inside a JSON string are read as they are', () => {
    const escaped = read('{"a":"\\ud800"}\n');
    expect(escaped.parsed[0]?.record).toEqual({ a: '\ud800' });
    const literal = read('{"a":"\ud800x"}\n');
    expect(literal.parsed[0]?.record).toEqual({ a: '\ud800x' });
  });

  it('[2.9] a NUL character in a line is invalid JSON, and inside a string it is invalid JSON too', () => {
    expect(reasons(read('\u0000\n'))).toEqual(['1:invalid-json']);
    expect(reasons(read('{"a":"\u0000"}\n'))).toEqual(['1:invalid-json']);
    expect(read('{"a":"\\u0000"}\n').parsed).toHaveLength(1);
  });

  it('[2.9] a line separator character is part of the line, not a line break', () => {
    const r = read('{"a":"x\u2028y"}\n{"b":2}\n');
    expect(r.recordsRead).toBe(2);
    expect(r.parsed[0]?.record).toEqual({ a: 'x\u2028y' });
  });

  it('[2.9] __proto__ and constructor keys stay ordinary own properties', () => {
    const r = read('{"__proto__":{"x":1},"constructor":[1]}\n');
    const record = r.parsed[0]?.record as Record<string, unknown>;
    expect(Object.hasOwn(record, '__proto__')).toBe(true);
    expect(Object.hasOwn(record, 'constructor')).toBe(true);
    expect(Object.getPrototypeOf(record)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>)['x']).toBeUndefined(); // nothing leaked to Object.prototype
  });
});

describe('inspectJson', () => {
  it('[2.9] counts the root as level 1 and does not follow scalars', () => {
    expect(inspectJson({}, 1)).toBe('ok');
    expect(inspectJson({ a: {} }, 1)).toBe('too-deep');
    expect(inspectJson({ a: [[]] }, 3)).toBe('ok');
    expect(inspectJson({ a: [[]] }, 2)).toBe('too-deep');
    expect(inspectJson({ a: 1, b: 'x', c: null }, 1)).toBe('ok');
  });

  it('[2.9] works on very deep data', () => {
    let v: unknown = {};
    for (let i = 0; i < 200_000; i++) v = { a: v };
    expect(inspectJson(v, 64)).toBe('too-deep');
  });

  it('[1.10] replaces negative zero with 0 at any depth, in objects and arrays, and nothing else', () => {
    const v = { a: -0, b: [-0, 1, { c: -0 }], d: 0, e: -1, f: '-0', g: null };
    expect(inspectJson(v, 64)).toBe('ok');
    expect(Object.is(v.a, 0)).toBe(true);
    expect(Object.is(v.b[0], 0)).toBe(true);
    expect(Object.is((v.b[2] as { c: number }).c, 0)).toBe(true);
    expect(v).toEqual({ a: 0, b: [0, 1, { c: 0 }], d: 0, e: -1, f: '-0', g: null });
    expect(Object.is(v.e, -1)).toBe(true);
  });

  it('[1.10] rejects numbers that are not finite', () => {
    expect(inspectJson({ a: Number.POSITIVE_INFINITY }, 64)).toBe('bad-number');
    expect(inspectJson({ a: [1, Number.NEGATIVE_INFINITY] }, 64)).toBe('bad-number');
    expect(inspectJson({ a: Number.NaN }, 64)).toBe('bad-number');
    expect(inspectJson({ a: Number.MAX_VALUE, b: Number.MIN_VALUE }, 64)).toBe('ok');
  });

  it('[1.10] keeps an own __proto__ key as data when it normalises a value', () => {
    const v = JSON.parse('{"__proto__":-0,"x":1}') as Record<string, unknown>;
    expect(inspectJson(v, 64)).toBe('ok');
    expect(Object.getPrototypeOf(v)).toBe(Object.prototype);
    expect(Object.is(Object.getOwnPropertyDescriptor(v, '__proto__')?.value, 0)).toBe(true);
  });
});

// --- properties ---

type LineKind = 'object' | 'array' | 'scalar' | 'blank' | 'garbage' | 'diagnostic';
interface LineSpec {
  kind: LineKind;
  text: string;
  crlf: boolean;
}

const arbLineSpec: fc.Arbitrary<LineSpec> = fc.oneof(
  arbJsonObject.map((o): { kind: LineKind; text: string } => ({ kind: 'object', text: JSON.stringify(o) })),
  fc.constantFrom('[]', '[1,2]', '"s"', '5', 'null', 'true').map((text) => ({ kind: 'array' as LineKind, text })).filter((l) => l.text.startsWith('[')),
  fc.constantFrom('"s"', '5', 'null', 'true', '-1.5').map((text) => ({ kind: 'scalar' as LineKind, text })),
  fc.constantFrom('', ' ', '\t', '  \t ').map((text) => ({ kind: 'blank' as LineKind, text })),
  // Starts with a character that no JSON value starts with, so it never parses.
  arbOneLine.map((s) => ({ kind: 'garbage' as LineKind, text: '@' + s })),
  arbOneLine.map((s) => ({ kind: 'diagnostic' as LineKind, text: '[WARN] ' + s })),
).chain((l) => fc.boolean().map((crlf) => ({ ...l, crlf })));

// What the reader must say about a line, worked out from how the line was generated.
function expected(spec: LineSpec, isLast: boolean, terminated: boolean, diagnostics: boolean): string {
  switch (spec.kind) {
    case 'object':
      return 'parsed';
    case 'array':
    case 'scalar':
      return 'not-object';
    case 'blank':
      return 'blank-line';
    case 'diagnostic':
      return diagnostics ? 'diagnostic-line' : isLast && !terminated ? 'truncated-final-line' : 'invalid-json';
    case 'garbage':
      return isLast && !terminated ? 'truncated-final-line' : 'invalid-json';
  }
}

describe('readLines: properties', () => {
  it('P-4a [2.8, 3.9, 9.5] each generated line is classified once, as the generator says, with the right position', () => {
    fc.assert(
      fc.property(
        fc.array(arbLineSpec, { maxLength: 12 }),
        fc.boolean(), // text ends with a newline
        fc.boolean(), // starts with a byte order mark
        fc.boolean(), // diagnostics on
        (allSpecs, terminated, bom, diagnostics) => {
          const unit = diagnostics ? 'stream-index' : 'line';
          const text =
            (bom ? '\uFEFF' : '') +
            allSpecs.map((s, i) => s.text + (i === allSpecs.length - 1 && !terminated ? '' : s.crlf ? '\r\n' : '\n')).join('');
          // An empty last line with no line ending adds no characters, so it is not a line (design 5.1).
          const last = allSpecs[allSpecs.length - 1];
          const droppedEmptyLast = last !== undefined && !terminated && last.text === '';
          const specs = droppedEmptyLast ? allSpecs.slice(0, -1) : allSpecs;
          // The new last line then ends with the line ending it was written with.
          const lastLineTerminated = terminated || droppedEmptyLast;
          const r = readLines(text, 'f', { unit, diagnostics });

          expect(r.recordsRead).toBe(specs.length);
          expect(r.parsed.length + r.rejected.length).toBe(r.recordsRead);

          const outcome = new Map<number, string>();
          for (const p of r.parsed) outcome.set(p.source.position, 'parsed');
          for (const x of r.rejected) {
            expect(outcome.has(x.source.position)).toBe(false); // disjoint
            outcome.set(x.source.position, x.reason);
            expect(x.excerpt.length).toBeLessThanOrEqual(EXCERPT_LENGTH);
          }
          specs.forEach((s, i) => {
            const position = unit === 'line' ? i + 1 : i;
            expect(outcome.get(position), `line ${i} (${s.kind})`).toBe(expected(s, i === specs.length - 1, lastLineTerminated, diagnostics));
          });
          return outcome.size === specs.length;
        },
      ),
    );
  });

  it('P-4b [2.8, 3.9, 9.5] parsed records equal the JSON of their line, in order, and positions only increase', () => {
    fc.assert(
      fc.property(fc.array(arbLineSpec, { maxLength: 12 }), (specs) => {
        const text = specs.map((s) => s.text + '\n').join('');
        const r = readLines(text, 'f', session);
        const objects = specs.filter((s) => s.kind === 'object').map((s) => JSON.parse(s.text) as unknown);
        expect(r.parsed.map((p) => JSON.stringify(p.record))).toEqual(objects.map((o) => JSON.stringify(o)));
        const positions = [...r.parsed.map((p) => p.source.position), ...r.rejected.map((x) => x.source.position)].sort((a, b) => a - b);
        expect(positions).toEqual(specs.map((_, i) => i + 1));
        for (const list of [r.parsed.map((p) => p.source.position), r.rejected.map((x) => x.source.position)]) {
          expect(list.every((p, i) => i === 0 || p > (list[i - 1] as number))).toBe(true);
        }
        return true;
      }),
    );
  });

  it('P-4c [2.8, 3.9, 9.5] for any text, the lines classified equal the physical lines (counted another way)', () => {
    fc.assert(
      fc.property(arbRawText, fc.boolean(), (text, diagnostics) => {
        const unit = diagnostics ? 'stream-index' : 'line';
        const r = readLines(text, 'f', { unit, diagnostics });
        const t = text.startsWith('\uFEFF') ? text.slice(1) : text;
        const newlines = (t.match(/\n/g) ?? []).length;
        const physical = newlines + (t.length > 0 && !t.endsWith('\n') ? 1 : 0);
        const positions = [...r.parsed.map((p) => p.source.position), ...r.rejected.map((x) => x.source.position)].sort((a, b) => a - b);
        const first = unit === 'line' ? 1 : 0;
        return r.recordsRead === physical && r.parsed.length + r.rejected.length === physical && positions.every((p, i) => p === first + i);
      }),
    );
  });

  it('P-3a [2.9, 3.12] the reader never throws, for any text, label or option', () => {
    const texts = fc.oneof(arbRawText, arbTokenSoup, fc.string({ unit: 'binary', maxLength: 200 }));
    fc.assert(
      fc.property(texts, fc.string({ maxLength: 10 }), fc.boolean(), (text, label, diagnostics) => {
        const r = readLines(text, label, { unit: diagnostics ? 'stream-index' : 'line', diagnostics });
        return r.recordsRead === r.parsed.length + r.rejected.length;
      }),
    );
  });

  it('P-3b [2.9, 3.12] cutting valid text at every position never throws and keeps the earlier records', () => {
    const base = '{"a":1}\n{"b":[1,2,{"c":"x"}]}\n[INFO] note\n{"d":null}\n';
    for (let cut = 0; cut <= base.length; cut++) {
      const r = readLines(base.slice(0, cut), 'f', acp);
      expect(r.parsed.length + r.rejected.length).toBe(r.recordsRead);
      const complete = base.slice(0, cut).split('\n').slice(0, -1);
      const completeObjects = complete.filter((l) => l.startsWith('{')).length;
      expect(r.parsed.length).toBeGreaterThanOrEqual(completeObjects);
    }
  });

  it('P-4d [2.8] a result is the same when the same text is read again', () => {
    fc.assert(fc.property(arbRawText, (text) => JSON.stringify(readLines(text, 'f', session)) === JSON.stringify(readLines(text, 'f', session))));
  });
});
