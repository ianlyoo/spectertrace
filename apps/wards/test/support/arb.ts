// Generators for the Wards tests (13.6). Core exports none, so these build plain objects typed by Core's types. They
// implement no Kiro behaviour: a generated verdict is data, not the result of a rule.
import fc from 'fast-check';
import type {
  CannotAssessCode,
  DivergenceResult,
  DivergenceRow,
  Effect,
  Event,
  InvalidRule,
  Mode,
  Request,
  Rule,
  RuleRef,
  RuleSet,
  SourcePointer,
  UnmodelledItem,
  Verdict,
  VerdictEffect,
} from '@spectertrace/core';

export const CANNOT_ASSESS_CODES = [
  'unsupported-capability',
  'shell-deferred',
  'no-path',
  'bad-path',
  'bad-request',
  'no-workspace-root',
  'glob-budget',
  'unknown-tool',
  'missing-argument',
  'conformance-pending',
] as const satisfies readonly CannotAssessCode[];

export const VERDICT_EFFECTS = ['allow', 'ask', 'deny', 'evaluate', 'unanswered', 'refused-file'] as const satisfies readonly VerdictEffect[];
export const RULE_EFFECTS = ['allow', 'ask', 'deny', 'evaluate'] as const satisfies readonly Effect[];

const SEGMENTS = ['src', 'docs', 'README.md', '.gitignore', '.kiro', 'a b', '..', '.', 'ünï', '日本', '<b>x</b>', 'say "hi"', "it's", 'a&b', 'file.TXT'];

// Short path text: ordinary segments, dotfiles, `..`, spaces, non-ASCII and hostile text with markup and quotes.
export const arbPathText: fc.Arbitrary<string> = fc
  .tuple(fc.boolean(), fc.array(fc.oneof(fc.constantFrom(...SEGMENTS), fc.string({ maxLength: 8 })), { minLength: 1, maxLength: 4 }))
  .map(([absolute, parts]) => (absolute ? '/' : '') + parts.join('/'));

const arbMode: fc.Arbitrary<Mode> = fc.constantFrom('interactive', 'headless');
const arbText = fc.oneof(fc.constantFrom('', 'a reason', '<script>alert(1)</script>', 'a "quoted" \'reason\''), fc.string({ maxLength: 30 }));

export const arbRuleRef: fc.Arbitrary<RuleRef> = fc.record({
  scope: fc.constantFrom('A', 'B', 'workspace'),
  key: fc.string({ minLength: 1, maxLength: 20 }),
  position: fc.integer({ min: 1, max: 200 }),
});

const arbFlags = fc.record({ invalidRulesPresent: fc.boolean(), unmodelledPresent: fc.boolean() });

// Every status, every Verdict effect (including `unanswered`), a rule reference or none, both flags, every code.
export const arbVerdict: fc.Arbitrary<Verdict> = fc.oneof(
  fc
    .record({
      effect: fc.constantFrom(...VERDICT_EFFECTS),
      mode: arbMode,
      decidedBy: fc.option(arbRuleRef, { nil: null }),
      alsoMatched: fc.array(arbRuleRef, { maxLength: 3 }),
      reason: arbText,
      flags: arbFlags,
    })
    .map(({ effect, mode, decidedBy, alsoMatched, reason, flags }): Verdict => ({
      status: 'effect',
      effect,
      mode,
      // `unanswered` comes from an `ask`; every other effect is the rule's own.
      ruleEffect: effect === 'unanswered' ? 'ask' : effect === 'refused-file' ? 'deny' : effect,
      decidedBy,
      alsoMatched,
      reason,
      ...flags,
    })),
  fc.record({ code: fc.constantFrom(...CANNOT_ASSESS_CODES), reason: arbText, flags: arbFlags }).map(
    ({ code, reason, flags }): Verdict => ({ status: 'cannot-assess', code, reason, ...flags }),
  ),
);

const arbRequest: fc.Arbitrary<Request> = fc
  .record({
    capability: fc.constantFrom('fs_read', 'fs_write', 'execute_bash'),
    path: fc.option(arbPathText, { nil: null }),
    command: fc.option(fc.string({ maxLength: 20 }), { nil: null }),
    workspaceRoot: fc.option(fc.constant('/workspace/project'), { nil: null }),
    toolName: fc.option(fc.constantFrom('Read File', 'Replace in File', 'Write File', 'shell'), { nil: null }),
    toolCallId: fc.option(fc.constantFrom('tool-1', 'tool-2', 'tool-3'), { nil: null }),
  })
  .map(({ toolName, toolCallId, ...rest }): Request => ({ ...rest, origin: { toolName, toolCallId, eventOrder: null } }));

interface RowDraft {
  readonly request: Request | null;
  readonly a: Verdict;
  readonly b: Verdict;
  readonly reasonText: string;
}

const arbRowDraft: fc.Arbitrary<RowDraft> = fc.record({
  request: fc.option(arbRequest, { nil: null }),
  a: arbVerdict,
  b: arbVerdict,
  reasonText: arbText,
});

function rowFrom(index: number, draft: RowDraft): DivergenceRow {
  const { request, a, b } = draft;
  const comparable = request !== null && a.status === 'effect' && b.status === 'effect';
  const differs = comparable && a.status === 'effect' && b.status === 'effect' && a.effect !== b.effect;
  const source: SourcePointer = { label: 'generated.jsonl', unit: 'stream-index', position: index };
  return {
    index,
    eventOrder: index,
    source,
    request,
    a,
    b,
    comparable,
    differs,
    notComparableReason: comparable ? null : `row ${index}: ${draft.reasonText}`,
  };
}

// A consistent row at `index`: `differs` only when both sides are effects and the effects differ, and `comparable` only
// when there is a request and both sides are effects.
export const arbDivergenceRow = (index = 0): fc.Arbitrary<DivergenceRow> => arbRowDraft.map((draft) => rowFrom(index, draft));

export function resultOf(rows: readonly DivergenceRow[]): DivergenceResult {
  const first = rows.find((r) => r.differs);
  return {
    rows,
    firstDifference: first === undefined ? null : first.index,
    differingCount: rows.filter((r) => r.differs).length,
    notComparableCount: rows.filter((r) => !r.comparable).length,
  };
}

// Consistent: `firstDifference` is the smallest differing index and the counts are correct.
export const arbDivergenceResult: fc.Arbitrary<DivergenceResult> = fc
  .array(arbRowDraft, { maxLength: 12 })
  .map((drafts) => resultOf(drafts.map((d, i) => rowFrom(i, d))));

// What a generated recording says about one call.
export interface RowSpec {
  readonly toolCallId: string | null;
  readonly toolName: string;
  readonly path: string;
}

export const arbRowSpec: fc.Arbitrary<RowSpec> = fc.record({
  toolCallId: fc.option(fc.constantFrom('tool-1', 'tool-2', 'tool-3', 'tool-4', 'tool-5'), { nil: null }),
  toolName: fc.constantFrom('Read File', 'Replace in File', 'Write File'),
  path: arbPathText,
});

interface Recording {
  readonly request: boolean;
  readonly outcome: null | { decision: 'accept' | 'reject' | 'answered' | 'unknown'; decider: 'user' | 'policy' | 'unknown' };
  readonly result: 'none' | 'success' | 'failure' | 'unknown';
}

const arbRecording: fc.Arbitrary<Recording> = fc.record({
  request: fc.boolean(),
  outcome: fc.option(
    fc.record({
      decision: fc.constantFrom('accept', 'reject', 'answered', 'unknown'),
      decider: fc.constantFrom('user', 'policy', 'unknown'),
    }),
    { nil: null },
  ),
  result: fc.constantFrom('none', 'success', 'failure', 'unknown'),
});

const DECIDER_BASIS = { user: 'ide-option-selected', policy: 'acp-no-decider-field', unknown: 'no-selection-recorded' } as const;

// Valid Events for `rows` in order: a tool call, then optionally a permission request, its outcome (only with a
// request) and a tool result whose `success` is true, false or null. A call with no id has no link by id.
export function arbEventsFor(rows: readonly RowSpec[]): fc.Arbitrary<Event[]> {
  return fc.array(arbRecording, { minLength: rows.length, maxLength: rows.length }).map((recordings) => {
    const events: Event[] = [];
    const next = (): { order: number; time: { known: false }; source: SourcePointer; origin: 'acp-stream'; raw: Record<string, never> } => {
      const order = events.length;
      return { order, time: { known: false }, source: { label: 'generated.jsonl', unit: 'stream-index', position: order }, origin: 'acp-stream', raw: {} };
    };
    rows.forEach((row, i) => {
      const rec = recordings[i] as Recording;
      const tool = { name: row.toolName, nameSource: 'acp-title' as const };
      const callOrder = events.length;
      events.push({
        ...next(),
        kind: 'tool_call',
        actor: 'agent',
        data: { toolCallId: row.toolCallId, tool, args: { path: row.path }, phase: 'start', status: 'in_progress', toolKind: null },
      });
      let requestOrder: number | null = null;
      if (rec.request) {
        requestOrder = events.length;
        events.push({
          ...next(),
          kind: 'permission_request',
          actor: 'agent',
          data: {
            interaction: 'tool_approval',
            askId: null,
            toolCallId: row.toolCallId,
            modelToolUseId: null,
            consentRound: null,
            question: null,
            tool,
            args: { path: row.path },
            options: [],
            gatesOrder: callOrder,
            resolved: rec.outcome !== null,
            trigger: null,
          },
        });
        if (rec.outcome !== null) {
          events.push({
            ...next(),
            kind: 'permission_outcome',
            actor: rec.outcome.decider === 'policy' ? 'policy' : 'user',
            data: {
              decision: rec.outcome.decision,
              selectedOption: null,
              optionKind: null,
              appliesTo: null,
              decider: rec.outcome.decider,
              deciderBasis: DECIDER_BASIS[rec.outcome.decider],
              requestOrder,
              gatesOrder: callOrder,
              askId: null,
              toolCallId: row.toolCallId,
              modelToolUseId: null,
              consentRound: null,
            },
          });
        }
      }
      if (rec.result !== 'none') {
        events.push({
          ...next(),
          kind: 'tool_result',
          actor: 'agent',
          data: { toolCallId: row.toolCallId, tool, args: null, success: rec.result === 'success' ? true : rec.result === 'failure' ? false : null, status: null },
        });
      }
    });
    return events;
  });
}

const VALID_RULES = [
  'rules:\n  - capability: fs_write\n    effect: ask\n',
  'rules:\n  - capability: fs_write\n    match: ["**"]\n    effect: allow\n  - capability: fs_write\n    match: [".gitignore"]\n    effect: ask\n',
  'rules:\n  - capability: fs_read\n    match: ["src/**"]\n    exclude: ["**/*.secret"]\n    effect: deny\n',
  'rules:\n  - capability: fs_write\n    match: ["docs/**"]\n    effect: evaluate\n',
];
const INVALID_RULES = [
  'rules:\n  - capability: fs_write\n    effect: maybe\n',
  'rules:\n  - effect: ask\n',
  'rules: [\n',
  'rules:\n  - capability: fs_write\n    match: [1, 2]\n    effect: ask\n',
];
const UNMODELLED = [
  'policies:\n  - name: x\nrules:\n  - capability: fs_write\n    effect: ask\n',
  'workspaceTrusted: true\nrules:\n  - capability: fs_write\n    effect: ask\n',
  'colour: blue\nrules:\n  - capability: web_fetch\n    effect: ask\n',
];
const HOSTILE = ['<img src=x onerror=alert(1)>', '"; DROP TABLE rules; --', '\u0000\u202e', '{{7*7}}', '`$(whoami)`', '\ufeffrules:'];

// Valid, partial, invalid and unmodelled content, and hostile strings. Never a path or a key of a real person.
export const arbCandidateText: fc.Arbitrary<string> = fc.oneof(
  fc.constant(''),
  fc.constantFrom(...VALID_RULES),
  fc.constantFrom(...VALID_RULES).chain((t) => fc.integer({ min: 0, max: t.length }).map((n) => t.slice(0, n))),
  fc.constantFrom(...INVALID_RULES),
  fc.constantFrom(...UNMODELLED),
  fc.tuple(fc.constantFrom(...VALID_RULES), fc.constantFrom(...INVALID_RULES.slice(0, 2))).map(([a, b]) => `${a}${b.replace(/^rules:\n/, '')}`),
  fc.constantFrom(...HOSTILE),
  fc.string({ maxLength: 60 }),
);

const arbRule: fc.Arbitrary<Rule> = fc.record({
  scope: fc.constantFrom('A', 'B'),
  capability: fc.constantFrom('fs_read', 'fs_write', 'execute_bash'),
  match: fc.option(fc.array(fc.constantFrom('**', '*.md', '.gitignore', 'src/**', 'docs/*.md'), { maxLength: 3 }), { nil: null }),
  exclude: fc.array(fc.constantFrom('**/*.secret', 'tmp/**'), { maxLength: 2 }),
  effect: fc.constantFrom(...RULE_EFFECTS),
  position: fc.record({ line: fc.integer({ min: 1, max: 50 }) }),
});

const arbInvalid: fc.Arbitrary<InvalidRule> = fc.record({ line: fc.integer({ min: 1, max: 50 }), reason: arbText });
const arbUnmodelled: fc.Arbitrary<UnmodelledItem> = fc.record({
  kind: fc.constantFrom('policies', 'workspace-trusted', 'unknown-key', 'capability', 'meta-capability'),
  line: fc.integer({ min: 1, max: 50 }),
  key: fc.option(fc.constantFrom('policies', 'colour', 'web_fetch'), { nil: null }),
  reason: arbText,
});

export const arbRuleSet: fc.Arbitrary<RuleSet> = fc.record({
  rules: fc.array(arbRule, { maxLength: 5 }),
  invalid: fc.array(arbInvalid, { maxLength: 2 }),
  unmodelled: fc.array(arbUnmodelled, { maxLength: 2 }),
});
