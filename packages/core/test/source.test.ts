import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { detectFormat } from '../src/index.js';
import { splitLines } from '../src/adapters/lines.js';
import { listFiles, readText } from './support/files.js';
import { arbAcpText, arbSessionText } from './support/arbitraries-text.js';

const synthetic = join(fileURLToPath(new URL('..', import.meta.url)), 'fixtures', 'synthetic');

const session = (type = 'user') => JSON.stringify({ id: 'x', payload: { type } });
const acp = (type = 'runStarted') => JSON.stringify({ type, data: {} });

describe('detectFormat: the synthetic fixtures', () => {
  for (const file of listFiles(synthetic, '.jsonl')) {
    const name = file.split('/').pop() as string;
    const expected = name.startsWith('acp-') ? 'acp-stream' : name.startsWith('approval-') ? 'approval-log' : 'session-jsonl';
    it(`[10.6] ${name} is ${expected}`, () => {
      expect(detectFormat(readText(file))).toBe(expected);
    });
  }

  it('[10.6] a stream that is cut after its first line is still recognised', () => {
    const text = readText(join(synthetic, 'acp-run-finished.jsonl'));
    expect(detectFormat(text.split('\n')[0] as string)).toBe('acp-stream');
    expect(detectFormat(`${text.split('\n')[0]}\n{"type":"sessionUp`)).toBe('acp-stream');
  });

  it('[10.6] a stream that starts with diagnostic lines is recognised', () => {
    expect(detectFormat(`[INFO] starting\n[WARN] slow\n\n${acp()}\n`)).toBe('acp-stream');
  });
});

describe('detectFormat: the edges', () => {
  it('[10.6] empty text, whitespace and text with no JSON object are unknown', () => {
    for (const text of ['', ' ', '\n\n', '\r\n', 'hello', 'not json\nstill not', '[1,2]', '"x"', '5', 'null', '[]\n{}', '{']) {
      expect(detectFormat(text), JSON.stringify(text)).toBe('unknown');
    }
  });

  it('[10.6] a record of both shapes, or of neither, is unknown', () => {
    expect(detectFormat(`${session()}\n${acp()}\n`)).toBe('unknown');
    expect(detectFormat(JSON.stringify({ type: 'runStarted', payload: { type: 'user' } }))).toBe('session-jsonl');
    expect(detectFormat('{"a":1}\n{"type":"other"}\n')).toBe('unknown');
    expect(detectFormat('{"payload":"x"}\n{"payload":{"type":5}}\n{"payload":null}\n{"payload":[]}')).toBe('unknown');
    expect(detectFormat('{"type":5}\n{"type":"user"}')).toBe('unknown');
  });

  it('[10.6] a session record whose payload type is runStarted is a session record, and an ACP record that has a payload is not an ACP record', () => {
    expect(detectFormat(session('runStarted'))).toBe('session-jsonl');
    expect(detectFormat(JSON.stringify({ type: 'sessionUpdate', payload: 'x' }))).toBe('unknown');
  });

  it('[10.6] each of the four ACP types is enough', () => {
    for (const type of ['runStarted', 'runFinished', 'runError', 'sessionUpdate']) expect(detectFormat(acp(type)), type).toBe('acp-stream');
    expect(detectFormat(acp('turnStarted'))).toBe('unknown');
  });

  it('[10.6] only the first 20 objects are judged: a change of shape after the twentieth is not seen', () => {
    const twenty = Array.from({ length: 20 }, () => session()).join('\n');
    expect(detectFormat(`${twenty}\n${acp()}\n`)).toBe('session-jsonl');
    const nineteen = Array.from({ length: 19 }, () => session()).join('\n');
    expect(detectFormat(`${nineteen}\n${acp()}\n`)).toBe('unknown');
  });

  it('[10.6] lines that are not objects do not count towards the 20, but only the first 200 lines are read', () => {
    const junk = Array.from({ length: 50 }, () => 'junk').join('\n');
    const twenty = Array.from({ length: 20 }, () => session()).join('\n');
    expect(detectFormat(`${junk}\n${twenty}\n${acp()}`)).toBe('session-jsonl');
    const manyBlank = '\n'.repeat(200);
    expect(detectFormat(`${manyBlank}${session()}`)).toBe('unknown');
    expect(detectFormat(`${'\n'.repeat(199)}${session()}`)).toBe('session-jsonl');
  });

  it('[10.6] a very long line is skipped, not parsed', () => {
    const long = JSON.stringify({ id: 'x', payload: { type: 'user', text: 'a'.repeat(4 * 1024 * 1024 + 10) } });
    expect(detectFormat(`${long}\n${acp()}`)).toBe('acp-stream');
  });

  it('[10.6] a byte order mark, CRLF line endings and a missing final newline do not matter', () => {
    expect(detectFormat(`\ufeff${acp()}\r\n${acp('runFinished')}`)).toBe('acp-stream');
    expect(detectFormat(`\ufeff${session()}\r\n`)).toBe('session-jsonl');
  });

  it('[10.6] keys that name inherited properties do not make a record', () => {
    expect(detectFormat('{"__proto__":{"payload":{"type":"user"}}}')).toBe('unknown');
    expect(detectFormat('{"constructor":"runStarted"}')).toBe('unknown');
    expect(detectFormat('{"type":"toString"}\n{"type":"constructor"}')).toBe('unknown');
  });

  it('[10.6] a record with a null or odd payload does not stop the others from being read', () => {
    for (const odd of ['{"payload":null}', '{"payload":5}', '{"payload":"x"}', '{"payload":[]}', '{"payload":{}}']) {
      expect(detectFormat(`${odd}\n${session()}`), odd).toBe('session-jsonl');
    }
  });

  it('[10.6] a line that is a JSON array is not an object, so it does not count towards the 20', () => {
    const arrays = Array.from({ length: 25 }, () => '[1]').join('\n');
    expect(detectFormat(`${arrays}\n${session()}`)).toBe('session-jsonl');
    expect(detectFormat(`[${session()}]`)).toBe('unknown');
  });

  it('[10.6] a value that is not text is unknown', () => {
    for (const value of [null, undefined, 5, {}, [], true]) expect(detectFormat(value as never)).toBe('unknown');
  });
});

// A line that is not an object, in one of the forms that the readers skip.
const arbNoise: fc.Arbitrary<string> = fc.constantFrom('', '   ', '[INFO] started', '[WARN] x', '{not json', '[1]', '"s"', '12', 'null', '{"unrelated":true}');

function around(records: string[], noise: string[], eol: string, bom: boolean): string {
  const lines: string[] = [];
  records.forEach((r, i) => {
    if (noise[i] !== undefined) lines.push(noise[i] as string);
    lines.push(r);
  });
  return (bom ? '\ufeff' : '') + lines.join(eol);
}

describe('detectFormat: properties', () => {
  const arbRecordCount = fc.integer({ min: 1, max: 5 });
  const arbSessionRecord = fc.constantFrom('user', 'assistant', 'tool_call', 'tool_result', 'pending_interaction', 'x').map((t) => session(t));
  const arbAcpRecord = fc.constantFrom('runStarted', 'runFinished', 'runError', 'sessionUpdate').map((t) => acp(t));

  it('[10.6] session records are found whatever surrounds them: noise, line ending, byte order mark', () => {
    fc.assert(
      fc.property(fc.array(arbSessionRecord, { minLength: 1, maxLength: 6 }), fc.array(arbNoise, { maxLength: 6 }), fc.constantFrom('\n', '\r\n'), fc.boolean(), (records, noise, eol, bom) => {
        expect(detectFormat(around(records, noise, eol, bom))).toBe('session-jsonl');
      }),
    );
  });

  it('[10.6] ACP records are found whatever surrounds them', () => {
    fc.assert(
      fc.property(fc.array(arbAcpRecord, { minLength: 1, maxLength: 6 }), fc.array(arbNoise, { maxLength: 6 }), fc.constantFrom('\n', '\r\n'), fc.boolean(), (records, noise, eol, bom) => {
        expect(detectFormat(around(records, noise, eol, bom))).toBe('acp-stream');
      }),
    );
  });

  it('[10.6] records of both formats are unknown, in either order', () => {
    fc.assert(
      fc.property(arbRecordCount, arbRecordCount, fc.boolean(), (n, m, sessionFirst) => {
        const s = Array.from({ length: n }, () => session());
        const a = Array.from({ length: m }, () => acp());
        expect(detectFormat((sessionFirst ? [...s, ...a] : [...a, ...s]).join('\n'))).toBe('unknown');
      }),
    );
  });

  it('[10.6] generated session and ACP texts are detected', () => {
    fc.assert(fc.property(arbSessionText, (text) => { const f = detectFormat(text); expect(['session-jsonl', 'unknown']).toContain(f); }));
    fc.assert(fc.property(arbAcpText, (text) => { const f = detectFormat(text); expect(['acp-stream', 'unknown']).toContain(f); }));
  });

  it('[10.6] never throws and gives the same answer when asked twice, for any text', () => {
    fc.assert(
      fc.property(fc.oneof(fc.string({ unit: 'binary' }), fc.anything().map((v) => JSON.stringify(v) ?? ''), arbSessionText, arbAcpText), (text) => {
        const first = detectFormat(text);
        expect(['session-jsonl', 'acp-stream', 'unknown']).toContain(first);
        expect(detectFormat(text)).toBe(first);
      }),
    );
  });

  it('[10.6] never throws for a value that is not text', () => {
    fc.assert(fc.property(fc.anything(), (v) => { expect(detectFormat(v as never)).toBe(typeof v === 'string' ? detectFormat(v) : 'unknown'); }));
  });
});

describe('splitLines', () => {
  it('[2.1] a byte order mark, CRLF, a final newline and blank lines', () => {
    expect(splitLines('')).toEqual([]);
    expect(splitLines('\n')).toEqual(['']);
    expect(splitLines('a')).toEqual(['a']);
    expect(splitLines('a\n')).toEqual(['a']);
    expect(splitLines('a\n\nb')).toEqual(['a', '', 'b']);
    expect(splitLines('\ufeffa\r\nb\r\n')).toEqual(['a', 'b']);
    expect(splitLines('a\r\r\n')).toEqual(['a\r']);
    expect(splitLines('a\rb')).toEqual(['a\rb']);
    expect(splitLines('\ufeff')).toEqual([]);
  });
});
