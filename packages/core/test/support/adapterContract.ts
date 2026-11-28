import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { createTimeline, lineAt, reduceTimeline, validateEvents } from '../../src/index.js';
import type { ParseResult } from '../../src/index.js';
import { excerptOf, splitLines } from '../../src/adapters/lines.js';
import { jsonEqual } from './jsonEqual.js';

// The shared adapter contract (design 5.9, requirement 12.1). Private to tests: it is not exported by the public entry.
//
// An adapter is a function `(text, label) => ParseResult`. Every adapter must meet four checks:
//   (a) every Event passes `validateEvents`, every unreadable record is reported as rejected, and nothing throws;
//   (b) parsing the same text twice gives equal results, and a timeline moves to every cursor without throwing;
//   (c) `JSON.parse(lineAt(text, event.source))` equals `event.raw`, and `lineAt(text, rejected.source)` is the line
//       that the excerpt was cut from;
//   (d) every Event has the origin of the adapter and no other.
// `adapterProblems` returns what is wrong as plain text, so a test can check that a broken adapter is caught.
// `adapterContract` registers the checks as tests for one adapter.

export interface AdapterSpec {
  readonly name: string;
  readonly origin: string;
  readonly parse: (text: string, label: string) => ParseResult;
  readonly label: string;
  readonly valid: readonly string[];
  readonly arbText: fc.Arbitrary<string>;
}

// The texts that the checks run on for one input: the text itself, every prefix of whole lines, and the text with its
// last line cut in half (a file still being written).
export function textsFrom(text: string): string[] {
  const lines = splitLines(text);
  const out = [text];
  for (let n = 0; n < lines.length; n++) out.push(lines.slice(0, n).join('\n'));
  const last = lines[lines.length - 1];
  if (last !== undefined) out.push(lines.slice(0, -1).concat(last.slice(0, Math.floor(last.length / 2))).join('\n'));
  return out;
}

export function adapterProblems(spec: Pick<AdapterSpec, 'origin' | 'parse' | 'label'>, text: string): string[] {
  const problems: string[] = [];
  let result: ParseResult;
  try {
    result = spec.parse(text, spec.label);
  } catch (error) {
    return [`threw: ${error instanceof Error ? error.message : String(error)}`];
  }
  const violations = validateEvents(result.events);
  if (violations.length > 0) problems.push(`invalid events: ${violations.length}`);

  for (const e of result.events) {
    if (e.origin !== spec.origin) problems.push(`event ${e.order} has origin ${String(e.origin)}`);
    const line = lineAt(text, e.source);
    let parsed: unknown;
    try {
      parsed = line === null ? undefined : JSON.parse(line);
    } catch {
      parsed = undefined;
    }
    if (line === null || !jsonEqual(parsed, e.raw)) problems.push(`event ${e.order}: the source pointer does not give its record`);
  }
  for (const r of result.rejected) {
    const line = lineAt(text, r.source);
    if (line === null || excerptOf(line) !== r.excerpt) problems.push(`rejected record at ${r.source.position}: the pointer does not give its line`);
  }

  try {
    if (!jsonEqual(result, spec.parse(text, spec.label))) problems.push('not deterministic');
  } catch {
    problems.push('threw on the second parse');
  }
  try {
    let state = createTimeline(result.events);
    for (let i = 0; i < result.events.length; i++) state = reduceTimeline(state, { type: 'moveCursor', to: i });
  } catch (error) {
    problems.push(`timeline threw: ${error instanceof Error ? error.message : String(error)}`);
  }
  return problems;
}

// The problems over a text and all its prefixes.
export function allProblems(spec: Pick<AdapterSpec, 'origin' | 'parse' | 'label'>, text: string): string[] {
  return textsFrom(text).flatMap((t, i) => adapterProblems(spec, t).map((p) => `variant ${i}: ${p}`));
}

export function adapterContract(spec: AdapterSpec): void {
  describe(`adapter contract: ${spec.name}`, () => {
    it('[12.1] the valid texts give events, and every variant of them meets the four checks', () => {
      expect(spec.valid.length).toBeGreaterThan(0);
      for (const text of spec.valid) {
        expect(spec.parse(text, spec.label).events.length).toBeGreaterThan(0);
        expect(allProblems(spec, text)).toEqual([]);
      }
    });

    it('[12.1] the events carry the origin of the adapter', () => {
      for (const text of spec.valid) {
        const events = spec.parse(text, spec.label).events;
        expect(events.every((e) => e.origin === spec.origin)).toBe(true);
      }
    });

    it('[12.1] garbage text is rejected or read, never thrown', () => {
      for (const text of ['', '\n', '   ', 'not json', '[]', '"x"', '5', 'null', '{', '{"a":1}\n{"b"', '\uFEFF{}\r\n{}']) {
        expect(allProblems(spec, text), JSON.stringify(text)).toEqual([]);
      }
    });

    it(`P-3 [12.1] for generated text, the four checks hold for ${spec.name}, for the text and every prefix`, () => {
      fc.assert(fc.property(spec.arbText, (text) => allProblems(spec, text).length === 0));
    });
  });
}
