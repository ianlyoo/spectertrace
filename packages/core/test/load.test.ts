import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { loadLog, parseAcpStream, parseApprovalLog, parseSessionJsonl, validateEvents } from '../src/index.js';
import type { Format } from '../src/index.js';
import { listFiles, readText } from './support/files.js';
import { arbAcpText, arbSessionText } from './support/arbitraries-text.js';
import { jsonEqual } from './support/jsonEqual.js';

const synthetic = join(fileURLToPath(new URL('..', import.meta.url)), 'fixtures', 'synthetic');
const files = listFiles(synthetic, '.jsonl').map((path) => ({ name: path.split('/').pop() as string, text: readText(path) }));

describe('loadLog: the synthetic fixtures', () => {
  for (const { name, text } of files) {
    const acp = name.startsWith('acp-');
    const approval = name.startsWith('approval-');
    it(`[10.11] ${name} loads as ${acp ? 'an ACP stream' : approval ? 'an approval log' : 'a session file'}, with no fallback, and equals the adapter's own result`, () => {
      const loaded = loadLog(text, name);
      expect(loaded.format).toBe(acp ? 'acp-stream' : approval ? 'approval-log' : 'session-jsonl');
      expect(loaded.fellBack).toBe(false);
      const direct = acp ? parseAcpStream(text, name) : approval ? parseApprovalLog(text, name) : parseSessionJsonl(text, name);
      jsonEqual({ events: loaded.events, rejected: loaded.rejected, warnings: loaded.warnings, recordsRead: loaded.recordsRead }, { events: direct.events, rejected: direct.rejected, warnings: direct.warnings, recordsRead: direct.recordsRead });
      if (acp) {
        const d = direct as ReturnType<typeof parseAcpStream>;
        expect(loaded.runStatus).toBe(d.runStatus);
        expect(loaded.unsupportedSchema).toEqual(d.unsupportedSchema);
      } else {
        expect(loaded.runStatus).toBeNull();
        expect(loaded.unsupportedSchema).toBeNull();
      }
      expect(validateEvents(loaded.events)).toEqual([]);
    });
  }

  it('[10.11] the run status of the ACP fixtures is the adapter\'s: finished, error, incomplete', () => {
    const status = (name: string) => loadLog(files.find((f) => f.name === name)?.text as string, name).runStatus;
    expect(status('acp-run-finished.jsonl')).toBe('finished');
    expect(status('acp-run-error.jsonl')).toBe('error');
    expect(status('acp-incomplete.jsonl')).toBe('incomplete');
  });

  it('[10.11] an ACP run with another payload schema reports it, and has no events', () => {
    const loaded = loadLog(files.find((f) => f.name === 'acp-other-schema.jsonl')?.text as string, 'x');
    expect(loaded.format).toBe('acp-stream');
    expect(loaded.unsupportedSchema).not.toBeNull();
    expect(loaded.events).toEqual([]);
  });

  it('[10.11] the label names the source in every pointer', () => {
    const loaded = loadLog(files.find((f) => f.name === 'acp-tools.jsonl')?.text as string, 'my run.jsonl');
    expect(loaded.events.length).toBeGreaterThan(0);
    for (const e of loaded.events) expect(e.source.label).toBe('my run.jsonl');
  });
});

describe('loadLog: the choice of format', () => {
  const sessionText = files.find((f) => f.name === 'session-basic.jsonl')?.text as string;
  const acpText = files.find((f) => f.name === 'acp-tools.jsonl')?.text as string;

  it('[10.11] a choice is used, even when the content looks like the other format, and is not a fallback', () => {
    const a = loadLog(sessionText, 's', 'acp-stream');
    expect(a).toMatchObject({ format: 'acp-stream', fellBack: false, events: [] });
    expect(a.rejected.length).toBeGreaterThan(0);
    const b = loadLog(acpText, 'a', 'session-jsonl');
    expect(b).toMatchObject({ format: 'session-jsonl', fellBack: false, runStatus: null, unsupportedSchema: null });
    expect(b.rejected.length).toBeGreaterThan(0);
  });

  it('[10.11] a choice that agrees with the content gives the same result as no choice', () => {
    jsonEqual(loadLog(sessionText, 's', 'session-jsonl'), loadLog(sessionText, 's'));
    jsonEqual(loadLog(acpText, 'a', 'acp-stream'), loadLog(acpText, 'a'));
  });

  it('[10.11] a choice that is "unknown", undefined or not a format at all means detect', () => {
    for (const choice of ['unknown', undefined, null, 5, 'acp', 'SESSION-JSONL', {}, [], true] as unknown[]) {
      jsonEqual(loadLog(acpText, 'a', choice as Format), loadLog(acpText, 'a'));
      jsonEqual(loadLog(sessionText, 's', choice as Format), loadLog(sessionText, 's'));
    }
  });
});

describe('loadLog: the fallback', () => {
  it('[10.11] text that matches neither format is read as a session file, with fellBack and its rejected records', () => {
    for (const text of ['', ' ', '\n\n', 'hello\nworld', '{"unrelated":1}\n{"type":"other"}', '[1,2,3]', '{"payload":{"type":"user"}}\n{"type":"runStarted"}']) {
      const loaded = loadLog(text, 'x');
      expect(loaded.format, JSON.stringify(text)).toBe('session-jsonl');
      expect(loaded.fellBack, JSON.stringify(text)).toBe(true);
      expect(loaded.runStatus).toBeNull();
      expect(loaded.unsupportedSchema).toBeNull();
      jsonEqual({ events: loaded.events, rejected: loaded.rejected, warnings: loaded.warnings, recordsRead: loaded.recordsRead }, (({ events, rejected, warnings, recordsRead }) => ({ events, rejected, warnings, recordsRead }))(parseSessionJsonl(text, 'x')));
    }
  });

  it('[10.11] the fallback keeps what the session reader makes of the text: "hello" is one rejected record', () => {
    const loaded = loadLog('hello\nworld\n', 'x');
    expect(loaded.recordsRead).toBe(2);
    expect(loaded.rejected.map((r) => r.reason)).toEqual(['invalid-json', 'invalid-json']);
    expect(loaded.events).toEqual([]);
  });

  it('[10.11] with a choice, text of neither format is not a fallback', () => {
    expect(loadLog('hello', 'x', 'session-jsonl').fellBack).toBe(false);
    expect(loadLog('hello', 'x', 'acp-stream').fellBack).toBe(false);
  });
});

describe('loadLog: input that is not text', () => {
  it('[10.11] a text or a label that is not a string is read as an empty string, and nothing throws', () => {
    for (const text of [null, undefined, 5, {}, [], true]) {
      const loaded = loadLog(text as never, 'x');
      expect(loaded).toMatchObject({ format: 'session-jsonl', fellBack: true, events: [], recordsRead: 0 });
    }
    const loaded = loadLog('{"payload":{"type":"user","content":"hi"},"id":"1","timestamp":"2026-01-01T00:00:00Z"}', 5 as never);
    expect(loaded.events.every((e) => e.source.label === '')).toBe(true);
  });
});

describe('loadLog: properties', () => {
  it('[10.11] for any text and any choice the result is the chosen adapter\'s, and it never throws', () => {
    fc.assert(
      fc.property(fc.oneof(fc.string({ unit: 'binary' }), arbSessionText, arbAcpText), fc.constantFrom<Format | undefined>(undefined, 'session-jsonl', 'acp-stream', 'unknown'), (text, choice) => {
        const loaded = loadLog(text, 'p.jsonl', choice);
        const direct = loaded.format === 'acp-stream' ? parseAcpStream(text, 'p.jsonl') : parseSessionJsonl(text, 'p.jsonl');
        jsonEqual({ events: loaded.events, rejected: loaded.rejected, warnings: loaded.warnings, recordsRead: loaded.recordsRead }, { events: direct.events, rejected: direct.rejected, warnings: direct.warnings, recordsRead: direct.recordsRead });
        if (choice === 'session-jsonl' || choice === 'acp-stream') {
          expect(loaded.format).toBe(choice);
          expect(loaded.fellBack).toBe(false);
        }
        expect(loaded.fellBack && loaded.format !== 'session-jsonl').toBe(false);
        expect((loaded.runStatus === null) === (loaded.format === 'session-jsonl')).toBe(true);
        expect(validateEvents(loaded.events)).toEqual([]);
      }),
    );
  });

  it('[10.11] for any arguments whatever, no throw and a result of the right shape', () => {
    fc.assert(
      fc.property(fc.anything(), fc.anything(), fc.anything(), (text, label, choice) => {
        const loaded = loadLog(text as never, label as never, choice as never);
        expect(['session-jsonl', 'acp-stream']).toContain(loaded.format);
        expect(typeof loaded.fellBack).toBe('boolean');
        expect(Array.isArray(loaded.events)).toBe(true);
        expect(Array.isArray(loaded.rejected)).toBe(true);
        expect(Array.isArray(loaded.warnings)).toBe(true);
        expect(Number.isInteger(loaded.recordsRead)).toBe(true);
      }),
    );
  });
});
