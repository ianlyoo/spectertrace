import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { bundledSamples, diverge, loadLog, parsePermissions } from '../src/index.js';
import type { Effect, Event, Mode, Rule, RuleSet } from '../src/index.js';
import { divergeWith } from '../src/diverge/diverge.js';
import type { DivergenceResult, DivergenceRow } from '../src/diverge/diverge.js';
import { PENDING } from '../src/permissions/profile.js';
import { EFFECTS, sameRuleSet } from '../src/permissions/rules.js';
import type { ToolRow } from '../src/permissions/tools.js';
import { arbMode, arbPermutationOf, ruleSetOf } from './support/arbitraries-rules.js';
import { outcomeEv, requestEv, toolCallEv } from './support/builders.js';
import { readText } from './support/files.js';
import { jsonEqual } from './support/jsonEqual.js';
import { filled, profileWith } from './support/syntheticProfile.js';

const synthetic = join(fileURLToPath(new URL('..', import.meta.url)), 'fixtures', 'synthetic');
const fixture = (name: string): Event[] => loadLog(readText(join(synthetic, name)), name).events;

// This tool table is invented for the tests. It is NOT Kiro's (decision P4 is pending).
const TABLE: ToolRow[] = [
  { id: 'SYN-1', nameSource: 'ide-tool-name', toolName: 'read_file', capability: 'fs_read', argument: { kind: 'path', key: 'path' } },
  { id: 'SYN-2', nameSource: 'ide-tool-name', toolName: 'write_file', capability: 'fs_write', argument: { kind: 'path', key: 'path' } },
  { id: 'SYN-3', nameSource: 'ide-tool-name', toolName: 'execute_bash', capability: 'shell', argument: { kind: 'command', key: 'command' } },
  { id: 'SYN-4', nameSource: 'acp-title', toolName: 'Read File', capability: 'fs_read', argument: { kind: 'path', key: 'path' } },
  { id: 'SYN-5', nameSource: 'acp-title', toolName: 'Replace in File', capability: 'fs_write', argument: { kind: 'path', key: 'path' } },
];
const P = profileWith({ tools: filled(TABLE) });

const rule = (over: Partial<Rule> = {}): Rule => ({ scope: 'workspace', capability: 'fs_write', match: null, exclude: [], effect: 'ask', position: { line: 1 }, ...over });
const set = (...rules: Rule[]): RuleSet => ruleSetOf(rules);
const empty = set();
const tool = (name: string, nameSource: 'ide-tool-name' | 'acp-title' = 'ide-tool-name') => ({ name, nameSource });
const write = (order: number, path: string, id = `call-${order}`) => toolCallEv(order, { toolCallId: id, tool: tool('write_file'), args: { path } });
const read = (order: number, path: string, id = `call-${order}`) => toolCallEv(order, { toolCallId: id, tool: tool('read_file'), args: { path } });
const effects = (r: DivergenceResult): [string | null, string | null][] => r.rows.map((x) => [x.a.status === 'effect' ? x.a.effect : null, x.b.status === 'effect' ? x.b.effect : null]);

describe('diverge: session-approvals under two synthetic rule sets', () => {
  const events = fixture('session-approvals.jsonl');
  const a = set(rule({ capability: 'fs_read', match: ['notes.txt'], effect: 'deny' }));
  const b = set(rule({ capability: 'fs_read', match: ['**'], effect: 'allow' }));
  // The fixture's consent blocks name no root, so the root is given (5.18).
  const result = divergeWith(P, { a, b, events, mode: 'interactive', workspaceRoot: '/workspace/project' });

  it('[5.18] with no root the read has an absolute path and is not comparable', () => {
    const none = divergeWith(P, { a, b, events, mode: 'interactive' });
    expect(none.rows[0]?.request).toMatchObject({ workspaceRoot: null });
    expect(none.rows[0]?.notComparableReason).toMatch(/^rule set A: no-workspace-root: /);
    expect(none).toMatchObject({ firstDifference: null, differingCount: 0, notComparableCount: none.rows.length });
  });

  it('[8.1] one row for each tool call, in order, with the Event it came from', () => {
    expect(result.rows.map((r) => r.index)).toEqual(result.rows.map((_, i) => i));
    expect(result.rows.length).toBeGreaterThan(1);
    const calls = events.filter((e) => e.kind === 'tool_call');
    const firstOfEach = [...new Map(calls.map((e) => [e.kind === 'tool_call' ? e.data.toolCallId : '', e])).values()];
    expect(result.rows.map((r) => r.eventOrder)).toEqual(firstOfEach.map((e) => e.order));
    expect(result.rows.map((r) => r.source)).toEqual(firstOfEach.map((e) => e.source));
  });

  it('[8.2, 8.3] the read differs (deny against allow) and the shell calls are not comparable and not differences', () => {
    const [first, ...rest] = result.rows as [DivergenceRow, ...DivergenceRow[]];
    expect(first.request).toMatchObject({ capability: 'fs_read', path: '/workspace/project/notes.txt', workspaceRoot: '/workspace/project' });
    expect([first.a.status === 'effect' && first.a.effect, first.b.status === 'effect' && first.b.effect]).toEqual(['deny', 'allow']);
    expect(first).toMatchObject({ comparable: true, differs: true, notComparableReason: null });
    expect(rest.length).toBeGreaterThan(0);
    for (const row of rest) {
      expect(row.comparable).toBe(false);
      expect(row.differs).toBe(false);
      expect(row.a).toMatchObject({ status: 'cannot-assess', code: 'shell-deferred' });
      expect(row.notComparableReason).toMatch(/^rule set A: shell-deferred: .*; rule set B: shell-deferred: /);
    }
  });

  it('[8.2, 8.4] the first difference and the counts', () => {
    expect(result.firstDifference).toBe(0);
    expect(result.differingCount).toBe(1);
    expect(result.notComparableCount).toBe(result.rows.length - 1);
  });
});

describe('diverge: the public function with the default profile', () => {
  it('[5.10] every row is not comparable with conformance-pending, so nothing differs', () => {
    const events = fixture('session-approvals.jsonl');
    const result = diverge({ a: set(rule({ effect: 'deny' })), b: empty, events, mode: 'interactive' });
    expect(result.rows.length).toBeGreaterThan(0);
    for (const row of result.rows) {
      expect(row.request).toBeNull();
      expect(row.a).toMatchObject({ status: 'cannot-assess', code: 'conformance-pending' });
      expect(row.b).toMatchObject({ status: 'cannot-assess', code: 'conformance-pending' });
      expect(row.comparable).toBe(false);
      expect(row.notComparableReason).toMatch(/^conformance-pending: .*decision P4/);
    }
    expect(result).toMatchObject({ firstDifference: null, differingCount: 0, notComparableCount: result.rows.length });
  });

  it('[5.10] a log with no tool call has no rows', () => {
    expect(diverge({ a: empty, b: empty, events: [], mode: 'headless' })).toEqual({ rows: [], firstDifference: null, differingCount: 0, notComparableCount: 0 });
  });
});

describe('diverge: the Incident under rule A and rule B', () => {
  const incident = bundledSamples.find((s) => s.id === 'incident-gitignore');
  const events = loadLog(incident?.text as string, incident?.fileLabel as string).events;
  const rules = (file: string): RuleSet => parsePermissions(readText(join(synthetic, file)), 'workspace').ruleSet;
  const a = rules('rules-a.yaml');
  const b = rules('rules-b.yaml');
  // Every value of the profile is invented: this is the shape of the Incident, not what Kiro does.
  const run = (mode: Mode, x = a, y = b) => divergeWith(P, { a: x, b: y, events, mode, workspaceRoot: incident?.workspaceRoot as string });

  it('[8.2] interactive: the first difference is the README edit, the only one', () => {
    const r = run('interactive');
    expect(r.rows.map((x) => x.request?.origin.toolCallId)).toEqual(['tool-0001', 'tool-0002', 'tool-0003', 'tool-0004', 'tool-0005']);
    expect(effects(r)).toEqual([['allow', 'allow'], ['ask', 'allow'], ['allow', 'allow'], ['ask', 'ask'], ['ask', 'ask']]);
    expect(r).toMatchObject({ firstDifference: 1, differingCount: 1, notComparableCount: 0 });
    expect(r.rows[1]?.request?.path).toBe('/workspace/project/README.md');
    expect(r.rows[3]?.source).toEqual(incident?.moment.source);
  });

  it('[8.2] headless: the same row is the first difference, A is unanswered and B allows', () => {
    const r = run('headless');
    expect(effects(r)).toEqual([['allow', 'allow'], ['unanswered', 'allow'], ['allow', 'allow'], ['unanswered', 'unanswered'], ['unanswered', 'unanswered']]);
    expect(r).toMatchObject({ firstDifference: 1, differingCount: 1 });
    expect(r.rows[1]?.a).toMatchObject({ status: 'effect', effect: 'unanswered', ruleEffect: 'ask' });
  });

  it('[8.6, 8.7] equal rule sets have no difference, and swapping the rule sets keeps the index and the counts', () => {
    expect(run('interactive', a, a)).toMatchObject({ firstDifference: null, differingCount: 0 });
    const swapped = run('interactive', b, a);
    expect(swapped).toMatchObject({ firstDifference: 1, differingCount: 1, notComparableCount: 0 });
    expect(effects(swapped)[1]).toEqual(['allow', 'ask']);
  });

  it('[5.18] with no root at all the absolute paths are not comparable, and the override or the sample\'s root makes them comparable', () => {
    const none = divergeWith(P, { a, b, events, mode: 'interactive' });
    expect(none).toMatchObject({ firstDifference: null, differingCount: 0, notComparableCount: 5 });
    expect(none.rows[0]?.notComparableReason).toMatch(/^rule set A: no-workspace-root: .*; rule set B: no-workspace-root: /);
    expect(divergeWith(P, { a, b, events, mode: 'interactive', workspaceRoot: null }).notComparableCount).toBe(5);
    expect(divergeWith(P, { a, b, events, mode: 'interactive', workspaceRoot: '/workspace/project' }).firstDifference).toBe(1);
    expect(divergeWith(P, { a, b, events, mode: 'interactive', workspaceRoot: '/elsewhere' }).rows[1]?.a).toMatchObject({ status: 'effect', effect: 'ask' });
  });
});

describe('diverge: the workspace root (5.18)', () => {
  const trigger = { capability: null, resource: null, askType: null, scope: null, source: null, matchedRule: null, workspaceRoot: '/workspace/project' };
  const events = [requestEv(0, { trigger }), write(1, '/workspace/project/src/a.ts')];
  const a = set(rule({ match: ['src/**'], effect: 'deny' }));

  it('[5.18] the root that the log names is used when none is given, and an explicit null or another root replaces it', () => {
    const row = (extra: { workspaceRoot?: string | null }) => divergeWith(P, { a, b: empty, events, mode: 'interactive', ...extra }).rows[0] as DivergenceRow;
    expect(row({}).request?.workspaceRoot).toBe('/workspace/project');
    expect(row({}).differs).toBe(true);
    expect(row({ workspaceRoot: null }).request?.workspaceRoot).toBeNull();
    expect(row({ workspaceRoot: null }).comparable).toBe(false);
    expect(row({ workspaceRoot: '/other' }).request?.workspaceRoot).toBe('/other');
    expect(row({ workspaceRoot: '/other' }).differs).toBe(false);
  });
});

describe('diverge: what counts as a difference (8.2)', () => {
  const log = [write(0, 'a.txt')];
  const effectOf = (x: Effect, y: Effect, mode: Mode = 'interactive') => divergeWith(P, { a: set(rule({ effect: x })), b: set(rule({ effect: y })), events: log, mode }).rows[0] as DivergenceRow;

  for (const x of EFFECTS) {
    for (const y of EFFECTS) {
      it(`[8.2] ${x} against ${y} (interactive) ${x === y ? 'does not differ' : 'differs'}`, () => {
        expect(effectOf(x, y).differs).toBe(x !== y);
      });
    }
  }

  it('[8.2] headless: deny against unanswered differs, though both did not run the call', () => {
    const row = effectOf('deny', 'ask', 'headless');
    expect(row.a).toMatchObject({ effect: 'deny' });
    expect(row.b).toMatchObject({ effect: 'unanswered' });
    expect(row.differs).toBe(true);
  });

  it('[8.2] headless: ask against ask is the same unanswered and does not differ; ask against allow differs', () => {
    expect(effectOf('ask', 'ask', 'headless').differs).toBe(false);
    expect(effectOf('ask', 'allow', 'headless').differs).toBe(true);
  });

  it('[8.2] two rule sets that decide by different rules, with the same effect, do not differ', () => {
    const row = divergeWith(P, { a: set(rule({ scope: 'user', effect: 'deny' })), b: set(rule({ scope: 'workspace', match: ['**'], effect: 'deny' })), events: log, mode: 'interactive' }).rows[0] as DivergenceRow;
    expect(row.a).not.toEqual(row.b);
    expect(row.differs).toBe(false);
  });
});

describe('diverge: rows that cannot be compared (8.3, 8.5)', () => {
  const bad = set(rule({ match: ['['] }));
  const good = set(rule({ effect: 'deny' }));

  it('[8.3] one side that cannot assess makes the row not comparable, and says which side', () => {
    const r = divergeWith(P, { a: bad, b: good, events: [write(0, 'a.txt')], mode: 'interactive' });
    const row = r.rows[0] as DivergenceRow;
    expect(row).toMatchObject({ comparable: false, differs: false });
    expect(row.notComparableReason).toMatch(/^rule set A: bad-request: /);
    expect(row.notComparableReason).not.toMatch(/rule set B/);
    expect(row.b).toMatchObject({ status: 'effect', effect: 'deny' });
    expect(divergeWith(P, { a: good, b: bad, events: [write(0, 'a.txt')], mode: 'interactive' }).rows[0]?.notComparableReason).toMatch(/^rule set B: bad-request: /);
    expect(r).toMatchObject({ firstDifference: null, differingCount: 0, notComparableCount: 1 });
  });

  it('[8.3] a not comparable row is never the first difference, and later rows still count', () => {
    const r = divergeWith(P, { a: set(rule({ match: ['x'], effect: 'deny' })), b: empty, events: [toolCallEv(0, { toolCallId: 'u', tool: tool('mystery'), args: { path: 'a' } }), write(1, 'x'), write(2, 'y')], mode: 'interactive' });
    expect(r.rows.map((x) => [x.comparable, x.differs])).toEqual([[false, false], [true, true], [true, false]]);
    expect(r).toMatchObject({ firstDifference: 1, differingCount: 1, notComparableCount: 1 });
  });

  it('[8.5] a call with an unknown tool, or without the argument, is a row with no request and the extraction code on both sides', () => {
    const events = [
      toolCallEv(0, { toolCallId: 'u', tool: tool('mystery'), args: { path: 'a' } }),
      toolCallEv(1, { toolCallId: 'm', tool: tool('write_file'), args: { file: 'a' } }),
      toolCallEv(2, { toolCallId: 'n', tool: null, args: { path: 'a' } }),
    ];
    const r = divergeWith(P, { a: good, b: empty, events, mode: 'interactive' });
    expect(r.rows.map((x) => [x.request, x.comparable, x.a.status === 'cannot-assess' && x.a.code, x.b.status === 'cannot-assess' && x.b.code])).toEqual([
      [null, false, 'unknown-tool', 'unknown-tool'],
      [null, false, 'missing-argument', 'missing-argument'],
      [null, false, 'unknown-tool', 'unknown-tool'],
    ]);
    expect(r.rows[0]?.notComparableReason).toMatch(/^unknown-tool: .*"mystery"/);
    expect(r.notComparableCount).toBe(3);
  });

  it('[5.13, 5.20] the flags of each side are on the verdicts of rows that have no request too', () => {
    const flagged: RuleSet = { rules: [], invalid: [{ line: 1, reason: 'x' }], unmodelled: [{ kind: 'policies', line: 2, key: 'policies', reason: 'x' }] };
    const r = divergeWith(P, { a: flagged, b: empty, events: [toolCallEv(0, { tool: tool('mystery'), args: {} })], mode: 'interactive' });
    expect(r.rows[0]?.a).toMatchObject({ invalidRulesPresent: true, unmodelledPresent: true });
    expect(r.rows[0]?.b).toMatchObject({ invalidRulesPresent: false, unmodelledPresent: false });
  });

  it('[8.5] the pending tool table gives conformance-pending for every row, also under a complete profile otherwise', () => {
    const r = divergeWith(profileWith({ tools: PENDING }), { a: good, b: empty, events: [write(0, 'a')], mode: 'interactive' });
    expect(r.rows[0]?.a).toMatchObject({ code: 'conformance-pending' });
  });
});

describe('diverge: recorded outcomes are not used (8.8)', () => {
  it('[8.8] a request, an accept, a reject or no outcome at all gives the same rows', () => {
    const base = [write(1, 'a.txt'), write(3, 'b.txt')];
    const withOutcome = (decision: 'accept' | 'reject'): Event[] => [requestEv(0), base[0] as Event, outcomeEv(2, { decision }), base[1] as Event];
    const a = set(rule({ match: ['a.txt'], effect: 'deny' }));
    const rowsOf = (events: Event[]) => divergeWith(P, { a, b: empty, events, mode: 'interactive' }).rows.map((r) => [r.request, r.a, r.b, r.differs]);
    expect(rowsOf(withOutcome('accept'))).toEqual(rowsOf(withOutcome('reject')));
    expect(rowsOf(withOutcome('accept'))).toEqual(rowsOf(base));
  });
});

// --- properties ---

const PATHS = ['README.md', 'docs/a.txt', '.gitignore', 'src/a.ts', '/workspace/project/src/a.ts', '/etc/hosts', '../up.md'];
const PATTERNS = ['**', '*', 'docs/**', '*.md', 'src/*', '.*', '**/*.ts', 'README.md', '.gitignore'];
const arbRule: fc.Arbitrary<Rule> = fc.record({
  scope: fc.constantFrom('workspace', 'user'),
  capability: fc.constantFrom('fs_read', 'fs_write'),
  match: fc.option(fc.array(fc.constantFrom(...PATTERNS), { minLength: 1, maxLength: 2 }), { nil: null }),
  exclude: fc.array(fc.constantFrom(...PATTERNS), { maxLength: 1 }),
  effect: fc.constantFrom(...EFFECTS),
  position: fc.record({ line: fc.integer({ min: 1, max: 20 }) }),
});
const arbRuleSet: fc.Arbitrary<RuleSet> = fc.array(arbRule, { maxLength: 4 }).map(ruleSetOf);
const arbCall = fc.record({ tool: fc.constantFrom('read_file', 'write_file', 'execute_bash', 'mystery'), path: fc.constantFrom(...PATHS), id: fc.option(fc.constantFrom('c1', 'c2', 'c3'), { nil: null }) });
const arbLog: fc.Arbitrary<Event[]> = fc.array(arbCall, { maxLength: 8 }).map((calls) =>
  calls.map((c, i) => toolCallEv(i, { toolCallId: c.id, tool: tool(c.tool), args: c.tool === 'execute_bash' ? { command: 'ls' } : { path: c.path } })),
);
const arbRoot = fc.constantFrom<string | null | undefined>(undefined, null, '/workspace/project', '/other');

describe('diverge: properties', () => {
  it('P-10 [8.6, 8.7, 9.10] swapping the rule sets swaps the verdicts of each row and keeps the first difference and the counts', () => {
    fc.assert(
      fc.property(arbRuleSet, arbRuleSet, arbLog, arbMode, arbRoot, (a, b, events, mode, root) => {
        const extra = root === undefined ? {} : { workspaceRoot: root };
        const x = divergeWith(P, { a, b, events, mode, ...extra });
        const y = divergeWith(P, { a: b, b: a, events, mode, ...extra });
        expect(y.firstDifference).toBe(x.firstDifference);
        expect(y.differingCount).toBe(x.differingCount);
        expect(y.notComparableCount).toBe(x.notComparableCount);
        expect(y.rows.map((r) => [r.index, r.eventOrder, r.comparable, r.differs])).toEqual(x.rows.map((r) => [r.index, r.eventOrder, r.comparable, r.differs]));
        y.rows.forEach((r, i) => {
          jsonEqual(r.a, (x.rows[i] as DivergenceRow).b);
          jsonEqual(r.b, (x.rows[i] as DivergenceRow).a);
        });
      }),
    );
  });

  it('P-10 [8.6, 9.10] rule sets that are equal, also reordered or with repeats, have no difference', () => {
    fc.assert(
      fc.property(fc.array(arbRule, { maxLength: 5 }).chain((rules) => fc.tuple(arbPermutationOf([...rules, ...rules.slice(0, 2)]), fc.constant(rules))), arbLog, arbMode, ([permuted, rules], events, mode) => {
        const a = ruleSetOf(rules);
        const b = ruleSetOf(permuted);
        expect(sameRuleSet(a, b)).toBe(true);
        const r = divergeWith(P, { a, b, events, mode });
        expect(r.firstDifference).toBeNull();
        expect(r.differingCount).toBe(0);
      }),
    );
  });

  it('[8.2, 8.4] the first difference is the smallest index that differs, and the counts are the counts of the rows', () => {
    fc.assert(
      fc.property(arbRuleSet, arbRuleSet, arbLog, arbMode, (a, b, events, mode) => {
        const r = divergeWith(P, { a, b, events, mode });
        const differing = r.rows.filter((x) => x.differs).map((x) => x.index);
        expect(r.firstDifference).toBe(differing.length === 0 ? null : Math.min(...differing));
        expect(r.differingCount).toBe(differing.length);
        expect(r.notComparableCount).toBe(r.rows.filter((x) => !x.comparable).length);
        for (const x of r.rows) {
          expect(x.differs).toBe(x.comparable && x.a.status === 'effect' && x.b.status === 'effect' && x.a.effect !== x.b.effect);
          expect(x.comparable).toBe(x.a.status === 'effect' && x.b.status === 'effect' && x.request !== null);
          expect(x.notComparableReason === null).toBe(x.comparable);
        }
      }),
    );
  });

  it('[8.1] one row for each call group in order, and each row\'s request is the one that extraction built', () => {
    fc.assert(
      fc.property(arbLog, arbMode, (events, mode) => {
        const r = divergeWith(P, { a: empty, b: empty, events, mode });
        const groups = new Set(events.map((e) => (e.kind === 'tool_call' && e.data.toolCallId !== null ? e.data.toolCallId : `anon-${e.order}`)));
        expect(r.rows).toHaveLength(groups.size);
        const orders = r.rows.map((x) => x.eventOrder);
        expect(orders).toEqual([...orders].sort((p, q) => p - q));
      }),
    );
  });

  it('[8.8, 9.10] removing the recorded outcomes and requests changes no row', () => {
    fc.assert(
      fc.property(arbRuleSet, arbRuleSet, arbLog, arbMode, fc.array(fc.constantFrom<'accept' | 'reject'>('accept', 'reject'), { maxLength: 3 }), (a, b, calls, mode, decisions) => {
        const noise: Event[] = decisions.flatMap((d, i) => [requestEv(100 + i * 2), outcomeEv(101 + i * 2, { decision: d })]);
        const mixed = [...calls, ...noise];
        const x = divergeWith(P, { a, b, events: calls, mode, workspaceRoot: '/workspace/project' });
        const y = divergeWith(P, { a, b, events: mixed, mode, workspaceRoot: '/workspace/project' });
        jsonEqual(x, y);
      }),
    );
  });

  it('[5.9] the answer does not depend on the order of the rules within a rule set', () => {
    fc.assert(
      fc.property(fc.array(arbRule, { maxLength: 5 }).chain((r) => fc.tuple(fc.constant(r), arbPermutationOf(r))), arbRuleSet, arbLog, arbMode, ([rules, permuted], b, events, mode) => {
        const x = divergeWith(P, { a: ruleSetOf(rules), b, events, mode, workspaceRoot: '/workspace/project' });
        const y = divergeWith(P, { a: ruleSetOf(permuted), b, events, mode, workspaceRoot: '/workspace/project' });
        expect(y.firstDifference).toBe(x.firstDifference);
        expect(y.differingCount).toBe(x.differingCount);
        expect(y.rows.map((r) => r.differs)).toEqual(x.rows.map((r) => r.differs));
      }),
    );
  });
});
