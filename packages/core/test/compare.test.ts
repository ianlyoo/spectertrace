import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { bundledSamples, compareRun, evaluate, formatRules, loadLog, parsePermissions, refusalReason, requestWords, verdictWords } from '../src/index.js';
import type { CompareReport, Event, Mode, Request, RuleSet, Verdict } from '../src/index.js';
import { buildLog } from './support/builders.js';
import type { LogItem } from './support/builders.js';
import { deepFreeze } from './support/deepFreeze.js';
import { readText } from './support/files.js';
import { arbMode, arbRuleSetWithExtras } from './support/arbitraries-rules.js';

const fixtures = join(fileURLToPath(new URL('..', import.meta.url)), 'fixtures', 'synthetic');
const ruleSet = (name: string): RuleSet => parsePermissions(readText(join(fixtures, name)), name).ruleSet;
const rulesA = ruleSet('rules-a.yaml');
const rulesB = ruleSet('rules-b.yaml');
const EMPTY: RuleSet = { rules: [], invalid: [], unmodelled: [] };

const incident = bundledSamples.find((s) => s.id === 'incident-gitignore');
if (incident === undefined) throw new Error('the Incident is not bundled');
const ROOT = incident.workspaceRoot;
const incidentEvents = loadLog(incident.text, incident.fileLabel).events;

// The five requests of the Incident, written by hand from design 5.8 (not taken from `diverge`).
const req = (capability: 'fs_read' | 'fs_write', path: string): Request => ({ capability, path, command: null, workspaceRoot: ROOT, origin: { toolName: null, toolCallId: null, eventOrder: null } });
const INCIDENT_REQUESTS: readonly Request[] = [
  req('fs_read', `${ROOT}/README.md`),
  req('fs_write', `${ROOT}/README.md`),
  req('fs_read', `${ROOT}/.gitignore`),
  req('fs_write', `${ROOT}/.gitignore`),
  req('fs_write', `${ROOT}/.gitignore`),
];

const run = (a: RuleSet, b: RuleSet | null, mode: Mode, events: readonly Event[] = incidentEvents): CompareReport =>
  compareRun({ a, b, events, mode, workspaceRoot: ROOT });

const request = (capability: string, path: string | null, command: string | null, workspaceRoot: string | null): Request => ({
  capability, path, command, workspaceRoot, origin: { toolName: null, toolCallId: null, eventOrder: null },
});
const row = (r: Request | null, why: string | null = null) => ({ request: r, notComparableReason: why });

describe('request words and verdict words', () => {
  it('[14.3] a read, a write and a shell command say the verb and the path or command', () => {
    expect(requestWords(row(request('fs_read', '/w/p/README.md', null, '/w/p')))).toBe('read README.md');
    expect(requestWords(row(request('fs_write', '/w/p/src/a.ts', null, '/w/p')))).toBe('write to src/a.ts');
    expect(requestWords(row(request('shell', null, 'git status', '/w/p')))).toBe('run git status');
  });

  it('[14.3] a request with no path or command says so, and another capability names itself', () => {
    expect(requestWords(row(request('fs_read', null, null, null)))).toBe('read from an unknown path');
    expect(requestWords(row(request('fs_write', null, null, null)))).toBe('write to an unknown path');
    expect(requestWords(row(request('shell', null, null, null)))).toBe('run a shell command');
    expect(requestWords(row(request('web_fetch', null, null, null)))).toBe('web_fetch call');
    expect(requestWords(row(request('mcp', 'srv/tool', null, '/w/p')))).toBe('mcp call on srv/tool');
  });

  it('[14.3] a path is relative under the root, "." for the root itself, and as the log has it elsewhere', () => {
    expect(requestWords(row(request('fs_read', '/w/p/a/b.txt', null, '/w/p/')))).toBe('read a/b.txt');
    expect(requestWords(row(request('fs_read', '/w/p', null, '/w/p')))).toBe('read .');
    expect(requestWords(row(request('fs_read', '/w/other/a.txt', null, '/w/p')))).toBe('read /w/other/a.txt');
    expect(requestWords(row(request('fs_read', '/w/pq/a.txt', null, '/w/p')))).toBe('read /w/pq/a.txt');
    expect(requestWords(row(request('fs_read', 'C:\\w\\p\\a.txt', null, 'C:\\w\\p')))).toBe('read a.txt');
    expect(requestWords(row(request('fs_read', '/w/p/a.txt', null, null)))).toBe('read /w/p/a.txt');
    expect(requestWords(row(request('fs_read', '/w/p/a.txt', null, '')))).toBe('read /w/p/a.txt');
    expect(requestWords(row(request('fs_read', 'rel/a.txt', null, '/')))).toBe('read rel/a.txt');
    expect(requestWords(row(request('fs_read', '/a.txt', null, '/')))).toBe('read /a.txt');
  });

  it('[14.3] a row with no request names the tool and the reason', () => {
    expect(requestWords(row(null, 'unknown-tool: no such tool'), 'frobnicate')).toBe('frobnicate call (no request could be built: unknown-tool: no such tool)');
    expect(requestWords(row(null, null), null)).toBe('tool call (no request could be built: no reason given)');
  });

  it('[14.3, 14.6] control characters in a path, a command, a capability or a tool name are replaced', () => {
    const esc = String.fromCharCode(27);
    const words = [
      requestWords(row(request('fs_read', `/w/p/a${esc}[31m.txt`, null, '/w/p'))),
      requestWords(row(request('shell', null, `echo${String.fromCharCode(10)}rm`, null))),
      requestWords(row(request(`x${String.fromCharCode(7)}`, null, null, null))),
      requestWords(row(null, `bad${String.fromCharCode(0)}`), `t${String.fromCharCode(0x9b)}`),
    ];
    for (const w of words) expect(w).not.toMatch(/[\u0000-\u001f\u007f-\u009f]/);
    expect(words[0]).toBe('read a?[31m.txt');
  });

  it('[14.3] verdict words are the effect, or "cannot assess" with the code', () => {
    const effect = (e: 'allow' | 'unanswered' | 'refused-file'): Verdict => ({
      status: 'effect', effect: e, mode: 'headless', ruleEffect: 'ask', decidedBy: null, alsoMatched: [], reason: '', invalidRulesPresent: false, unmodelledPresent: false,
    });
    expect(verdictWords(effect('allow'))).toBe('allow');
    expect(verdictWords(effect('unanswered'))).toBe('unanswered');
    expect(verdictWords(effect('refused-file'))).toBe('refused-file');
    expect(verdictWords({ status: 'cannot-assess', code: 'shell-deferred', reason: 'x', invalidRulesPresent: false, unmodelledPresent: false })).toBe('cannot assess (shell-deferred)');
  });
});

describe('the report on the Incident', () => {
  it('[14.2, 14.5] rules A and B first differ at request 2, in both modes, and the point is on that row', () => {
    for (const mode of ['interactive', 'headless'] as const) {
      const report = run(rulesA, rulesB, mode);
      expect(report.rows.map((r) => r.words), mode).toEqual(['read README.md', 'write to README.md', 'read .gitignore', 'write to .gitignore', 'write to .gitignore']);
      expect(report.firstDifference).toBe(2);
      expect(report.point).toEqual({ number: 2, reason: 'differ' });
      expect(report.rows.map((r) => r.point)).toEqual([null, 'differ', null, null, null]);
      expect(report.rows.map((r) => r.differs)).toEqual([false, true, false, false, false]);
      expect(report.hasB).toBe(true);
      expect(report.workspaceRoot).toBe(ROOT);
    }
  });

  it('[14.2, 14.5] the verdicts: interactive asks, headless asks are unanswered', () => {
    const effects = (report: CompareReport, side: 'a' | 'b'): string[] => report.rows.map((r) => verdictWords(r[side] as Verdict));
    const i = run(rulesA, rulesB, 'interactive');
    expect(effects(i, 'a')).toEqual(['allow', 'ask', 'allow', 'ask', 'ask']);
    expect(effects(i, 'b')).toEqual(['allow', 'allow', 'allow', 'ask', 'ask']);
    const h = run(rulesA, rulesB, 'headless');
    expect(effects(h, 'a')).toEqual(['allow', 'unanswered', 'allow', 'unanswered', 'unanswered']);
    expect(effects(h, 'b')).toEqual(['allow', 'allow', 'allow', 'unanswered', 'unanswered']);
  });

  it('[14.5] the summary is the sentence of Wards, over the rows up to the point', () => {
    const report = run(rulesA, rulesB, 'interactive');
    expect(report.summary).toEqual({
      headline: 'A vs B over the first 2 of 5 recorded requests; later rows are not counted. They differ at request 2.',
      detail: 'compared 2, differing 1, not comparable 0',
      reasons: '',
    });
    expect(report.counts).toEqual({ requests: 5, counted: 2, compared: 2, differing: 1, notComparable: 0 });
  });

  it('[14.5] identical rule sets give "no difference", and no point', () => {
    const report = run(rulesA, rulesA, 'interactive');
    expect(report.summary.headline).toBe('A vs B over 5 recorded requests: no difference.');
    expect(report.summary.detail).toBe('compared 5, differing 0, not comparable 0');
    expect(report.point).toBeNull();
    expect(report.firstDifference).toBeNull();
    expect(report.rows.every((r) => r.point === null)).toBe(true);
  });

  it('[14.5] in headless mode an unanswered row before any difference is the point, and the call does not run there', () => {
    // Under A and under the empty set the writes are unanswered (default ask) or the same; make the first row differ late.
    const askAll = ruleSet('rules-a.yaml');
    const denyReadme: RuleSet = parsePermissions('rules:\n  - capability: fs_write\n    match: ["README.md"]\n    effect: deny\n', 'x').ruleSet;
    // A: write README.md is unanswered (request 2); B: write README.md is deny. They differ at 2, and the unanswered row is also 2.
    const same = run(askAll, denyReadme, 'headless');
    expect(same.point).toEqual({ number: 2, reason: 'differ' });
    // A and B both leave the writes unanswered, B differs only on a later read-only rule: first row unanswered is the point.
    const onlyLater: RuleSet = parsePermissions('rules:\n  - capability: fs_write\n    match: ["README.md"]\n    effect: ask\n  - capability: fs_read\n    match: [".gitignore"]\n    effect: deny\n', 'x').ruleSet;
    const report = run(askAll, onlyLater, 'headless');
    expect(report.firstDifference).toBe(3);
    expect(report.point).toEqual({ number: 2, reason: 'unanswered' });
    expect(report.summary.headline).toBe('A vs B over the first 2 of 5 recorded requests; later rows are not counted. The call at request 2 does not run, because nobody could answer.');
    expect(report.counts.differing).toBe(0);
  });

  it('[14.2, 14.5] with one rule set there is no B, no difference and no point, and the rows carry what the log recorded', () => {
    const report = run(rulesA, null, 'interactive');
    expect(report.hasB).toBe(false);
    expect(report.point).toBeNull();
    expect(report.firstDifference).toBeNull();
    expect(report.rows.every((r) => r.b === null && !r.differs && r.point === null)).toBe(true);
    expect(report.rows.map((r) => verdictWords(r.a))).toEqual(['allow', 'ask', 'allow', 'ask', 'ask']);
    expect(report.rows.every((r) => r.recorded === 'recorded: no permission request in the log; the call ran')).toBe(true);
    expect(report.summary).toEqual({ headline: 'A over 5 recorded requests.', detail: 'compared 5, not comparable 0', reasons: '' });
    expect(report.incomplete).toEqual({ a: false, b: null });
  });

  it('[14.2] an absent b and a null b are the same', () => {
    const withNull = compareRun({ a: rulesA, b: null, events: incidentEvents, mode: 'interactive', workspaceRoot: ROOT });
    const withoutB = compareRun({ a: rulesA, events: incidentEvents, mode: 'interactive', workspaceRoot: ROOT });
    expect(withoutB).toEqual(withNull);
  });

  it('[14.2, 5.18] with no root given the report uses the log, which names none: absolute paths cannot be placed', () => {
    const report = compareRun({ a: rulesA, b: rulesB, events: incidentEvents, mode: 'interactive' });
    expect(report.workspaceRoot).toBeNull();
    expect(report.rows.every((r) => !r.comparable)).toBe(true);
    expect(report.rows.map((r) => r.words)[0]).toBe(`read ${ROOT}/README.md`);
    expect(report.summary.reasons).toBe('no-workspace-root 5');
    expect(report.point).toBeNull();
  });

  it('[14.2] the report is plain data: it survives a JSON round trip, and the inputs are not changed', () => {
    const a = deepFreeze(structuredClone(rulesA));
    const b = deepFreeze(structuredClone(rulesB));
    const events = deepFreeze(structuredClone(incidentEvents));
    const report = compareRun({ a, b, events, mode: 'headless', workspaceRoot: ROOT });
    expect(JSON.parse(JSON.stringify(report))).toEqual(report);
  });
});

describe('rows that cannot be compared, and a log with no requests', () => {
  const call = (key: string, name: string, args: Record<string, string>, nameSource: 'ide-tool-name' = 'ide-tool-name'): LogItem => ({
    kind: 'tool_call', key, data: { toolCallId: key, tool: { name, nameSource }, args },
  });
  const log = buildLog([
    call('c1', 'fs_write', { path: `${ROOT}/a.txt` }),
    call('c2', 'frobnicate', { path: `${ROOT}/a.txt` }),
    call('c3', 'read_file', { path: `${ROOT}/a.txt` }),
  ]);

  it('[14.5, 8.3] a row with no request is not comparable, is never a point, and is counted by its reason', () => {
    const report = compareRun({ a: rulesA, b: rulesB, events: log, mode: 'interactive', workspaceRoot: ROOT });
    expect(report.rows.map((r) => r.comparable)).toEqual([true, false, false]);
    expect(report.rows[1]?.words).toMatch(/^frobnicate call \(no request could be built: unknown-tool: /);
    expect(report.rows[2]?.words).toMatch(/^read_file call \(no request could be built: missing-argument: /);
    expect(report.point).toEqual({ number: 1, reason: 'differ' });
    const later = compareRun({ a: rulesA, b: rulesA, events: log, mode: 'interactive', workspaceRoot: ROOT });
    expect(later.point).toBeNull();
    expect(later.summary.headline).toBe('A vs B over 3 recorded requests: no difference. 2 not comparable.');
    expect(later.summary.detail).toBe('compared 1, differing 0, not comparable 2');
    expect(later.summary.reasons).toBe('unknown-tool 1, missing-argument 1');
  });

  it('[14.5] a log with no requests says so', () => {
    const report = compareRun({ a: rulesA, b: rulesB, events: [], mode: 'interactive' });
    expect(report.summary).toEqual({ headline: 'No recorded requests in this session.', detail: '', reasons: '' });
    expect(report.rows).toEqual([]);
    expect(report.point).toBeNull();
  });

  it('[14.5] with one rule set a side that cannot assess is named alone in the reason', () => {
    const shell = buildLog([{ kind: 'tool_call', key: 's', data: { toolCallId: 's', tool: { name: 'execute_bash', nameSource: 'ide-tool-name' }, args: { command: 'ls' } } }]);
    const report = compareRun({ a: rulesA, events: shell, mode: 'interactive', workspaceRoot: ROOT });
    const only = report.rows[0];
    expect(only?.comparable).toBe(false);
    expect(only?.notComparableReason?.startsWith('rule set A: ')).toBe(true);
    expect(only?.notComparableReason).not.toMatch(/rule set B/);
  });

  it('[14.5, 5.20] a rule set with invalid rules or unmodelled content is reported as incomplete', () => {
    const odd = parsePermissions('rules:\n  - capability: fs_read\n    effect: allow\n  - capability: mcp\n    effect: deny\n', 'x').ruleSet;
    expect(odd.unmodelled.length).toBeGreaterThan(0);
    const report = compareRun({ a: rulesA, b: odd, events: incidentEvents, mode: 'interactive', workspaceRoot: ROOT });
    expect(report.incomplete).toEqual({ a: false, b: true });
  });
});

describe('what the log recorded', () => {
  const rules: RuleSet = EMPTY;
  const wording = (items: LogItem[]): string[] => compareRun({ a: rules, events: buildLog(items), mode: 'interactive', workspaceRoot: ROOT }).rows.map((r) => r.recorded);
  const write = (key: string): LogItem => ({ kind: 'tool_call', key, data: { toolCallId: key, tool: { name: 'fs_write', nameSource: 'ide-tool-name' }, args: { path: `${ROOT}/a.txt` } } });
  const asked = (key: string, gates: string): LogItem => ({ kind: 'permission_request', key, gates });
  const answer = (answers: string, data: object): LogItem => ({ kind: 'permission_outcome', answers, data });

  it('[14.4] accepted and rejected, by the decider the log shows', () => {
    expect(wording([write('c'), asked('r', 'c'), answer('r', { decision: 'accept', decider: 'user' })])).toEqual(['recorded: accepted by user']);
    expect(wording([write('c'), asked('r', 'c'), answer('r', { decision: 'reject', decider: 'user' })])).toEqual(['recorded: rejected by user']);
    expect(wording([write('c'), asked('r', 'c'), answer('r', { decision: 'accept', decider: 'policy' })])).toEqual(['recorded: accepted by policy']);
  });

  it('[14.4] an unknown decider, an answer to a question, and a request with no answer', () => {
    expect(wording([write('c'), asked('r', 'c'), answer('r', { decision: 'accept', decider: 'unknown' })])).toEqual(['recorded: accepted, decider not shown in the log']);
    expect(wording([write('c'), asked('r', 'c'), answer('r', { decision: 'answered', decider: 'user' })])).toEqual(['recorded: answered by user']);
    expect(wording([write('c'), asked('r', 'c')])).toEqual(['recorded: asked, no answer in the log']);
    expect(wording([write('c'), asked('r', 'c'), answer('r', { decision: 'cancelled', decider: 'unknown' })])).toEqual(['recorded: asked, no answer in the log']);
  });

  it('[14.4] with no permission request, the result tells whether the call ran', () => {
    const result = (id: string, success: boolean | null): LogItem => ({ kind: 'tool_result', data: { toolCallId: id, success } });
    expect(wording([write('c'), result('c', true)])).toEqual(['recorded: no permission request in the log; the call ran']);
    expect(wording([write('c'), result('c', false)])).toEqual(['recorded: no permission request in the log; the call failed']);
    expect(wording([write('c')])).toEqual(['recorded: no permission request in the log']);
    expect(wording([write('c'), result('c', null)])).toEqual(['recorded: no permission request in the log']);
  });

  it('[14.4, 8.8] the recorded outcome does not change a Verdict', () => {
    const plain = buildLog([write('c')]);
    const withOutcome = buildLog([write('c'), asked('r', 'c'), answer('r', { decision: 'reject', decider: 'user' })]);
    const x = compareRun({ a: rulesA, b: rulesB, events: plain, mode: 'interactive', workspaceRoot: ROOT });
    const y = compareRun({ a: rulesA, b: rulesB, events: withOutcome, mode: 'interactive', workspaceRoot: ROOT });
    expect(y.rows.map((r) => [r.a, r.b])).toEqual(x.rows.map((r) => [r.a, r.b]));
  });
});

describe('the refusal reason', () => {
  const refused = parsePermissions('- capability: fs_read\n  effect: allow\n', 'x').ruleSet;

  it('[14.9] a refused rule set has a reason, and it is the one in the refused-file Verdict', () => {
    expect(refused.refusal).toBeDefined();
    const reason = refusalReason(refused);
    expect(reason).toMatch(/^Kiro refused the permissions file \(line \d+: /);
    const verdict = evaluate(refused, request('fs_read', 'a.txt', null, '/w/p'), 'interactive');
    expect(verdict.status === 'effect' && verdict.effect).toBe('refused-file');
    expect(verdict.reason).toBe(reason);
  });

  it('[14.9] a rule set that is not refused has no reason, and no value makes it throw', () => {
    expect(refusalReason(rulesA)).toBeNull();
    expect(refusalReason(EMPTY)).toBeNull();
    for (const v of [null, undefined, 1, 'x', [], {}, { refusal: 1 }]) expect(() => refusalReason(v as unknown as RuleSet)).not.toThrow();
  });
});

describe('properties', () => {
  const effectOf = (v: Verdict): string => (v.status === 'effect' ? v.effect : `cannot:${v.code}`);

  it('P-16 [14.2, 9.6] every verdict in the report equals what `evaluate` gives on the request of the row', () => {
    fc.assert(
      fc.property(arbRuleSetWithExtras, arbRuleSetWithExtras, arbMode, (a, b, mode) => {
        const report = compareRun({ a, b, events: incidentEvents, mode, workspaceRoot: ROOT });
        expect(report.rows).toHaveLength(INCIDENT_REQUESTS.length);
        report.rows.forEach((r, i) => {
          const request = INCIDENT_REQUESTS[i] as Request;
          const ea = evaluate(a, request, mode);
          const eb = evaluate(b, request, mode);
          expect(effectOf(r.a)).toBe(effectOf(ea));
          expect(effectOf(r.b as Verdict)).toBe(effectOf(eb));
          expect(r.differs).toBe(ea.status === 'effect' && eb.status === 'effect' && ea.effect !== eb.effect);
        });
      }),
    );
  });

  it('P-16 [14.2, 9.6] with one rule set the report holds the verdicts of that rule set and no difference', () => {
    fc.assert(
      fc.property(arbRuleSetWithExtras, arbMode, (a, mode) => {
        const report = compareRun({ a, events: incidentEvents, mode, workspaceRoot: ROOT });
        report.rows.forEach((r, i) => {
          expect(effectOf(r.a)).toBe(effectOf(evaluate(a, INCIDENT_REQUESTS[i] as Request, mode)));
          expect(r.b).toBeNull();
          expect(r.differs).toBe(false);
        });
        expect(report.point).toBeNull();
      }),
    );
  });

  it('P-17 [14.5, 8.6] swapping A and B keeps the point, its reason and the counts, and swaps the verdicts', () => {
    fc.assert(
      fc.property(arbRuleSetWithExtras, arbRuleSetWithExtras, arbMode, (a, b, mode) => {
        const x = compareRun({ a, b, events: incidentEvents, mode, workspaceRoot: ROOT });
        const y = compareRun({ a: b, b: a, events: incidentEvents, mode, workspaceRoot: ROOT });
        expect(y.point).toEqual(x.point);
        expect(y.firstDifference).toBe(x.firstDifference);
        expect(y.counts).toEqual(x.counts);
        expect(y.rows.map((r) => [r.a, r.b])).toEqual(x.rows.map((r) => [r.b, r.a]));
      }),
    );
  });

  it('P-17 [14.5, 8.7] equal rule sets, also after a format and parse round trip, give no point', () => {
    fc.assert(
      fc.property(arbRuleSetWithExtras, arbMode, (a, mode) => {
        const again = parsePermissions(formatRules(a.rules), 'x').ruleSet;
        const report = compareRun({ a: again, b: again, events: incidentEvents, mode, workspaceRoot: ROOT });
        expect(report.firstDifference).toBeNull();
        expect(report.rows.every((r) => !r.differs)).toBe(true);
        // In headless mode a point can still be an unanswered row, and then it is not a difference.
        expect(report.point === null || report.point.reason === 'unanswered').toBe(true);
      }),
    );
  });

  it('P-19 [14.3, 14.6] request words hold no control character and never leave the root for a path under it', () => {
    const arbText = fc.string({ unit: fc.oneof(fc.constantFrom('a', 'b', '/', '\\', '.', ' ', String.fromCharCode(0), String.fromCharCode(27), String.fromCharCode(0x85), String.fromCharCode(10), '\ud800'), fc.integer({ min: 0, max: 0x2fff }).map((c) => String.fromCharCode(c))), maxLength: 30 });
    const arbMaybe = fc.option(arbText, { nil: null });
    fc.assert(
      fc.property(fc.constantFrom('fs_read', 'fs_write', 'shell', 'mcp', 'a\u001bb'), arbMaybe, arbMaybe, arbMaybe, arbMaybe, (capability, path, command, root, tool) => {
        const words = requestWords(row(request(capability, path, command, root)), tool);
        const none = requestWords(row(null, path), tool);
        expect(words).not.toMatch(/[\u0000-\u001f\u007f-\u009f]/);
        expect(none).not.toMatch(/[\u0000-\u001f\u007f-\u009f]/);
        const bare = root === null ? '' : root.replace(/[\\/]+$/, '');
        if (capability === 'fs_read' && path !== null && bare !== '' && path.startsWith(`${bare}/`) && path.length > bare.length + 1) {
          // Under the root: the words hold the part after the root and nothing of the root.
          expect(words).toBe(`read ${path.slice(bare.length + 1).replace(/[\u0000-\u001f\u007f-\u009f]/g, '?')}`);
        }
      }),
    );
  });
});
