import { describe, expect, it } from 'vitest';
import type { Event, Rejected, SourcePointer, Warning } from '../src/core';
import { buildIssues, countIssues, gapInputs, nextIssue, previousIssue } from '../src/session/issues';
import type { GapInput } from '../src/session/slots';

const line = (position: number): SourcePointer => ({ label: 'f.jsonl', unit: 'line', position });
function ev(order: number, lineNo: number, kind: 'prompt' | 'unrecognized' = 'prompt'): Event {
  const base = { order, time: { known: false }, source: line(lineNo), origin: 'session-jsonl', raw: {} };
  return (
    kind === 'prompt'
      ? { ...base, kind, actor: 'user', data: { text: 'hi' } }
      : { ...base, kind, actor: 'system', data: { recordType: 'sub_agent_start' } }
  ) as unknown as Event;
}
const blank = (n: number): Rejected => ({ source: line(n), reason: 'blank-line', class: 'blank', excerpt: '' }) as Rejected;
const bad = (n: number): Rejected => ({ source: line(n), reason: 'invalid-json', class: 'malformed', excerpt: '{' }) as unknown as Rejected;
const warn = (n: number): Warning => ({ source: line(n), code: 'bad-timestamp', message: 'bad time' }) as Warning;

describe('issues', () => {
  it('[8.14] a run of three blank lines is one entry; a single blank has count 1', () => {
    const issues = buildIssues([ev(0, 1)], [blank(3), blank(4), blank(5), blank(9)], []);
    expect(issues.map((i) => [i.key, i.position, i.lastPosition, i.lineCount])).toEqual([
      ['blank:2', 2, 4, 3],
      ['blank:8', 8, 8, 1],
    ]);
    expect(issues[0]!.summary).toBe('Lines 3 to 5 (3 blank lines)');
    expect(issues[1]!.summary).toBe('Line 9 (1 blank line)');
  });

  it('[8.14] unsorted input still groups consecutive lines, never drops or repeats a line', () => {
    const issues = buildIssues([], [blank(5), blank(3), blank(4)], []);
    expect(issues).toHaveLength(1);
    expect(issues[0]!.lineCount).toBe(3);
  });

  it('sorts by position, tier, type rank, then original order', () => {
    const events = [ev(0, 1), ev(1, 4, 'unrecognized')];
    const issues = buildIssues(events, [bad(6), bad(2), blank(3)], [warn(4), warn(1)]);
    expect(issues.map((i) => i.key)).toEqual([
      'warning:1', // line 1, tier 1
      'rejected:1',
      'blank:2',
      'unrecognized:1', // line 4 tier 0 before the warning
      'warning:0',
      'rejected:5',
    ]);
  });

  it('anchors: unrecognized is itself, warning is its event or nearest preceding, rejected is nearest preceding', () => {
    const events = [ev(0, 2), ev(1, 5, 'unrecognized')];
    const by = Object.fromEntries(
      buildIssues(events, [bad(1), bad(4), bad(9)], [warn(2), warn(3)]).map((i) => [i.key, i.anchorEvent]),
    );
    expect(by['unrecognized:1']).toBe(1);
    expect(by['warning:0']).toBe(0);
    expect(by['warning:1']).toBe(0);
    expect(by['rejected:0']).toBe(0); // before every event: the first event
    expect(by['rejected:3']).toBe(0);
    expect(by['rejected:8']).toBe(1);
  });

  it('anchor is null when there are no events', () => {
    const issues = buildIssues([], [bad(1)], [warn(1)]);
    expect(issues.map((i) => i.anchorEvent)).toEqual([null, null]);
  });

  it('gapInputs keeps rejected and blank-line entries only, usable as GapInput', () => {
    const issues = buildIssues([ev(0, 1, 'unrecognized')], [bad(2), blank(3)], [warn(1)]);
    const gaps: GapInput[] = gapInputs(issues);
    expect(gaps.map((g) => g.key)).toEqual(['rejected:1', 'blank:2']);
  });

  it('[8.1] counts include zeros and count blank lines as lines', () => {
    const events = [ev(0, 1, 'unrecognized')];
    const issues = buildIssues(events, [bad(2), blank(3), blank(4)], []);
    expect(countIssues(events, issues)).toEqual({ events: 1, rejected: 1, unrecognized: 1, warnings: 0, blankLines: 2 });
    expect(countIssues([], [])).toEqual({ events: 0, rejected: 0, unrecognized: 0, warnings: 0, blankLines: 0 });
  });

  describe('next and previous', () => {
    const events = [ev(0, 1), ev(1, 5, 'unrecognized'), ev(2, 8)];
    const issues = buildIssues(events, [bad(3)], [warn(8)]);
    // order: rejected:2, unrecognized:1, warning:0
    it('walks every issue once from before the first', () => {
      const seen: string[] = [];
      let cur = nextIssue(issues, { type: 'none' });
      while (cur) {
        seen.push(cur.key);
        cur = nextIssue(issues, { type: 'issue', key: cur.key });
      }
      expect(seen).toEqual(['rejected:2', 'unrecognized:1', 'warning:0']);
    });
    it('from an event cursor, finds issues strictly after or before it', () => {
      expect(nextIssue(issues, { type: 'event', position: 0, order: 0 })?.key).toBe('rejected:2');
      expect(previousIssue(issues, { type: 'event', position: 7, order: 2 })?.key).toBe('unrecognized:1');
      // on the warning's line the warning is not before the event
      expect(nextIssue(issues, { type: 'event', position: 7, order: 2 })?.key).toBe('warning:0');
    });
    it('an unrecognized event cursor counts as at its own issue', () => {
      const cur = { type: 'event', position: 4, order: 1 } as const;
      expect(nextIssue(issues, cur)?.key).toBe('warning:0');
      expect(previousIssue(issues, cur)?.key).toBe('rejected:2');
    });
    it('returns null when none is found', () => {
      expect(previousIssue(issues, { type: 'none' })).toBeNull();
      expect(previousIssue(issues, { type: 'issue', key: 'rejected:2' })).toBeNull();
      expect(nextIssue(issues, { type: 'issue', key: 'warning:0' })).toBeNull();
      expect(nextIssue(issues, { type: 'event', position: 20, order: 9 })).toBeNull();
      expect(nextIssue([], { type: 'none' })).toBeNull();
    });
  });
});
