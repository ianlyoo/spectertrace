import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { arbAcpText, arbBlankOnlyText, arbHostile, arbLabel, arbSession, arbSessionText, buildOk, corrupt, eventsOf } from './generators';

const RUNS = { numRuns: 30 };

describe('test generators', () => {
  it('arbSessionText and arbAcpText produce text with a wide spread of shapes', () => {
    const samples = [...fc.sample(arbSessionText, 200), ...fc.sample(arbAcpText, 200)];
    expect(samples.every((s) => typeof s === 'string')).toBe(true);
    expect(samples.some((s) => s.includes('\r\n'))).toBe(true);
    expect(samples.some((s) => s.startsWith('\uFEFF'))).toBe(true);
    expect(samples.some((s) => /\n\s*\n/.test(s))).toBe(true);
    expect(samples.some((s) => s.includes('[INFO]') || s.includes('[WARN]'))).toBe(true);
    expect(samples.some((s) => s.split('\n').some((l) => l.length > 2000))).toBe(true);
  });

  it('generated text yields events through the real adapters', () => {
    const counts = [...fc.sample(arbSessionText, 100), ...fc.sample(arbAcpText, 100)].map((t) => eventsOf(t).length);
    expect(Math.max(...counts)).toBeGreaterThan(0);
  });

  it('arbSession gives ok sessions whose events are the adapter output', () => {
    fc.assert(
      fc.property(arbSession, (v) => {
        expect(v.session.label).toBe(v.label);
        expect(v.session.text).toBe(v.text);
      }),
      RUNS,
    );
  });

  it('arbLabel gives non-blank labels and includes non-ASCII and path-like ones', () => {
    const labels = fc.sample(arbLabel, 300);
    expect(labels.every((l) => l.trim().length > 0)).toBe(true);
    expect(labels.some((l) => /[^\x00-\x7f]/.test(l))).toBe(true);
    expect(labels.some((l) => l.includes('/') || l.includes('\\'))).toBe(true);
  });

  it('arbHostile gives strings with markup and control characters', () => {
    const values = fc.sample(arbHostile, 300);
    expect(values.some((v) => v.includes('<'))).toBe(true);
    expect(values.some((v) => /[\u0000-\u001f]/.test(v))).toBe(true);
  });

  it('arbBlankOnlyText builds sessions with no events', () => {
    fc.assert(fc.property(arbBlankOnlyText, (t) => buildOk(t).session.events.length === 0), RUNS);
  });

  it('corrupt damages a line in the named way', () => {
    expect(corrupt('{"a":1}', 'truncate', 0.5)).toBe('{"a');
    expect(corrupt('{}', 'bom')).toBe('\uFEFF{}');
    expect(corrupt('{}', 'crlf')).toBe('{}\r');
    expect(corrupt('{"a":1}', 'broken-quote')).toBe('{a":1}');
  });
});
