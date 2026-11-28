import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { mapAcpLines } from '../src/adapters/acp-stream.js';
import type { AcpParseResult } from '../src/adapters/lines.js';
import { validateEvents } from '../src/index.js';
import type { Event } from '../src/index.js';
import { readText } from './support/files.js';
import { jsonEqual } from './support/jsonEqual.js';
import { arbAcpText, arbRunBlock, runBlockLines } from './support/arbitraries-text.js';
import type { RunBlock } from './support/arbitraries-text.js';
import { recordsAccounted } from './support/accounted.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const fixtureText = (name: string): string => readText(join(root, 'fixtures/synthetic', name));
const parse = (text: string, label = 's.stream'): AcpParseResult => mapAcpLines(text, label);
const line = (record: unknown): string => JSON.stringify(record);
const ACP = line({ type: 'runStarted', data: { payloadSchema: 'acp', acpProtocolVersion: 1, engine: 'v3' } });
const DONE = line({ type: 'runFinished', data: { status: 'success', stopReason: 'end_turn' } });
const UPDATE = line({ type: 'sessionUpdate', data: { sessionId: 's', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'x' } } } });
const reasons = (r: AcpParseResult): string[] => r.rejected.map((x) => `${x.source.position}:${x.reason}`);
const boundaries = (r: AcpParseResult): string[] =>
  r.events.flatMap((e) => (e.kind === 'turn_boundary' ? [e.data.boundary] : []));

describe('mapAcpLines: the finished run fixture', () => {
  const r = parse(fixtureText('acp-run-finished.jsonl'), 'acp-run-finished.jsonl');

  it('[3.1, 3.6] the run is finished, and every record is an Event', () => {
    expect(r.runStatus).toBe('finished');
    expect(r.unsupportedSchema).toBeNull();
    expect(r.recordsRead).toBe(7);
    expect(r.rejected).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.events).toHaveLength(7);
    expect(validateEvents(r.events)).toEqual([]);
  });

  it('[3.2] runStarted with payloadSchema acp is a run_start boundary', () => {
    expect(r.events[0]).toMatchObject({
      kind: 'turn_boundary',
      actor: 'agent',
      data: { boundary: 'run_start', stopReason: null, status: null, error: null, executionId: null, turnId: null },
    });
  });

  it('[3.6] runFinished is a run_end boundary with the stop reason and status', () => {
    expect(r.events[6]).toMatchObject({ kind: 'turn_boundary', data: { boundary: 'run_end', stopReason: 'end_turn', status: 'success', error: null } });
  });

  it('[3.10] pointers are 0-based stream indexes with the label the caller gave, and times are unknown', () => {
    r.events.forEach((e, i) => {
      expect(e.source).toEqual({ label: 'acp-run-finished.jsonl', unit: 'stream-index', position: i });
      expect(e.order).toBe(i);
      expect(e.origin).toBe('acp-stream');
      expect(e.time).toEqual({ known: false });
    });
  });

  it('[3.4, 3.5] the updates are mapped, and the ones the adapter does not map are kept as unrecognized with their raw record', () => {
    expect(r.events.slice(1, 6).map((e) => (e.kind === 'unrecognized' ? e.data.recordType : e.kind === 'message' ? `${e.data.channel}:${e.data.text}` : e.kind))).toEqual([
      'available_commands_update',
      'session_info_update/focus_update',
      'reasoning:Greeting the user.',
      'say:Hello',
      'say: there.',
    ]);
    const lines = fixtureText('acp-run-finished.jsonl').split('\n');
    expect((r.events[1] as Event).raw).toEqual(JSON.parse(lines[1] as string));
  });

});

describe('mapAcpLines: the run error fixture (assumed shape)', () => {
  const r = parse(fixtureText('acp-run-error.jsonl'));

  it('[3.7] runError is a run_error boundary that records the error, and the status is error', () => {
    expect(r.runStatus).toBe('error');
    expect(boundaries(r)).toEqual(['run_start', 'run_error']);
    expect(r.events[2]).toMatchObject({ kind: 'turn_boundary', data: { boundary: 'run_error', status: 'error', error: 'Synthetic failure: the model request was cancelled.', stopReason: null } });
    expect(r.rejected).toEqual([]);
    expect(validateEvents(r.events)).toEqual([]);
  });

  it('[3.7] the error text is read from error, error.message or message, and is null for any other shape', () => {
    const errorOf = (data: unknown): string | null => {
      const e = parse(ACP + '\n' + line({ type: 'runError', data }) + '\n').events[1];
      return e?.kind === 'turn_boundary' ? e.data.error : 'not a boundary';
    };
    expect(errorOf({ error: 'boom' })).toBe('boom');
    expect(errorOf({ error: { message: 'inner' } })).toBe('inner');
    expect(errorOf({ message: 'top' })).toBe('top');
    expect(errorOf({ error: 'a', message: 'b' })).toBe('a');
    expect(errorOf({ error: { code: 5 } })).toBeNull();
    expect(errorOf({ error: 5 })).toBeNull();
    expect(errorOf({ error: ['x'] })).toBeNull();
    expect(errorOf({})).toBeNull();
    expect(errorOf('text')).toBeNull();
    expect(errorOf(null)).toBeNull();
  });

  it('[3.7] the whole runError record stays in raw', () => {
    const lines = fixtureText('acp-run-error.jsonl').split('\n');
    expect((r.events[2] as Event).raw).toEqual(JSON.parse(lines[2] as string));
  });
});

describe('mapAcpLines: the incomplete fixture', () => {
  const r = parse(fixtureText('acp-incomplete.jsonl'));

  it('[3.8] with no end record the status is incomplete, and every record read so far is kept', () => {
    expect(r.runStatus).toBe('incomplete');
    expect(boundaries(r)).toEqual(['run_start']);
    expect(r.events).toHaveLength(4);
    expect(r.events.map((e) => e.source.position)).toEqual([0, 1, 2, 3]);
  });

  it('[3.9] a last line that was cut off is rejected as truncated, with its index and an excerpt', () => {
    expect(reasons(r)).toEqual(['4:truncated-final-line']);
    expect(r.rejected[0]).toMatchObject({ class: 'malformed' });
    expect(r.rejected[0]?.excerpt.startsWith('{"type":"sessionUpdate"')).toBe(true);
    expect(r.recordsRead).toBe(5);
  });
});

describe('mapAcpLines: the other-schema fixture', () => {
  const r = parse(fixtureText('acp-other-schema.jsonl'), 'acp-other-schema.jsonl');

  it('[3.3] a run whose payloadSchema is not acp gives no Events, and the schema found is named', () => {
    expect(r.events).toEqual([]);
    expect(r.unsupportedSchema).toEqual({ found: 'legacy-v0', source: { label: 'acp-other-schema.jsonl', unit: 'stream-index', position: 0 } });
  });

  it('[3.3] every record of that run is rejected as unsupported-schema, runStarted and runFinished included', () => {
    expect(reasons(r)).toEqual(['0:unsupported-schema', '1:unsupported-schema', '2:unsupported-schema', '3:unsupported-schema']);
    expect(r.rejected.every((x) => x.class === 'unsupported')).toBe(true);
    expect(r.recordsRead).toBe(4);
  });

  it('[3.1] the supported runs decide the status, and there are none here', () => {
    expect(r.runStatus).toBe('incomplete');
  });
});

describe('mapAcpLines: the diagnostics fixture', () => {
  const r = parse(fixtureText('acp-diagnostics.jsonl'));

  it('[3.14] bracketed log lines are rejected as diagnostic, and the run is read around them', () => {
    expect(r.rejected.map((x) => [x.source.position, x.reason, x.class])).toEqual([
      [1, 'diagnostic-line', 'diagnostic'],
      [3, 'diagnostic-line', 'diagnostic'],
      [4, 'blank-line', 'blank'],
      [5, 'diagnostic-line', 'diagnostic'],
    ]);
    expect(r.rejected[0]?.excerpt).toBe('[INFO] [KRS] --> GenerateAssistantResponseCommand start');
    expect(r.events.map((e) => [e.order, e.source.position])).toEqual([[0, 0], [1, 2], [2, 6]]);
    expect(boundaries(r)).toEqual(['run_start', 'run_end']);
    expect(r.runStatus).toBe('finished');
    expect(r.recordsRead).toBe(7);
  });
});

describe('mapAcpLines: records, runs and status', () => {
  it('[3.9] lines that are blank, not JSON, not objects, or too deep are rejected with their index and a reason, and reading continues', () => {
    const r = parse([ACP, '', 'oops', '[1]', '"s"', UPDATE, DONE].join('\n'));
    expect(reasons(r)).toEqual(['1:blank-line', '2:invalid-json', '3:not-object', '4:not-object']);
    expect(boundaries(r)).toEqual(['run_start', 'run_end']);
    expect(r.events).toHaveLength(3);
    expect(r.runStatus).toBe('finished');
  });

  it('[3.9] a record with no string type is rejected as bad-envelope', () => {
    const r = parse([line({}), line({ type: 5, data: {} }), line({ data: {} }), line({ type: null })].join('\n'));
    expect(reasons(r)).toEqual(['0:bad-envelope', '1:bad-envelope', '2:bad-envelope', '3:bad-envelope']);
    expect(r.events).toEqual([]);
  });

  it('[2.7] a top-level type the adapter does not know is kept as unrecognized, never mapped as a session record', () => {
    for (const type of ['newType', 'constructor', '__proto__', 'toString', 'user', 'tool_call', 'pending_interaction', 'run_start', 'run_end']) {
      const r = parse(ACP + '\n' + line({ type, data: { content: 'x', toolName: 'y' } }) + '\n');
      expect(r.events[1], type).toMatchObject({ kind: 'unrecognized', actor: 'unknown', data: { recordType: type } });
      expect(r.rejected).toEqual([]);
    }
  });

  it('[3.2] a stream may omit data, or give data that is not an object, in a run record', () => {
    expect(boundaries(parse(ACP + '\n' + line({ type: 'runFinished' }) + '\n'))).toEqual(['run_start', 'run_end']);
    const r = parse(ACP + '\n' + line({ type: 'runFinished', data: 'x' }) + '\n');
    expect(r.events[1]).toMatchObject({ kind: 'turn_boundary', data: { boundary: 'run_end', stopReason: null, status: null } });
    expect(r.runStatus).toBe('finished');
  });

  it('[3.3] the schema found is reported as written: a string as it is, other values as JSON, a missing field as null', () => {
    const found = (data: unknown): unknown => parse(line({ type: 'runStarted', data }) + '\n').unsupportedSchema?.found;
    expect(found({ payloadSchema: 'legacy-v0' })).toBe('legacy-v0');
    expect(found({ payloadSchema: 'ACP' })).toBe('ACP');
    expect(found({ payloadSchema: '' })).toBe('');
    expect(found({ payloadSchema: 5 })).toBe('5');
    expect(found({ payloadSchema: null })).toBe('null');
    expect(found({ payloadSchema: ['acp'] })).toBe('["acp"]');
    expect(found({ payloadSchema: { a: 1 } })).toBe('{"a":1}');
    expect(found({})).toBeNull();
    expect(found(undefined)).toBeNull();
    expect(found('text')).toBeNull();
    expect(String(found({ payloadSchema: 'x'.repeat(500).split('').map(() => 'y') }))).toHaveLength(100);
  });

  it('[3.3] only the first unsupported run is reported, and a supported run after it is read normally', () => {
    const text = [
      line({ type: 'runStarted', data: { payloadSchema: 'one' } }), UPDATE, DONE,
      ACP, UPDATE, DONE,
      line({ type: 'runStarted', data: { payloadSchema: 'two' } }), UPDATE,
    ].join('\n');
    const r = parse(text);
    expect(r.unsupportedSchema).toMatchObject({ found: 'one', source: { position: 0 } });
    expect(reasons(r)).toEqual(['0:unsupported-schema', '1:unsupported-schema', '2:unsupported-schema', '6:unsupported-schema', '7:unsupported-schema']);
    expect(r.events.map((e) => e.source.position)).toEqual([3, 4, 5]);
    expect(r.events.map((e) => e.order)).toEqual([0, 1, 2]);
    expect(r.runStatus).toBe('finished');
  });

  it('[3.3] an unsupported run with no end rejects every record to the end of the stream', () => {
    const r = parse([line({ type: 'runStarted', data: {} }), UPDATE, UPDATE, line({ type: 'other' })].join('\n'));
    expect(reasons(r)).toEqual(['0:unsupported-schema', '1:unsupported-schema', '2:unsupported-schema', '3:unsupported-schema']);
    expect(r.unsupportedSchema?.found).toBeNull();
  });

  it('[3.3] blank and diagnostic lines inside an unsupported run keep their own reasons', () => {
    const r = parse([line({ type: 'runStarted', data: { payloadSchema: 'x' } }), '[INFO] note', '', UPDATE, '[WARN] w'].join('\n'));
    expect(reasons(r)).toEqual(['0:unsupported-schema', '1:diagnostic-line', '2:blank-line', '3:unsupported-schema', '4:diagnostic-line']);
  });

  it('[3.3] a record that starts a supported run ends an unsupported one that never finished', () => {
    const r = parse([line({ type: 'runStarted', data: { payloadSchema: 'x' } }), UPDATE, ACP, UPDATE].join('\n'));
    expect(r.events.map((e) => e.source.position)).toEqual([2, 3]);
    expect(r.runStatus).toBe('incomplete');
  });

  it('[3.1] the status follows the last supported run record: finished, error, or incomplete', () => {
    const status = (...records: string[]): string => parse(records.join('\n') + '\n').runStatus;
    const ERR = line({ type: 'runError', data: { error: 'x' } });
    expect(status()).toBe('incomplete');
    expect(status(ACP)).toBe('incomplete');
    expect(status(ACP, UPDATE)).toBe('incomplete');
    expect(status(ACP, DONE)).toBe('finished');
    expect(status(ACP, ERR)).toBe('error');
    expect(status(ACP, ERR, DONE)).toBe('finished'); // the last end record wins
    expect(status(ACP, DONE, ERR)).toBe('error');
    expect(status(ACP, DONE, ACP)).toBe('incomplete'); // a new run has started and not ended
    expect(status(DONE)).toBe('finished'); // an end record without its start is still an end
    expect(status(ACP, DONE, line({ type: 'runStarted', data: { payloadSchema: 'other' } }), UPDATE)).toBe('finished'); // an unsupported run does not change it
  });

  it('[3.2] a stream may hold several supported runs, each with its own boundaries', () => {
    const r = parse([ACP, UPDATE, DONE, ACP, DONE].join('\n'));
    expect(boundaries(r)).toEqual(['run_start', 'run_end', 'run_start', 'run_end']);
    expect(r.events).toHaveLength(5);
  });

  it('[3.10] a byte order mark, CRLF line endings and blank lines do not move the indexes', () => {
    const r = parse('\uFEFF' + ACP + '\r\n\r\n' + UPDATE + '\r\n' + DONE + '\r\n');
    expect(r.events.map((e) => e.source.position)).toEqual([0, 2, 3]);
    expect(reasons(r)).toEqual(['1:blank-line']);
  });

  it('[3.12] it does not throw for empty or hostile text', () => {
    expect(parse('')).toEqual({ events: [], rejected: [], warnings: [], recordsRead: 0, runStatus: 'incomplete', unsupportedSchema: null });
    for (const text of ['\u0000', '{', '[]', '\uFEFF', '\n\n\n', '{"type":"__proto__"}', '{"type":"runStarted","data":{"__proto__":{"payloadSchema":"acp"}}}']) {
      expect(() => parse(text)).not.toThrow();
    }
    // An own __proto__ key is data, not a prototype: the run is unsupported because payloadSchema is missing.
    expect(parse('{"type":"runStarted","data":{"__proto__":{"payloadSchema":"acp"}}}').unsupportedSchema?.found).toBeNull();
  });
});

describe('mapAcpLines: properties', () => {
  it('P-3 [1.4, 1.7, 1.9, 3.10, 3.12, 9.4] for any text, no throw, the validator finds nothing, and orders run 0..n-1', () => {
    fc.assert(
      fc.property(arbAcpText, (text) => {
        const r = parse(text, 'g.stream');
        expect(validateEvents(r.events)).toEqual([]);
        expect(r.events.map((e) => e.order)).toEqual(r.events.map((_, i) => i));
        for (const e of r.events) {
          expect(e.origin).toBe('acp-stream');
          expect(e.source).toMatchObject({ label: 'g.stream', unit: 'stream-index' });
        }
        expect(['finished', 'error', 'incomplete']).toContain(r.runStatus);
        return true;
      }),
    );
  });

  it('P-4 [3.5, 3.9, 9.5] every line is an event or a rejected record, exactly once, with stream indexes from 0', () => {
    fc.assert(
      fc.property(arbAcpText, (text) => {
        const r = parse(text);
        expect(recordsAccounted(r)).toBe(r.recordsRead);
        const positions = [...r.events.map((e) => e.source.position), ...r.rejected.map((x) => x.source.position)].sort((a, b) => a - b);
        expect(positions).toEqual(positions.map((_, i) => i));
        const rejectedPositions = r.rejected.map((x) => x.source.position);
        expect(rejectedPositions).toEqual([...rejectedPositions].sort((a, b) => a - b));
        return true;
      }),
    );
  });

  it('P-11 [1.10] every event survives a serialize and parse round trip, and a second read gives the same result', () => {
    fc.assert(
      fc.property(arbAcpText, (text) => {
        const r = parse(text);
        for (const e of r.events) expect(jsonEqual(JSON.parse(JSON.stringify(e)), e)).toBe(true);
        expect(JSON.stringify(parse(text))).toBe(JSON.stringify(r));
        return true;
      }),
    );
  });

  it('P-S11 [3.3, 3.1] runs are read or refused as a whole, and the status follows the last supported run', () => {
    fc.assert(
      fc.property(fc.array(arbRunBlock, { minLength: 1, maxLength: 5 }), (blocks) => {
        const lines = runBlockLines(blocks);
        const r = parse(lines.join('\n') + '\n');
        let expectedEvents = 0;
        let expectedRejected = 0;
        let status = 'incomplete';
        for (const b of blocks as RunBlock[]) {
          const count = 1 + b.updates + (b.end === 'none' ? 0 : 1);
          if (b.schema === 'acp') {
            expectedEvents += count;
            status = b.end === 'finished' ? 'finished' : b.end === 'error' ? 'error' : 'incomplete';
          } else {
            expectedRejected += count;
          }
        }
        expect(r.events).toHaveLength(expectedEvents);
        expect(r.rejected).toHaveLength(expectedRejected);
        expect(r.rejected.every((x) => x.reason === 'unsupported-schema')).toBe(true);
        expect(r.runStatus).toBe(status);
        const first = blocks.find((b) => b.schema !== 'acp');
        expect(r.unsupportedSchema === null).toBe(first === undefined);
        expect(validateEvents(r.events)).toEqual([]);
        return r.recordsRead === lines.length;
      }),
    );
  });

  it('P-S12 [3.8, 3.12] cutting the finished stream at every character gives finished or incomplete, never throws, and keeps the earlier events', () => {
    const text = fixtureText('acp-run-finished.jsonl');
    const full = parse(text);
    const endLine = text.split('\n')[6] as string;
    const endOfRun = text.indexOf(endLine) + endLine.length; // the runFinished record is whole from here on
    for (let cut = 0; cut <= text.length; cut++) {
      const r = parse(text.slice(0, cut));
      expect(r.runStatus, `cut ${cut}`).toBe(cut >= endOfRun ? 'finished' : 'incomplete');
      expect(r.events.every((e, i) => jsonEqual(e, full.events[i])), `cut ${cut}`).toBe(true);
      expect(recordsAccounted(r)).toBe(r.recordsRead);
    }
  });

  it('P-S13 [3.8] cutting any generated stream at a line boundary keeps the earlier events, and the status is never error unless an error record is kept', () => {
    fc.assert(
      fc.property(arbAcpText, fc.nat(), (text, at) => {
        const full = parse(text);
        const lines = text.split('\n');
        const cut = lines.slice(0, at % (lines.length + 1)).join('\n') + (at % 2 === 0 ? '\n' : '');
        const r = parse(cut);
        expect(r.events.every((e, i) => jsonEqual(e, full.events[i]))).toBe(true);
        if (r.runStatus === 'error') expect(boundaries(r)).toContain('run_error');
        if (r.runStatus === 'finished') expect(boundaries(r)).toContain('run_end');
        return true;
      }),
    );
  });
});

describe('arbAcpText coverage', () => {
  it('[9.4] a fixed-seed sample reaches every run record, every status, unsupported schemas, and the main rejections', () => {
    const results = fc.sample(arbAcpText, { numRuns: 1500, seed: 20260105 }).map((t) => parse(t));
    const events = results.flatMap((r) => r.events);
    const has = (pred: (e: Event) => boolean): boolean => events.some(pred);
    for (const b of ['run_start', 'run_end', 'run_error']) expect(has((e) => e.kind === 'turn_boundary' && e.data.boundary === b), b).toBe(true);
    expect(has((e) => e.kind === 'message' && e.data.partial && e.data.channel === 'say')).toBe(true);
    expect(has((e) => e.kind === 'message' && e.data.partial && e.data.channel === 'reasoning')).toBe(true);
    expect(has((e) => e.kind === 'unrecognized' && ['constructor', '__proto__'].includes(e.data.recordType))).toBe(true);
    for (const status of ['finished', 'error', 'incomplete']) expect(results.some((r) => r.runStatus === status), status).toBe(true);
    expect(results.some((r) => r.unsupportedSchema !== null)).toBe(true);
    expect(results.some((r) => r.unsupportedSchema?.found === null)).toBe(true);
    const rejected = new Set(results.flatMap((r) => r.rejected.map((x) => x.reason)));
    for (const reason of ['diagnostic-line', 'blank-line', 'invalid-json', 'not-object', 'bad-envelope', 'unsupported-schema', 'number-out-of-range', 'truncated-final-line']) {
      expect(rejected.has(reason as never), reason).toBe(true);
    }
  });
});
