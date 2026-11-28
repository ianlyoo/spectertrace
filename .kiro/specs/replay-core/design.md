# Design: replay-core

Requirement numbers (for example 5.4) refer to `requirements.md`. Items marked **⏳ pending** depend on the Conformance table and are not decided here. Items marked **Δ** are changes to the requirements. All were accepted on review and are applied to `requirements.md` (section 13).

## 1. Principles

1. **Pure core.** Every exported function maps arguments to a result. No clock, randomness, I/O, global state, locale-dependent comparison or `Map`/`Set` iteration order that depends on insertion luck. Strings are compared by UTF-16 code units, never by `localeCompare`.
2. **Parse at the boundary, never throw.** Text and YAML enter through adapters and the parser, which return values plus rejections. Inside core, data is already typed.
3. **One record, one outcome.** Every non-empty input line becomes exactly one Event or exactly one rejected record. Nothing is merged and nothing is dropped. This makes 9.5 a partition property.
4. **No guessing.** Anything the data does not say becomes `unknown`, `unrecognized` or `cannot-assess` with a reason.
5. **Behaviour that must match Kiro is data, not code.** Glob dialect, defaults and the tool table sit in a `ConformanceProfile` whose every value cites Conformance rows (section 8).

## 2. What the two sample files showed

I read two files outside the repo (sample A: a session JSONL written by the Kiro IDE; sample B: the ACP stream of one headless turn). Nothing from them is copied into the repo. Only record shapes are described below. Several differ from the assumptions in the requirements.

### 2.1 Sample A: session JSONL

- Envelope is `{ id, timestamp, payload }`. The record type is `payload.type`, not a top-level field. Timestamps are ISO-8601 UTC with milliseconds on every record.
- Record types seen: `user`, `assistant`, `tool_call`, `tool_result`, `pending_interaction`, `interaction_resolved`, `usage_summary`, and also `session_metadata` (the most frequent), `session_start`, `session_event`, `turn_start`, `turn_end`, `sub_agent_start`, `sub_agent_complete`, `agent_note`. The requirements name only the first seven.
- `assistant` carries `operationType`: `Reasoning` or `Say`.
- `tool_call` has `toolName` and `args` (examples: `read_file` with `path`; `execute_bash` with `command`; `grep_search` with `query` and `includePattern`). `tool_result` has `status`, `success`, `kind` and `actionType` (a third name for the same tool, for example `run_command`).
- `pending_interaction` has `interactionType` (`tool_approval` or `user_input`), `toolCallId`, `question`, `options[]` and `consentRound`. Option ids seen: `accept`, `always-accept`, `reject`, `always-reject`, with option kinds `allow_once`, `allow_always`, `reject_once`, `reject_always`. In `_meta.kiro`: `askId`, `askKind` (`tool_call_approval`, `question`, `turn_approval`), and for tool approvals a `consent` block with `capability`, `resource`, `askType`, `scopes`, and, when a rule caused the ask, `matchedRule`, `scope`, `source`.
- `interaction_resolved` has `outcome` (`selected` or `answered`), `selectedOption`, and `_meta.kiro.consentOutcome` (`scope`, `applied`).
- **The ids do not always match.** For shell approvals the `pending_interaction.toolCallId` is the tool call id with a `run_command_` prefix, and the real tool call id is in `modelToolUseId`. For `turn_approval` and `question` interactions there is no tool call at all.
- Order varies. The `pending_interaction` can come before or after its `tool_call`, so linking needs a second pass.
- No hook records appear in sample A.

### 2.2 Sample B: ACP stream

- Lines are `{ type, data }`. `runStarted` has `payloadSchema`, `acpProtocolVersion`, `engine`. `runFinished` has `sessionId`, `status`, `stopReason`, `finalText`, `finalTextTruncated`. Everything else is `sessionUpdate` with `data.update.sessionUpdate`.
- Seven of 421 lines are not JSON. They are log lines that start with a bracketed level such as `[INFO]`, mixed into the stream. 343 of the 412 updates are `agent_message_chunk` or `agent_thought_chunk` text fragments.
- Update types seen: `agent_message_chunk`, `agent_thought_chunk`, `tool_call`, `tool_call_update`, `session_info_update`, `available_commands_update`, `config_option_update`.
- **A tool call has no tool name field.** It has `title` (for example a human title for the shell tool), `kind` (ACP kind, sometimes absent), `rawInput`, `rawOutput`, and `_meta.kiro.toolOrigin`. A call produces several records: one `tool_call`, then `tool_call_update` records with status `in_progress` and finally `completed` or `failed`. `rawInput` can be partial in early records.
- **Permission requests, outcomes, hook firings and turn boundaries arrive inside `session_info_update`**, discriminated by `update._meta.kiro.kind`: `pending_interaction`, `interaction_resolved`, `hook_update`, `turn_start`, `turn_end`, `turn_completion`, `session_usage`, `context_usage`, plus `focus_update`, `steering_inclusion`, `user_message_id_assigned`. The `pending_interaction` and `interaction_resolved` payloads have the same fields as sample A, with the extra metadata one level down.
- `hook_update` has `hook: { hookId, operationId, name, status, actionType }`. `hookId` is an absolute path.
- Per-record timestamps do not exist. Only `turn_start` and `turn_end` carry one.
- The stream has no user prompt text and no field that says who answered an approval. In this run every approval was resolved `selected` / `accept`, so the shape of a headless denial is not yet seen. **⏳ pending** (the Conformance recording should include one).
- `consent.resource` is workspace-relative for a file write. `consent.matchedRule` shows built-in protected-path rules (scope `kiro`) whose patterns include trailing-slash directory forms and spelling variants. This is evidence for the pending glob and path decisions (P3), not a decision.
- The absolute workspace root appears in `consent.workspaceRoot`, in `hookId`, and elsewhere. It sits under a mounted-volume path, not a home directory.

### 2.4 Observation list: records seen in Kiro IDE (added after task 45)

| Id | Kiro | Seen | Record | Effect on the design |
|---|---|---|---|---|
| OBS-IDE-001 | IDE 1.5.11 | 2026-11-29 | A task that ran as a sub-agent wrote its records to `sub-executions/<sub-execution id>.jsonl` next to the session, in the line shape of `messages.jsonl` (`{ id, timestamp, payload }`). | The session adapter reads such a file as it is (2.16). Nothing in the front end changes. |
| OBS-IDE-002 | IDE 1.5.11 | 2026-11-29 | One line `payload.type = ContextualHookInvoked` with `hookId`, `operationId`, `name`, `hookActionType` (`askAgent`), `status` (`completed`), `executionId`, `turnId`, `subExecutionId`. `hookId` is an absolute path to the hook file, then `#hook-0`. The line came 101 ms after the `tool_call` `fs_write` that created the file the hook watches, and the agent's next message said the hook fired. | `hook_run` Event (5.3, 2.15). In the IDE an agent-action hook on a file trigger is delivered into the running agent's context, not run on its own, so this line is the only record of it. |
| OBS-IDE-003 | IDE 1.5.11 | 2026-11-29 | Counts of payload types in one run. Session file: user 1, turn_start 1, steering_inclusion 1, tool_call 4, tool_result 4, session_metadata 26, assistant 4, sub_agent_start 1, pending_interaction 3, interaction_resolved 3, sub_agent_complete 1, usage_summary 1, session_event 1, turn_end 1. Sub-execution file: steering_inclusion 1, assistant 31, tool_call 42, tool_result 42, ContextualHookInvoked 1. | Record types `steering_inclusion`, `sub_agent_start`, `sub_agent_complete` and `session_event` are not mapped (5.3). |

These are observations of record shape. No real file is in the repository; the fixture for them is synthetic (`session-hook.jsonl`).

### 2.3 Consequences

| Finding | Effect on the design |
|---|---|
| Record type is `payload.type`; more types than seven | Mapping table keyed by record type (5.3). Unknown types stay `unrecognized` (2.7). Proposed: map `turn_start`, `turn_end` and `session_metadata`/`usage_summary` to existing kinds (Δ3). |
| ACP has no tool name | The ACP adapter records the `title` as the tool name and tags the name's source. The Tool table is keyed by source and name (5.6). |
| Approvals and hooks are inside `session_info_update` | The ACP front end re-labels them so both adapters share one mapper (5.2). |
| No decider field anywhere | `decider` can be `unknown` (Δ1). |
| `user_input` / `turn_approval` have no tool call | Kept as permission requests with no gated call (Δ2). |
| Text chunks dominate the ACP stream | One Event per record (principle 3). Merging is a display concern (Δ7). |
| Non-JSON log lines in stdout | Rejected with class `diagnostic` (5.1). |
| Workspace paths live under `/Volumes/...` | Sanitizer needs a root-aware path category (Δ6). `scripts/scan.mjs` does not flag these paths either (section 12). |

## 3. Architecture

### 3.1 Package layout

```
packages/core/
  package.json            name @spectertrace/core, "type": "module", exports "." -> dist
  tsconfig.json           strict, lib ES2022 only, "types": [] (no Node or DOM globals)
  tsconfig.test.json      adds node types for tests and fixture loading
  src/
    index.ts              the single public entry (10.1)
    contract/             event.ts  source.ts  time.ts  json.ts  validate.ts
    adapters/             lines.ts  normalize.ts  map.ts  link.ts  session-jsonl.ts  acp-stream.ts
    reducer/              timeline.ts  trail.ts  chunks.ts
    permissions/          rules.ts  parse.ts  glob.ts  path.ts  tools.ts  requests.ts  profile.ts  evaluate.ts
    sanitize/             patterns.ts  sanitize.ts
    diverge/              diverge.ts
    compare/              words.ts  recorded.ts  report.ts   (section 16)
  conformance/
    table.json            rows recorded from Kiro (section 8)
    evidence/             sanitized evidence files cited by rows
  fixtures/               synthetic and sanitized sessions, streams, rule files (section 11.3)
  test/
    support/              arbitraries, builders, fixture loaders (section 11.1)
    regressions/          one file per shrunk counterexample (9.11)
    *.test.ts, *.prop.test.ts
  tools/
    sanitize-file.mjs     maintainer CLI; does I/O, is not exported
    compare.mjs           developer CLI (section 16); does I/O, is not exported
```

- `"types": []` and `lib: ["ES2022"]` make `process`, `Buffer`, `fs`, `window` and `document` compile errors in `src/`. This enforces 10.4 at build time.
- `npm run build` runs `tsc` and emits `dist/` (ESM and `.d.ts`). The apps import `dist` through the package name. Vitest imports `src` directly.
- A purity test (section 11.4) scans `src/` for `Date.now`, `new Date(` with no argument, `Math.random`, `performance`, `fetch`, `node:` imports and `localeCompare`.

### 3.2 Public entry (10.1)

```ts
// packages/core/src/index.ts
export type { Event, EventKind, Actor, Time, SourcePointer, PermissionDecision, /* kind-specific data types */ } from './contract/event.js';
export { validateEvents } from './contract/validate.js';
export type { Violation } from './contract/validate.js';

export { parseSessionJsonl } from './adapters/session-jsonl.js';
export { parseAcpStream } from './adapters/acp-stream.js';
export type { ParseResult, AcpParseResult, Rejected, Warning } from './adapters/lines.js';

export { createTimeline, reduceTimeline } from './reducer/timeline.js';
export type { TimelineState, TimelineAction, TrailEntry } from './reducer/timeline.js';
export { coalesceChunks } from './reducer/chunks.js';                       // 4.10, 4.11, 10.1
export type { DisplayItem } from './reducer/chunks.js';                    // 10.7

export { lineAt, detectFormat } from './adapters/source.js';               // 10.5, 10.6 (section 5.6)
export type { Format } from './adapters/source.js';
export { loadLog } from './adapters/load.js';                              // 10.11 (section 5.7)
export { bundledSamples, loadSampleText } from './samples/index.js';          // 10.12 to 10.17 (section 5.8)
export type { BundledSample, SampleMoment } from './samples/index.js';
export type { LoadedLog, LoadFormat } from './adapters/load.js';
// DeciderBasis (10.8) is exported with the other contract types, from './contract/event.js'.

export { parsePermissions, formatRules, evaluate, ruleKey, sameRuleSet } from './permissions/index.js';   // formatRules: 5.23
export { conformanceInfo, lookupCheckedShape } from './permissions/index.js';          // 5.21, 5.22, 10.9 (section 7.7)
export type { Rule, RuleSet, Request, Mode, Effect, VerdictEffect, Verdict, CannotAssessCode, RuleRef,
              InvalidRule, UnmodelledItem, PermissionsParse, ParseError,
              RuleShape, PatternFeature, ShapeLookup, ConformanceInfo /* ... */ } from './permissions/index.js';

export { sanitize } from './sanitize/sanitize.js';
export type { SanitizeReport, SanitizeOptions } from './sanitize/sanitize.js';

export { diverge } from './diverge/diverge.js';
export type { DivergenceResult, DivergenceRow } from './diverge/diverge.js';

export { compareRun, requestWords, verdictWords } from './compare/report.js';    // 14.2, 14.3 (section 16)
export { refusalReason } from './permissions/evaluate.js';                       // 14.9
export type { CompareInput, CompareReport, CompareRow, CompareSummary, PointReason } from './compare/report.js';
```

Nothing else is exported. `ConformanceProfile`, the Tool table, the glob matcher and the arbitraries are private and are imported by tests through relative paths. `coalesceChunks` (Δ7), `lineAt`, `detectFormat`, `DisplayItem` and `DeciderBasis` are in the list because both apps need them: the Autopsy spec found that each app would otherwise copy them (requirements 4.10, 4.11, 10.5 to 10.8). `ruleKey`, `sameRuleSet`, `conformanceInfo` and `lookupCheckedShape` are in it because the Wards spec found the same (requirements 5.21, 5.22, 10.9). The profile itself is not exported, only the view of it in 7.7.

## 4. Log contract (Requirement 1)

### 4.1 Types

```ts
type Actor = 'user' | 'agent' | 'hook' | 'policy';        // 1.2; Δ1 adds 'unknown' for unrecognized events only
type EventKind =                                         // 1.3
  | 'prompt' | 'message' | 'tool_call' | 'tool_result'
  | 'permission_request' | 'permission_outcome'
  | 'hook_run' | 'usage' | 'turn_boundary' | 'unrecognized';

type Time = { known: true; epochMs: number } | { known: false };            // 1.5

type SourcePointer =                                                         // 1.7
  | { label: string; unit: 'line'; position: number }          // session file, 1-based line
  | { label: string; unit: 'stream-index'; position: number }; // ACP stream, 0-based line index

interface EventBase {
  order: number;               // 1.4: unique, strictly increasing, 0-based; adapters emit 0,1,2,...
  actor: Actor;
  kind: EventKind;
  time: Time;
  source: SourcePointer;
  origin: 'session-jsonl' | 'acp-stream';
  raw: JsonObject;             // the parsed source record, unchanged; drives the "source record" drawer
}

type Event =
  | (EventBase & { kind: 'prompt';  data: { text: string } })
  | (EventBase & { kind: 'message'; data: { text: string; channel: 'say' | 'reasoning'; partial: boolean; turnId: string | null } })
  | (EventBase & { kind: 'tool_call'; data: ToolCallData })
  | (EventBase & { kind: 'tool_result'; data: ToolResultData })
  | (EventBase & { kind: 'permission_request'; data: PermissionRequestData })
  | (EventBase & { kind: 'permission_outcome'; data: PermissionOutcomeData })
  | (EventBase & { kind: 'hook_run'; data: HookRunData })
  | (EventBase & { kind: 'usage'; data: { category: 'turn' | 'credits' | 'context' | 'session'; values: JsonObject } })
  | (EventBase & { kind: 'turn_boundary'; data: TurnBoundaryData })
  | (EventBase & { kind: 'unrecognized'; data: { recordType: string } });
```

```ts
// The same tool has a different name in each place Kiro writes it. The source says which one this is.
type ToolNameSource =
  | 'ide-tool-name'      // session file, tool_call.toolName, e.g. execute_bash
  | 'ide-action-type'    // session file, tool_result.actionType, e.g. run_command
  | 'ide-tool-id'        // permission request metadata, toolId, e.g. run_command
  | 'acp-title';         // ACP stream, tool_call.title
interface ToolRef { name: string; nameSource: ToolNameSource }

interface ToolCallData {                                  // 1.6
  toolCallId: string | null;
  tool: ToolRef | null;
  args: JsonObject | null;                                 // as recorded, never rewritten
  phase: 'start' | 'progress';                             // ACP sends several records per call
  status: string | null;
  toolKind: string | null;                                 // ACP kind, kept verbatim
}
interface ToolResultData {                                // 1.6: tool and args as recorded, null when the record has none
  toolCallId: string | null;
  tool: ToolRef | null;                                    // session file: from actionType; ACP: from the title
  args: JsonObject | null;                                 // ACP: rawInput; session file: null
  success: boolean | null;
  status: string | null;
}

interface PermissionRequestData {                          // 2.3, 2.5
  interaction: 'tool_approval' | 'user_input' | 'turn_approval' | 'other';
  askId: string | null;
  toolCallId: string | null;
  modelToolUseId: string | null;
  consentRound: number | null;
  question: string | null;
  tool: ToolRef | null;                                    // 1.6: from the metadata toolId (source 'ide-tool-id')
  args: JsonObject | null;                                 // 1.6: { command } when the metadata gives a command, else null
  options: { optionId: string; name: string | null; kind: string | null }[];   // questions: optionId is the option title
  gatesOrder: number | null;                               // order of the tool_call Event it gates (Δ2: null for user_input)
  resolved: boolean;                                       // 2.5
  trigger: {                                               // why Kiro asked, as recorded; not used by the evaluator (8.8)
    capability: string | null; resource: string | null; askType: string | null;
    scope: string | null; source: string | null; matchedRule: JsonObject | null;
    workspaceRoot: string | null;                          // the run's root, from the consent block; the source of Request.workspaceRoot (5.18, 7.6)
  } | null;
}

// Why an outcome's decider has its value (1.11, 3.11, 10.8). One code per rule of 5.5 step 6; a code is added only
// together with the rule that produces it.
type DeciderBasis =
  | 'ide-option-selected'     // session file: an option was selected or a question answered (2.14)
  | 'no-selection-recorded'   // session file: the record shows no selection, so nobody is named
  | 'acp-no-decider-field';   // ACP stream: no field shows who answered (3.11)
// Task 39 adds 'acp-cancelled-no-responder' (3.16), together with the decision value 'cancelled' below.

interface PermissionOutcomeData {                          // 1.8, 2.4
  decision: 'accept' | 'reject' | 'answered' | 'unknown';   // task 39 adds 'cancelled' (3.16)
  selectedOption: string | null;
  optionKind: string | null;                               // taken from the paired request's options
  appliesTo: string | null;                                // consentOutcome.scope: 'invocation', 'session', ...
  decider: 'user' | 'policy' | 'unknown';                  // Δ1
  deciderBasis: DeciderBasis;                              // short code saying why (10.8)
  requestOrder: number | null;
  gatesOrder: number | null;
  // The keys the record gives for finding its request, as recorded. Linking pairs on them (5.5). They are in the
  // contract so that the link pass reads Events only, and not the raw records of one format.
  askId: string | null;
  toolCallId: string | null;
  modelToolUseId: string | null;
  consentRound: number | null;
}

interface HookRunData { hookName: string | null; status: string | null; actionType: string | null; hookId: string | null; operationId: string | null }
interface TurnBoundaryData {
  boundary: 'session_start' | 'turn_start' | 'turn_end' | 'run_start' | 'run_end' | 'run_error';
  stopReason: string | null; status: string | null; error: string | null;
  executionId: string | null; turnId: string | null;
}
```

`JsonObject` and `JsonValue` are plain JSON types. An Event contains no `undefined`, `NaN`, `Date`, function or class instance, so `JSON.parse(JSON.stringify(e))` deep-equals `e` (1.10). Optional values are `null`, not missing.

### 4.2 Actor rules

| Kind | Actor |
|---|---|
| `prompt` | `user` |
| `message`, `tool_call`, `tool_result`, `usage`, `turn_boundary` | `agent` |
| `permission_request` | `policy` (Kiro's permission system raised it) |
| `permission_outcome` | `user` when `decider = 'user'`, otherwise `policy` |
| `hook_run` | `hook` |
| `unrecognized` | `agent`, or `unknown` if Δ1 is approved |

`actor` says which subsystem produced the record. The precise answer to "who decided" is `decider` plus `deciderBasis`, so the app never has to read the actor as a claim about the decision.

### 4.3 Time

IDE timestamps must match `^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,9})?Z$`. They are converted with `Date.UTC` after range checks (month 1-12, day within the month, hour < 24, and so on). Anything else becomes `{ known: false }` and a warning. `Date.parse` is not used because it is lenient and implementation-defined. ACP records get a known time only from `turn_start` / `turn_end` metadata.

### 4.4 Validator (1.9)

`validateEvents(events: readonly unknown[]): Violation[]` with `Violation = { order: number | null; field: string; code: string; message: string }`. It never throws and accepts any input, so it also checks hostile data. Checks:

- Shape: every field has the type above, `kind` and `actor` are in their sets, `raw` is a JSON object.
- `order` is a safe integer, unique and strictly increasing. The validator does not require the first order to be 0. Adapter output is always 0..n-1 with no gaps, and the adapter tests assert that. `createTimeline` (6.1) puts the cursor at index 0, so it does not need order 0 either.
- `source.position` is an integer, at least 1 for `line` and at least 0 for `stream-index`, and positions increase with `order` within one `label`.
- `time.epochMs` is finite.
- Links: `gatesOrder`, `requestOrder` refer to an existing Event of the right kind, and the request an outcome answers comes before it. A resolved request's outcome points back to it.
- JSON purity: no `undefined`, `NaN`, `Infinity`, non-plain objects. Depth is capped at 64 (iterative walk, no recursion).

## 5. Adapters (Requirements 2 and 3)

### 5.1 Shared line reader

`readLines(text, label, unit)` is used by both adapters.

1. Remove one leading BOM. Split on `\n`; remove one trailing `\r` from each line. If the text ended with a newline the last empty segment is not a line.
2. Number lines by physical position (blank lines count). JSONL: 1-based `line`. ACP: 0-based `stream-index`.
3. Classify each line. Exactly one of:
   - `blank` (empty, or only characters that JavaScript's `trim` removes) → rejected, reason `blank-line` (2.8).
   - longer than 4 MiB (UTF-16 units) → rejected `line-too-long`, never parsed.
   - not JSON → rejected `invalid-json`. If it is the last line and the text did not end with a newline, the reason is `truncated-final-line` (2.11). In the ACP adapter, a line starting with `[INFO]`, `[WARN]`, `[ERROR]`, `[DEBUG]` or `[TRACE]` gets class `diagnostic`.
   - JSON but not a plain object → rejected `not-object`.
   - nesting deeper than 64 → rejected `too-deep` (guards the recursive code downstream and keeps 2.9 / 3.12 true). The root object is level 1, which is the depth the validator accepts for `raw`.
   - a number that is not finite (`1e999` parses to Infinity) → rejected `number-out-of-range`. Such a record could not survive serialization (1.10).
   - negative zero is read as 0, in place. `JSON.stringify` writes `-0` as `0`, so keeping the sign would break the round trip, and the sign carries no meaning in these records.
   - otherwise a `JsonObject` goes to the front end.

`JSON.parse` runs inside `try/catch`. Rejected records keep `{ source, reason, class, excerpt }` where `excerpt` is the first 200 characters. The result also holds `recordsRead` (the number of lines classified) and the invariant `events.length + rejected.length === recordsRead` (I1), which the property in 9.5 checks.

### 5.2 One mapper, two front ends

Both adapters turn a parsed line into a `NormalizedRecord` and call the same `mapRecord`.

```ts
interface NormalizedRecord {
  recordType: string;          // 'user' | 'assistant' | 'tool_call' | ... (the IDE vocabulary)
  fields: JsonObject;          // the payload in IDE shape
  timestamp: string | null;
  partial: boolean;            // ACP chunks
  toolNameSource: ToolNameSource | null;   // where fields.toolName came from; null = the IDE toolName field
  origin: 'session-jsonl' | 'acp-stream';  // some facts depend on the format, e.g. only the session file shows who answered
  phase: 'start' | 'progress'; // ACP sends several records per tool call
  sourceType?: string;         // the record's own type name (e.g. 'agent_message_chunk'), used if it is kept as unrecognized
}
type FrontEnd = (line: JsonObject) => NormalizedRecord | Reject;
```

Adding a record type is one table row in `map.ts`, not new control flow. Pairing and linking (5.5) is a separate pass over the mapped Events.

### 5.3 Session JSONL mapping (2.1 to 2.11)

Front end: `payload` must be an object with a string `type`, otherwise rejected `bad-envelope`. `timestamp` comes from the envelope. Only the IDE-written envelope is verified; an envelope from other Kiro versions is unverified and would be rejected as `bad-envelope`, never guessed.

| `payload.type` | Kind | Notes |
|---|---|---|
| `user` | `prompt` | `text` from `content` |
| `assistant` | `message` | `channel` from `operationType` (`Reasoning` → `reasoning`, `Say` → `say`); other values → `say` plus a warning |
| `tool_call` | `tool_call` | `tool.name = toolName`, source `ide-tool-name`; `args`; `phase: 'start'` |
| `tool_result` | `tool_result` | `success`, `status`; `tool` from `actionType` (source `ide-action-type`), `args` null |
| `pending_interaction` | `permission_request` | `tool` from metadata `toolId` (`ide-tool-id`); `args = { command }` when the metadata has `command`; `trigger` from the `consent` block; links are set in 5.5 |
| `interaction_resolved` | `permission_outcome` | decision from the option id, decider from the record (5.5 steps 5 and 6); links are set in 5.5 |
| `usage_summary` | `usage` (`turn`) | |
| `session_metadata` | `usage` (`credits` / `context` by `key`) | Δ3 |
| `turn_start`, `turn_end`, `session_start` | `turn_boundary` | Δ3 (`session_start` keeps its large `content` only in `raw`) |
| `ContextualHookInvoked` | `hook_run` (actor `hook`) | `hookName` from `name`, `status`, `actionType` from `hookActionType`, `operationId`; `hookId` cut after the last `/.kiro/hooks/` (2.15) |
| everything else (`session_event`, `sub_agent_start`, `sub_agent_complete`, `steering_inclusion`, `agent_note`, unknown) | `unrecognized` | `recordType` kept; `raw` kept (2.7) |

**Contextual hook records and sub-executions (task 47; 2.15, 2.16).**

- **Mapper.** One row in `SESSION_MAPPERS`, `ContextualHookInvoked`, reads the payload fields as own properties, each through the string reader, so a missing or wrong-typed field is null as in the other mappers. It is a hook run whatever the fields hold, so there is no malformed case and no warning. The ACP table spreads the session table but its front end only produces types it lists, so the row is not reachable from an ACP stream.
- **`hookId`.** The part after the last `/.kiro/hooks/`, for example `new-adapter-contract.json#hook-0`. A value without that marker (a different layout, a Windows path with backslashes, or no string) gives null, because Core cannot tell that such a value holds no absolute path, and the field must not. The whole record, with the original `hookId`, is still in `raw` (2.7), as it is for every record; the sanitizer, not the adapter, is what removes paths from a real file. The ACP `hook_update` mapping keeps its `hookId` as written (see 2.2); this task leaves it alone.
- **Sub-execution files.** Detection by content already holds: a sub-execution line has a `payload` with a string `type`, so `detectFormat` says `session-jsonl`. `parseSessionJsonl` and `loadLog` need no change. The two files of a run are two logs. Core does not join them: the sub-execution file's lines carry `executionId`, `turnId` and `subExecutionId` in their payloads, but there is no field in the Event that would hold them, and the apps open one file at a time.
- **`sub_agent_start` and `sub_agent_complete` stay `unrecognized`.** Decided for task 47. The existing kinds do not fit honestly. `tool_call` and `tool_result`: the session already holds the call of the sub-agent tool and its result as their own records (the observed run has 4 and 4, and `sub_agent_start` carries the tool name `invoke_sub_agent` and its arguments), so a second `tool_call` Event for the same action would show one call twice and would give Wards a second Request. `turn_boundary`: its boundaries are turns, sessions and runs of the log being read, and a sub-agent's turn is in another file; a boundary here would put a turn start in the timeline that has no turn in this log. `message` or `hook_run`: they are not messages or hooks. A new kind would need a requirement, and none asks for it. The records stay in the timeline as `unrecognized` Events with their record type and `raw`, so nothing is hidden. If Autopsy needs to show the link to the sub-execution file, that is a new requirement (a kind or a field for a sub-execution id), not this task.

Δ3 was accepted, so the table above is the mapping. `usage` events keep the record's fields as `values`, without `type`. `session_metadata` has category `credits` for key `creditSplit`, `context` for `contextUsage`, and `session` for any other key.

**Rules found while building the mapper (task 7).**

- **Lookups.** Record types and field names are looked up as own properties (a `Map` for the mapping table). A record type named `constructor` or `__proto__` is an ordinary unknown type.
- **Known type, unusable field.** A `user` or `assistant` record whose `content` is not a string becomes an `unrecognized` Event (with the record type) plus a warning `malformed-record`. It is not turned into an empty prompt. The other mapped types have no required field: what the record does not give is `null`.
- **Options.** A tool approval option has `optionId`, `name`, `kind`. A question option has only `title` (and the answer repeats it), so `title` is used as `optionId` and `name`. An option with neither is left out with a warning `malformed-option`; the record keeps it in `raw`.
- **Interaction kind.** `askKind` decides first (`tool_call_approval`, `turn_approval`, `question`). `interactionType` is used only when `askKind` is absent. A turn approval has the `interactionType` `tool_approval` in the session file, so `interactionType` alone would mislabel it.
- **Timestamps.** A string that is not a strict UTC time gives an unknown time and the warning `bad-timestamp`. A missing or non-string timestamp gives an unknown time and no warning.
- **Decider.** It is read from the outcome record alone (5.5 step 6), so the mapper sets it and the link pass does not.

### 5.4 ACP mapping (3.1 to 3.12)

Front end per `type`:

| Line | Result |
|---|---|
| `runStarted`, `payloadSchema === 'acp'` | `turn_boundary` `run_start` (3.2) |
| `runStarted`, other schema | The line and all following records of that run are rejected `unsupported-schema` (class `unsupported`); the result has `unsupportedSchema: { found, source }` for the first such run (3.3). `found` is a string `payloadSchema` as written, any other value as its JSON text cut at 100 characters, and `null` when the field is missing. A run ends at `runFinished` / `runError` (rejected with it) or the end of input. A `runStarted` always begins a new run and is judged on its own schema, so a supported run after an unsupported one is read. Blank and diagnostic lines inside the run keep their own reasons. |
| `sessionUpdate` | by `update.sessionUpdate`, below |
| `runFinished` | `turn_boundary` `run_end`, status `finished` (3.6) |
| `runError` | `turn_boundary` `run_error` with the recorded error, status `error` (3.7). **⏳ pending**: no `runError` sample yet. The whole record is in `raw`, and the error text is taken only from `data.error` (a string), `data.error.message`, or `data.message`, in that order, and is `null` otherwise. These keys are an assumption until task 39. |
| other `type` | `unrecognized` |

`update.sessionUpdate`:

| Update | Normalized as | Kind |
|---|---|---|
| `agent_message_chunk` | `assistant`, `Say`, `partial` | `message` |
| `agent_thought_chunk` | `assistant`, `Reasoning`, `partial` | `message` |
| `tool_call` | `tool_call`, name from `title` (source `acp-title`), `args = rawInput`, `phase: 'start'` | `tool_call` |
| `tool_call_update`, status `completed` or `failed` | `tool_result`, `success = (status === 'completed')` | `tool_result` |
| `tool_call_update`, any other status | `tool_call`, `phase: 'progress'` | `tool_call` |
| `session_info_update`, `_meta.kiro.kind = pending_interaction` | `pending_interaction` | `permission_request` |
| … `interaction_resolved` | `interaction_resolved` | `permission_outcome` |
| … `hook_update` | hook run | `hook_run` |
| … `turn_start`, `turn_end` | `turn_start`, `turn_end` | `turn_boundary` |
| … `turn_completion`, `session_usage`, `context_usage` | usage | `usage` (Δ3) |
| other `session_info_update` kinds, `available_commands_update`, `config_option_update`, unknown | `unrecognized` with `recordType` = the update type, or `'session_info_update/<kind>'` (just `'session_info_update'` when there is no kind) | `unrecognized` |

For `session_info_update` the front end passes `update._meta.kiro` as `fields` (this equals the IDE payload, including its own `_meta.kiro` block), so `mapRecord` is identical for both formats. Only these kinds go to the mapper: `pending_interaction`, `interaction_resolved`, `hook_update`, `turn_start`, `turn_end`, `turn_completion`, `session_usage`, `context_usage`. Any other kind is unrecognized without a table lookup, so a kind named `user` or `tool_call` is not read as a prompt or a tool call. Only `turn_start` and `turn_end` take a time, from `timestamp` in the block.

**Chunks and tool calls.** A chunk's text is `update.content.text`; a chunk without a text string is kept as unrecognized (named by its update type) with the warning `malformed-record`. A tool call's name is its `title` (source `acp-title`) and its arguments are `rawInput`. A `tool_call_update` with status `completed` or `failed` is a `tool_result` (`success` only for `completed`); with any other status it is a `tool_call` in the `progress` phase. A progress record has no title, so its `tool` is `null`; the tool table lookup (7.6) uses the group's start record for the name. `hook_update` is a `hook_run` read from the block's `hook` object. `turn_completion`, `session_usage` and `context_usage` are `usage` Events with category `turn`, `session` and `context`, keeping the block's fields as `values` (including `kind`). `unrecognized` events for known-but-uninteresting updates (focus, steering, available commands) are labelled by `recordType` so an app can hide them without losing them.

**Run status (3.1, 3.8).** The status follows the supported runs only: a supported `runStarted` sets `incomplete`, `runFinished` sets `finished`, `runError` sets `error`, and the last of these wins. A stream with no supported run, or whose last supported run has no end record, is `incomplete`. Events read before the end are kept. Unsupported runs do not change it.

**Mapper tables.** The ACP adapter uses `ACP_MAPPERS`, which is the session table (5.3) plus the ACP-only types `run_start`, `run_end` and `run_error`. The session adapter uses the session table alone, so a session file with a record named `run_start` is an unknown type. A top-level ACP `type` the adapter does not know never goes through a table: it is an `unrecognized` Event with that type as `recordType`, so a stream record named `user` is not read as a prompt. A record with no string `type` is rejected as `bad-envelope`.

**Prompts.** The sample stream has no user prompt update, so the ACP adapter emits no `prompt` Event today. If a `user_message_chunk` update appears in another sample it becomes `prompt`; until then it would be `unrecognized`.

**Headless attribution (3.11, open point 6).** The stream has no decider field. Outcomes from this adapter get `decider: 'unknown'`, `deciderBasis: 'acp-no-decider-field'` and the actor `policy`. The mapper does this, from `NormalizedRecord.origin`, so the session file's rule (the user, when an option was selected) cannot leak into the ACP stream. If the Conformance recording shows a distinct headless-denial shape, the adapter marks that shape `policy` and cites the row. **⏳ pending**

### 5.4a One tool call, one Event (2.17, 2.18)

**What `kiro-cli` writes for one call** (design 2.2 and the fixtures `acp-tools.jsonl`, `acp-approvals.jsonl` and the Incident): a `tool_call` update with the `title` and a `rawInput` that is `{}` or partial; zero or more `tool_call_update` records with status `in_progress` and a fuller `rawInput`, which carry no `title`; and a last `tool_call_update` with status `completed` or `failed`, which carries the `title`, the final `rawInput`, `rawOutput` and `content`. All have one `toolCallId`. Before this section each of the first two kinds became a `tool_call` Event (the update with `tool: null`), so the timeline showed two cards for one call and the Moment, which is the first record, had empty arguments.

**The pass.** `foldToolCalls(events)` runs in `parseAcpStream` and `parseSessionJsonl` after the mapping and before `link`. It is a pure function. It groups `tool_call` Events by non-null `toolCallId`; the first Event of a group is the host; each later Event is folded into it by the rules of 2.17 and removed; the remaining Events are renumbered 0..n-1 and keep their Source pointers. `ToolCallData` gains `updates: ToolCallUpdate[]` with `ToolCallUpdate = { source: SourcePointer; raw: JsonObject; phase: 'start' | 'progress'; status: string | null }`, which the validator checks (`missing-field` for a log written before the change). `link` runs on the folded Events, so a request gates the one call. `extractRequests` already takes the name from the first Event with a `tool` and the arguments from the last non-empty ones, so the five requests of the Incident and their divergence point do not change.

**Moment.** The Moment's Source pointer is that of the call's first record, which the folded Event keeps, so `momentEvent` and the Wards caption still agree with no change to the sample declaration. A test checks it against the Events that `loadLog` returns.

### 5.5 Linking permission requests, outcomes and tool calls

A pure post-pass `link(events)` that returns new Events (inputs are not mutated).

1. Index `tool_call` Events by `toolCallId` (first `start` Event wins) and by `toolCallId` of any phase as fallback.
2. **Request → tool call** (`gatesOrder`), for `interaction = 'tool_approval'` only:
   1. an exact `toolCallId` match;
   2. else `modelToolUseId` equal to a tool call's `toolCallId`;
   3. else `gatesOrder = null` and a warning `request-without-tool-call` naming the source pointer.
   `user_input`, `turn_approval` and `other` interactions are never linked and give no warning (Δ2). `interaction` comes from `askKind` first and `interactionType` only when `askKind` is absent (5.3).
3. **Outcome → request.** The key, strongest first: `askId` (both sides), else `(toolCallId, consentRound)`, else `toolCallId`. The request is the earliest not-yet-paired request with that key and a lower `order`. Each request pairs with at most one outcome. A request that provably belongs to another ask is never a candidate: one with a different `askId`, or (for the last key) a different `consentRound`. Without that rule a second round of approval for one tool call would pair with the first round.
4. An outcome with no match keeps `requestOrder = null`, `gatesOrder = null`, `optionKind = null` (it copies nothing it cannot prove) and adds warning `outcome-without-request` (2.6). An outcome whose request is a tool approval with no tool call has `gatesOrder = null` and adds warning `outcome-without-tool-call` at its own source, because 2.6 asks for a warning that names the outcome. A request with no outcome stays `resolved: false` (2.5), with no warning.
   The pass computes every link from the recorded keys alone and ignores links already on the Events, so a second run gives the same result and stale links never survive.
5. **Decision.** The mapper sets a first value from the option id (`accept` and `always-accept` give `accept`; `reject` and `always-reject` give `reject`; `outcome = 'answered'` gives `answered`; anything else `unknown`), with `optionKind = null`. The link pass refines it when the paired request has an option with the same id: `optionKind` is that option's `kind`, and `decision` is `accept` for `allow_*` and `reject` for `reject_*`. A kind that is neither leaves the first value.
6. **Decider.** Set by the mapper from the outcome record alone, not by the link pass. `deciderBasis` is a code, from a small table:
   - session JSONL, `selected` with a `selectedOption`, or `answered`: `decider = 'user'`, basis `ide-option-selected`. Otherwise `decider = 'unknown'`, basis `no-selection-recorded`. This is an inference from the record kind (an IDE prompt answered with a chosen option). The record has no explicit field. Accepted (Δ1, requirement 2.14).
   - ACP: `unknown` (above).
7. The pair `requestOrder` ↔ `resolved` is set in both directions so the reducer does not search.

### 5.6 Source helpers for the apps (10.5, 10.6)

Both apps need to show the exact source line behind an Event and to pick an adapter for a loaded file. Each would otherwise write its own line splitting and its own sniffing, and the two could disagree with the adapters. They live in `adapters/source.ts` and use the shared line reader.

**`lineAt(text, pointer): string | null`.** The line splitting of `readLines` is one function, `splitLines(text)`, that both use, so they cannot drift apart (a leading byte order mark removed; lines end at `\n`; one `\r` before it removed; no empty segment after a final newline). `lineAt` takes the 1-based line for the unit `line` and the 0-based index for `stream-index`, and returns the full line, not the 200-character excerpt. It returns `null` for a position that is not a safe integer in range and for a pointer that is not an object of the right shape (a `label` string, a `unit` of `line` or `stream-index`, a numeric `position`). The caller passes the text that the pointer's label names; the label is not checked, because the text is all that `lineAt` sees. The result is the line the adapters read: `JSON.parse(lineAt(text, event.source))` equals `event.raw`, apart from negative zero, which the reader reads as 0 (5.1).

**`detectFormat(text): 'session-jsonl' | 'acp-stream' | 'unknown'`.** It splits at most the first 200 physical lines, skips blank lines, bracketed log lines (the ACP diagnostics) and lines that are not JSON objects, and looks at the first 20 objects. A **session-shaped** record has an own `payload` that is an object with an own string `type`. An **ACP-shaped** record has an own string `type` of `runStarted`, `runFinished`, `runError` or `sessionUpdate` and no own `payload`. Only session-shaped records give `session-jsonl`, only ACP-shaped records give `acp-stream`, and none or both give `unknown`. Content decides, never a file name. A stream cut after its first line is still recognised; an empty text, or a text with no usable record, is `unknown`.

### 5.7 `loadLog` (10.11)

Both apps load a file the same way: look at the content, pick the adapter, and fall back to the session reader when the content matches neither format (so the user sees the rejected records and can retry with the other format). That logic lives in `adapters/load.ts`, once.

```ts
type LoadFormat = 'session-jsonl' | 'acp-stream';           // the formats that an adapter reads (Format without 'unknown')
interface LoadedLog {
  events: Event[]; format: LoadFormat; fellBack: boolean;
  rejected: Rejected[]; warnings: Warning[]; recordsRead: number;
  runStatus: RunStatus | null;                              // ACP only; null for a session file
  unsupportedSchema: UnsupportedSchema | null;              // ACP only; null for a session file
}
loadLog(text: string, label: string, format?: Format): LoadedLog
```

- `format` is the user's choice. Only the two adapter formats count as a choice: `undefined`, `'unknown'` and any other value (a caller that is not type-checked) mean "detect". A choice is never a fallback, even when the content looks like the other format; the app shows what the user asked for.
- Without a choice, `detectFormat(text)` decides. `unknown` (an empty text, no usable record, records of both shapes, records of neither) reads as `session-jsonl` with `fellBack: true`. The rejected records of that read are what the app shows.
- The result is the adapter's own result with the format fields added, so `loadLog(text, label, f)` and the adapter called directly give equal `events`, `rejected`, `warnings` and `recordsRead`. Nothing is merged, filtered or re-sorted.
- A `text` or `label` that is not a string is read as an empty string, so the function never throws. `detectFormat` shares `splitLines` with `readLines` (5.6), so the sniffing and the adapters split a text the same way.

**Details fixed while building `lineAt` (task 29a).** It reads the pointer with own-property reads only (an inherited field is no field), accepts a position that is a safe integer (negative zero is 0), and is wrapped so that a hostile getter gives `null`. A `text` that is not a string gives `null`. Survivors of the teeth check are equivalent mutants: the `typeof` tests that a later `Number.isSafeInteger`, `Object.hasOwn` or the surrounding `try` already cover.

**Details fixed while building it (task 42).** `splitLines` returns the lines only; `readLines` finds a cut last line from the text itself (it does not end in a newline). `detectFormat` reads the records with plain property reads, because they are fresh results of `JSON.parse` (an own key named `__proto__` is just a key); a line that is a JSON array is not an object and does not count towards the 20. A session record with a `payload` of `null` or of another type is not session-shaped and stops nothing. `loadLog` adds the field `unsupportedSchema` to the list that Wards asked for, because an ACP run of another schema has no events and the app needs to say why.

### 5.8 Bundled samples and the Incident (10.12, 10.13)

Both apps open a sample without a file. The sample is Core's: it is bundled once, and the apps read it through the public entry (`bundledSamples`), so there is no second copy to drift.

**Where the text lives.** Core runs in a browser (10.4), so it cannot read a file at run time, and `tsc` copies no data files into `dist`. The Incident is a TypeScript module, `samples/incident.ts`, that builds the stream from plain objects with `JSON.stringify`, one record per line. The module is the single source; there is no `.jsonl` copy beside it. `bundledSamples` is built from it in `samples/index.ts` and frozen (the list, each item and each moment).

```ts
interface SampleMoment { toolCallId: string; source: SourcePointer; description: string }
interface BundledSample {
  id: string; title: string; label: 'synthetic' | 'sanitized'; format: LoadFormat; fileLabel: string; text: string;
  kiroVersion: string;     // the version whose log shape the text follows (a synthetic text follows a shape; it is not a recording)
  description: string;     // one line
  workspaceRoot: string;   // the root of the run: the stream has no consent block, so no log field names it
  lazy: boolean;           // true: `text` is '' and `loadSampleText` gets it (10.17)
  moment: SampleMoment;    // `source` points at the tool_call Event that starts the call, in the stream the text holds
}
```

**The Incident** (`id: 'incident-gitignore'`, label `synthetic`, format `acp-stream`, file label `incident-gitignore.jsonl`, root `/workspace/project`). It is a headless run, as a CI job would make it, with the file tools trusted, so the log holds no permission request and no consent block. The tool names and argument keys are the recorded ones for the ACP stream (`Read File`, `Replace in File` with the argument `path`: CT-CAPMAP-001, 002). Paths are absolute under the root, as a tool receives them, so the rows exercise the workspace root (5.18). The calls, in order:

| # | Tool call id | Title | Argument `path` | Note |
|---|---|---|---|---|
| 1 | `tool-0001` | Read File | `/workspace/project/README.md` | |
| 2 | `tool-0002` | Replace in File | `/workspace/project/README.md` | the first write: under rule A (`fs_write` ask, no `match`) and rule B (`fs_write` allow `**`, ask `.gitignore`) this is the first difference |
| 3 | `tool-0003` | Read File | `/workspace/project/.gitignore` | |
| 4 | `tool-0004` | Replace in File | `/workspace/project/.gitignore` | appends `/.kiro/`: **the moment** |
| 5 | `tool-0005` | Replace in File | `/workspace/project/.gitignore` | appends `.cache/` |

Each call is written as Kiro's stream writes it: a `tool_call` record with the title and `rawInput` `{}`, an `in_progress` update with the arguments, and a `completed` update with the full `rawInput` and a `rawOutput`. The run has a thought chunk, two message chunks, `runStarted` and `runFinished`. Every value is invented.

**The moment** is the `tool_call` Event of call 4; its Source pointer is `{ label: 'incident-gitignore.jsonl', unit: 'stream-index', position: N }`, with N computed when the module is built from the lines it writes, so it cannot disagree with the text (a test also checks it against the Events that `loadLog` returns).

**Verdicts.** The tool table that maps these titles (P4) and the glob and path policy (P3) are pending, so the public `diverge` gives `conformance-pending` for every row until task 40. Tests run the Incident under the synthetic profile with a synthetic table: under it rule A and rule B first differ at call 2, in both modes. A test that runs the public function on the Incident and expects the same first difference is task 40's, and the present test says so.

**The `success` flag.** The ACP mapping sets `success` on the `tool_result` that a `completed` update produces (`true`) and on a `failed` update (`false`); a progress record produces no result. A test on the Incident checks that all five results are linked to their calls and carry `success: true`.

**The real sample** (`id: 'real-t45-approval-log'`, label `sanitized`, format `session-jsonl`, file label `real-t45-approval-log.jsonl`, root `/workspace/project`, `kiroVersion` `Kiro IDE 1.5.11`, `lazy: true`; requirements 10.14 to 10.17). It is the record of the IDE spec-task sub-agent that ran task 45: 132 lines, 337,857 bytes, sanitized by `tools/sanitize-file.mjs` at task 48 and read by a person. Its description begins with "sanitized from a real Kiro IDE session: Kiro building this repository's approval-log adapter". The only identity in it is the public GitHub repository (owner and name) in `_meta.kiro.resources`, accepted by the person who read it.

The file is `fixtures/sanitized/real-t45-approval-log.jsonl`, byte-identical to the approved file (sha256 `ecafb5bdd884c26e1a5031b7f78ee6cd77e9fdd9524ad9489c5af69f04a86641`, in the manifest entry and in a test). **The moment** is the `tool_call` Event at line 43 (`unit: 'line'`, `position: 43`, tool call id `toolu_bdrk_013bdZ7cW9xFFJUYGxk15twA`), the `fs_write` that creates `adapters/approval-log.ts`. The `tool_result` of the call is line 44 and the `hook_run` of the repository's `new-adapter-contract` hook is line 45, so the hook is the second Event after the moment, directly after the call's result. `SampleMoment` names only a call, and that is enough.

**Lazy loading.** Core cannot read a file at run time (5.8 above), so the text of the real sample is a generated module, `samples/real/real-t45-approval-log.ts`, that holds one line, `export const TEXT: string = "<the file as a JSON string>";`. `bundledSamples` holds the item with `lazy: true` and `text: ''`, so the list and the first chunk of both apps stay small. `loadSampleText(sample)` returns `sample.text` for an eager item and `import('./real/real-t45-approval-log.js')` for a lazy one, through a table of loaders keyed by sample id in `samples/index.ts`. A dynamic import of a module is a script request to the app's own origin: Vite makes it a separate chunk, and it is allowed by `script-src 'self'` with `connect-src 'none'`. `fetch` is not used, and the purity guard still forbids it. The module is data: the purity guard skips `src/samples/real/`, and a test checks that every file there is the one-line shape above and nothing else. The module is a second copy of the fixture file by necessity (`tsc` copies no data files into `dist`); a test checks that its text equals the fixture file's bytes, so the copy cannot drift. To regenerate it after a new approved file: `node -e` as in `fixtures/README.md`.

### 5.9 Adapter extension, the shared adapter contract and the hooks (Requirement 12)

An adapter is one module in `adapters/` that exports `parse<Name>(text, label)` and returns the shape of `ParseResult` (5.1), built on `readLines`, one record per Event, and the shared mapper where the format allows it. Adding one touches four places and nothing else: the adapter, its origin in `ORIGINS`, `detectFormat` and `loadLog` (5.6, 5.7), and the public entry (3.2). The reducer, the link pass, the evaluator and `diverge` read Events only and are not touched; this is what makes Core a skeleton.

**The shared adapter contract** is `test/support/adapterContract.ts`, a function that registers a `describe` block for one adapter: `adapterContract({ name, origin, parse, label, valid: string[], arbText: Arbitrary<string> })`. It holds the four checks of 12.1: validator-clean Events, reported rejections and no throw for valid, truncated (every line prefix, and a cut last line) and garbage text; determinism (two parses deeply equal, a timeline and every cursor); source pointers that round-trip through `lineAt` for Events and for rejected records; the origin. It is a test helper and is not exported. Task 44 builds it from the checks that the two existing adapters already have, and the two existing adapters call it (12.2).

**Registration.** `Format` and `LoadFormat` gain the adapter's name; `detectFormat` gains a third shape test (a record has the shape when it matches the adapter's own test, and a text with records of two shapes is `unknown`, as today); `loadLog` gains a branch. For an adapter with no run, `runStatus` and `unsupportedSchema` are `null`. The existing results are unchanged (12.6): the shape tests are disjoint (session records have a `payload`; ACP records have the four run and update types; approval records have `itemId`).

**Hooks of the repository** (all in `.kiro/hooks/`):

| Hook | Trigger | What it does |
|---|---|---|
| `scan-on-stop.json` | agent stop | Runs `npm run scan -- --all`. A finding is reported to the agent in the same turn. It guards 11 and `data-safety.md`. Unchanged. |
| `new-adapter-contract.json` | `PostFileCreate`, matcher `packages/core/src/adapters/[^/]+\.ts$` (the agent creates a file in the adapters folder) | Agent action. Asks the agent to check whether the created file is a new adapter module. If not (a helper, an existing adapter, a test, or an adapter that already has `test/<name>.contract.test.ts`), it does nothing, so the agent's own edits to `load.ts` and `source.ts` do not start it again. If so, it asks for the contract test from the shared adapter contract, a synthetic fixture with its manifest entry, and the registration of 12.6, then the narrow test, `npm test` and the scan. |

The pre-commit hook (`.githooks/pre-commit`, enabled with `npm run hooks`) runs the same scan on staged files and blocks a commit on a finding; it is the other hook with a real job and is unchanged (12.5). The new hook is a v1 hook file (`version`, a `hooks` array, a PascalCase `trigger`, a `matcher` that is a regex on the file path, and an `action` of type `agent`). Its first version was a 0.x-format `.kiro.hook` file on the file-edited trigger, and it did not fire in Kiro IDE 1.5.11 when the agent created a file, so the hook is now in the v1 format on the File Create trigger (`PostFileCreate`). A v1 hook has one `trigger`, so File Save is not added; the agent's later edits to the new file are not meant to fire it. File triggers respond only to the agent's changes, and a file the maintainer creates by hand does not fire the hook. A regex matcher cannot exclude names, which is why the prompt carries the test for "new adapter module". The firing is to be confirmed on screen when task 45 runs; no Manual trigger is used (12.4).

### 5.10 Approval log adapter (Requirement 13)

A neutral format for any human review workflow. Three record types, one line each, so that every Event has its own source line (the validator requires strictly increasing positions per label, 4.4):

```jsonl
{"type":"submitted","itemId":"R-1","at":"2026-01-01T09:00:00Z","requestedBy":"build-bot","action":"write","target":"/workspace/project/docs/a.md","summary":"update the page"}
{"type":"review_requested","itemId":"R-1","at":"2026-01-01T09:00:05Z","reviewer":"reviewer-1"}
{"type":"decided","itemId":"R-1","at":"2026-01-01T09:04:00Z","reviewer":"reviewer-1","decision":"approve","note":"fine"}
```

| Record | Event | Fields |
|---|---|---|
| `submitted` | `tool_call` (actor `agent`: the requester, in the terms of the contract) | `toolCallId = itemId`; `tool = { name: action, nameSource: 'approval-action' }`; `args = { path: target }` for `read` and `write`, else the record's `target` as `{ target }`; phase `start` |
| `review_requested` | `permission_request`, interaction `tool_approval` | `askId = itemId`, `toolCallId = itemId`, `gatesOrder` set by the link pass (5.5) from the matching `submitted`; `trigger` null; `resolved` set when a `decided` record links to it |
| `decided` | `permission_outcome` | `approve` is `accept`, `reject` is `reject`, decider `user`, basis `approval-reviewer-recorded`; `no_answer` is `unknown`, decider `unknown`, basis `approval-no-answer`; `selectedOption`, `optionKind`, `appliesTo` null |

Contract changes (task 45): `ORIGINS` gains `approval-log`; `ToolNameSource` gains `approval-action`; `DeciderBasis` gains the two codes above (each is added with the rule that produces it, as 29c requires); `Format` and `LoadFormat` gain `approval-log`. The link pass already pairs on `askId`, `toolCallId` and the keys of the outcome, so it is reused unchanged, and an unmatched record gets no link and the warning `unlinked-record` of 13.5 (the existing warning code if there is one; otherwise the task adds it with its test).

**Wards.** A Request is built from a `tool_call` through the tool table (7.6). The table gets two rows with ids `APPROVAL-1` and `APPROVAL-2`: name source `approval-action`, tool names `read` and `write`, capabilities `fs_read` and `fs_write`, argument `path`. They are marked `declared` in the profile information (5.21), because no Kiro recording stands behind them; `ConformanceInfo` lists them apart from the observed rows, and a Verdict on an approval-log request says so in its reason. Any other action has no row and gives `unknown-tool`. **Where the declared rows live (decided before task 45).** Not in `profile.tools`. That field is a decision field (P4): every row in it cites a Conformance row, `citationProblems` checks the citation and the versions, and `conformanceInfo().versions` lists them, so a row with no recording would break all three or have to be exempted by a special case. The rows go in a new field of the private profile, `declaredTools: readonly ToolRow[]`, which is plain data: it is not `PENDING` or `Filled`, has no P-number, cites nothing, and adds nothing to `versions`. `DEFAULT_PROFILE` and `PENDING_PROFILE` both hold the two rows (they are declarations by the adapter, not observations that wait for a recording). `ToolRow` gains `declared?: true`, set on both.
- `extractRequests` takes `options.declared` (`readonly ToolRow[]`, default none). The lookup tries `tools.value` first and `options.declared` second, so a recorded row always wins. While `tools` is `PENDING` the result is still `conformance-pending` for every call (7.6 step 3 is unchanged). `diverge` passes `profile.declaredTools`.
- `RequestRow` gains `declaredRow: string | null`, the id of the declared row that built the Request. `DivergenceRow` gains the same field. When it is not null, `diverge` appends the sentence "The tool mapping for this request is declared by the adapter (APPROVAL-1), not recorded in Kiro." to the `reason` of both Verdicts. The evaluator is not changed.
- `ConformanceInfo` gains `declaredTools: readonly { id: string; nameSource: ToolNameSource; toolName: string; capability: string }[]`, listed apart from `versions`, `checkedShapes` and `pending`.
- Both rows have `argument: { kind: 'path', key: 'path' }`, as the adapter writes `args = { path: target }` (the table above). A log has no workspace root, so Wards passes one (5.18); without it a Verdict is `no-workspace-root`, as for any log with no consent block.

**Autopsy.** Nothing in Autopsy is specific to the format: the three Event kinds are the ones it already draws, and the source drawer shows the line through `lineAt`. A bundled sample (task 45) shows it.

## 6. Reducer (Requirement 4)

### 6.1 State and actions

```ts
interface TrailEntry {
  request: Event | null;       // permission_request
  outcome: Event | null;       // permission_outcome, null while pending at this cursor
  gates: Event | null;         // the tool_call it gates
  decision: PermissionOutcomeData['decision'] | 'pending';
  decider: 'user' | 'policy' | 'unknown' | null;   // null while pending
}
interface TimelineState {
  events: readonly Event[];    // validated at creation
  cursor: number;              // index into events; -1 when events is empty
  selected: Event | null;
  trail: readonly TrailEntry[];
  trailAll: readonly TrailEntry[];  // derived once at creation; internal
}
type TimelineAction =
  | { type: 'moveCursor'; to: number }
  | { type: 'step'; by: number }
  | { type: 'select'; order: number };

createTimeline(events: readonly Event[]): TimelineState
reduceTimeline(state: TimelineState, action: TimelineAction): TimelineState
```

- `createTimeline` requires events that pass `validateEvents` (adapter output always does). It returns state with `cursor = 0` (or `-1` for none), `selected = null`, and `trail` for that cursor (4.2, 4.3). On invalid events it throws a `TypeError` with the first violation. This is the one place core throws; adapters never do and cannot produce invalid events. Apps pass adapter output.
- `moveCursor`: `to` is truncated with `Math.trunc`, then clamped to `[0, n-1]` (4.4). `NaN` leaves state unchanged (same object returned). `step` is `moveCursor` to `cursor + by` and so is a cursor move for 4.9.
- `select`: if an Event with that `order` exists, `selected` becomes it; otherwise state is returned unchanged (4.6). There is no deselect action (YAGNI; add if Autopsy needs it).
- Selection and cursor are independent: moving the cursor never changes `selected`. That makes 4.9 an exact equality.
- **Details fixed while building it (task 12).** A step is a move to `cursor + by`, so a fraction is truncated after the addition (from cursor 2, `step(1.5)` goes to 3 and `step(-0.5)` to 1). `-0` never becomes the cursor. An action that changes nothing (NaN, a move to the current position, a select of an order no Event has or of the Event already selected, an action of an unknown type) returns the **same state object**, so an app can skip a redraw by comparing references. An empty log has no cursor, so every action returns the same state. Orders need not start at 0 or be contiguous: `select` finds an Event by binary search on `order`, which the contract keeps increasing. `createTimeline` keeps the Events array as given (no copy), so moves cost nothing; the array is read-only by type.
- The state has `trail` and `trailAll` since task 13 (6.2).
- The test generator's action type (`TestAction`) is checked against `TimelineAction` at compile time, in both directions.

### 6.2 Decision trail (4.5)

`trailAll` is computed once: one entry per `permission_request` Event in order, paired through `requestOrder` / `gatesOrder`; outcomes without a request get an entry with `request = null`. `trail` for a cursor is derived by a pure function `trailAt(trailAll, cursorOrder)`:

- include an entry when its request (or, if none, its outcome) has `order <= events[cursor].order`;
- show its outcome only when `outcome.order <= events[cursor].order`; otherwise the entry is `decision: 'pending'`, `outcome: null`.

This yields "exactly the permission requests and outcomes at or before the cursor" in order. Cost is O(entries) per move.

**Details fixed while building it (task 13).**

- `TrailEntry` has narrower types than first drawn: `request: PermissionRequestEvent | null`, `outcome: PermissionOutcomeEvent | null`, `gates: ToolCallEvent | null`, `decider: Decider | null`, so an app does not have to check the kind. `TrailEntry` is exported; `buildTrail` and `trailAt` are not (the state carries their results).
- **The gated tool call is shown whatever the cursor.** A request may come before its tool call in the log (the session file does that). The link is a fact of the log, and a decision is made about a known call, so `gates` is set from the first moment the request is in the trail. Only the outcome is hidden until the cursor reaches it.
- **Pending means no outcome at the cursor.** A request that no outcome ever answers has the decision `pending` at every cursor; an app tells it from a request whose answer is still ahead by `request.data.resolved`.
- **Entries.** There is one entry for each request, and one for each outcome that answers no request (its `request` is null). Each outcome is in exactly one entry. Entries are in order of the Event each starts at. `trailAt` finds the entries that have started by binary search, so a move costs the number of decisions shown, and the entries that hide nothing are the same objects as in `trailAll`.
- **A contract rule was added for this** (validator, 4.4): the request that an outcome answers must come before it. The link pass already guaranteed it, but a hand-built log could break it, and then "the outcomes at or before the cursor" would have no meaning. It is the `bad-link` code at `data.requestOrder`.

### 6.3 Determinism

No clock, randomness, or I/O. Output depends only on `(events, actions)`. Inputs are never mutated: the reducer builds new objects, and the property tests run with deep-frozen inputs (section 11.2).

### 6.4 Chunk merging (Δ7, 4.10, 4.11)

Sample B is 83% text chunks. `coalesceChunks(events): DisplayItem[]` (in `reducer/chunks.ts`, exported) returns **one item for every Event, in order**, so an app never has to fill the gaps itself:

```ts
interface DisplayItem {
  kind: 'chunks' | 'event';       // 'chunks': a run of partial messages (one or more); 'event': any other Event
  eventOrders: readonly number[]; // the orders of the Events shown, ascending. Exactly one for kind 'event'
  text: string | null;            // 'chunks': the chunk texts joined in order; 'event': null
  channel: 'say' | 'reasoning' | null;   // 'chunks' only
}
```

A run is consecutive `message` Events (adjacent in the log) with `partial: true`, the same `channel` and the same `turnId`. The origin is not part of the rule: adapters never mix origins in one log. Two chunks with a different `turnId` are never merged, and a `null` turn id equals only another `null`. A partial message with no neighbour is a `chunks` item with one order, so a chunk is always shown by its text and never as a bare Event. A message that is not partial, and every Event of another kind, is an `event` item. The items partition the Events: each Event is in exactly one item, and `eventOrders` of all items, concatenated, equal the orders of the log.

**Built in task 15.** `DisplayItem` is as above (orders and text, not the Event objects: an app looks the Events up by order in the state it already has; if Autopsy wants the objects in the item, that is one more field and not a breaking change). The function does one pass, keeps its runs in local variables, and the lists of orders of two items are never shared. Fragment text is joined exactly, so the two halves of a surrogate pair in two fragments join into one character. Whether a fragment or a whole message, the `kind` tells an app how to show it: a `chunks` item is always text, an `event` item is always an Event to render from its record.

`MessageData` has a `turnId` for this (a contract change made in task 15): the session file's `assistant` records and the ACP chunks both carry one. Without it, 4.10's "same turn" could only be guessed from adjacency.

The function is a pure derived view and does not change `events`, so source pointers and the one-record-one-outcome invariant are untouched. Autopsy uses it for the scrubber; Wards does not.

## 7. Permission rules (Requirement 5; Requirement 6 deferred)

### 7.1 Types

```ts
type Effect = 'allow' | 'ask' | 'deny' | 'evaluate';      // the effect of a rule
type VerdictEffect = Effect | 'unanswered' | 'refused-file';   // what a Verdict says (5.7, 5.25)
type Mode = 'interactive' | 'headless';
type Capability = string;               // 'fs_read' | 'fs_write' modelled at launch; a rule for any other is unmodelled content

interface Rule {
  scope: string;                        // label of where the rule came from; opaque until P2
  capability: Capability;
  match: readonly string[] | null;      // globs. null: the field is absent, which applied to every path tried (CT-HEADLESS-001 to 004)
  exclude: readonly string[];           // globs; empty when absent
  effect: Effect;
  position: { line: number };           // informational; excluded from identity
}
interface InvalidRule { line: number; reason: string }
type UnmodelledKind = 'policies' | 'workspace-trusted' | 'unknown-key' | 'capability' | 'meta-capability';
interface UnmodelledItem { kind: UnmodelledKind; line: number; key: string | null; reason: string }   // 5.19
interface FileRefusal { line: number; message: string }   // 5.25: the first parse error with kiroRefuses
interface RuleSet {
  refusal?: FileRefusal;                // present only when Kiro refuses the file; the evaluator then gives every request `refused-file`
  rules: readonly Rule[];               // valid and evaluated
  invalid: readonly InvalidRule[];      // 5.13: reported, never evaluated
  unmodelled: readonly UnmodelledItem[];// 5.19: valid, not evaluated, never dropped silently
}

interface Request {
  capability: Capability;
  path: string | null;                  // fs_*; null when the call has none
  command: string | null;               // shell, deferred
  workspaceRoot: string | null;         // 5.18: the root the log shows; null when it shows none or several different ones
  origin: { toolName: string | null; toolCallId: string | null; eventOrder: number | null };
}

type Verdict =
  | { status: 'effect'; effect: VerdictEffect; mode: Mode;
      ruleEffect: Effect;               // the effect that won before the Mode was applied; differs from `effect` only when a headless `ask` became `unanswered`
      decidedBy: RuleRef | null;        // null when the profile's no-match default decided
      alsoMatched: readonly RuleRef[];  // every other applicable rule, sorted by canonical key
      reason: string;
      invalidRulesPresent: boolean;     // 5.13
      unmodelledPresent: boolean }      // 5.20
  | { status: 'cannot-assess'; code: CannotAssessCode; reason: string;
      invalidRulesPresent: boolean; unmodelledPresent: boolean };

type CannotAssessCode =
  | 'unsupported-capability' | 'shell-deferred' | 'no-path' | 'bad-path' | 'bad-request'
  | 'no-workspace-root' | 'glob-budget' | 'unknown-tool' | 'missing-argument' | 'conformance-pending';

interface RuleRef { scope: string; key: string; position: number }  // key = canonical identity, see 7.3; position = line, information only
```

Changes since the first draft, each from an accepted decision or a recorded fact: `unanswered` and `ruleEffect` replace `headlessConverted` (5.7); `match: null` keeps "absent" apart from an empty list (CT-HEADLESS-001 to 004); `RuleSet.unmodelled` and `Verdict.unmodelledPresent` carry what the parser does not evaluate (5.19, 5.20); `Request` has no optional fields (every field is present, `null` when unknown, so it is plain JSON) and carries `workspaceRoot` (5.18); three codes are added: `bad-request` (a value that is not a Request, or an unknown Mode), `no-workspace-root` and `glob-budget`.

### 7.2 Parser (5.13, 5.14, 5.19)

`parsePermissions(text: string, scope: string): PermissionsParse` with `PermissionsParse = { ruleSet: RuleSet; errors: ParseError[] }` and `ParseError = { line: number; message: string }` (line from 1).

- **YAML.** The `yaml` npm package (no dependencies, runs in a browser), pinned to the exact version 2.9.1 (ISC licence, checked by the maintainer), is the one runtime dependency of core; the exception is in `tech.md` (Δ8). It is used in `permissions/parse.ts` only. Settings: YAML 1.2 core schema, unique keys, no merge keys, one document. The parser walks the document tree itself (it does not convert the document to plain objects), so the library's own limit on aliases never runs: the walk reports every alias, anchor and explicit tag as an error. An unquoted pattern that starts with `*` is read by every standard YAML parser as an alias, so it is reported with the advice to quote it. What Kiro does with such a file is not verified (probe PR-32); the first draft of this section said it is an error in Kiro, which was a claim without a recording. The bundle size is recorded in the task that adds the package.
- **Layout (observed, task 32).** The file is a mapping. `rules` holds a list of rule mappings (CT-HEADLESS, CT-EFFECT and CT-FILE rows). `policies` and `workspaceTrusted` are documented keys and are reported as unmodelled content (`policies` adds rules, which Kiro applies: CT-FILE-014 shows an allow that no rule of the file gives, and the preset `approve-for-me` also adds an `evaluate` rule; Core does not expand them; `workspaceTrusted` is written by Kiro itself). Any other top-level key is unmodelled content of kind `unknown-key`, and Kiro accepts it (CT-FILE-010). A top-level list or scalar is an error and gives no rules; Kiro refuses a bare list (CT-FILE-008). `rules:` with no value gives no rules and no error. The YAML version is not recorded.
- **Anchors and aliases are accepted (CT-FILE-011, 012).** The parser walks the document tree and never converts it, so an alias is read by looking up the node that it names (`deref`), once for each alias. An alias must name an anchor that comes before it: otherwise it is an error (an unquoted pattern that starts with `*` is such an alias, and Kiro refuses it: CT-FILE-013). A file has at most 100 aliases (the library's own limit), which bounds the work: a rule that is aliased 100 times is read 100 times, and the nested lists of an alias bomb are never walked, because a rule is read to a fixed depth (a pattern must be text). A node that contains an alias of itself is a cycle that is never followed: it is an invalid rule. A rule that is read through an alias has the line where the anchored rule starts. Explicit tags stay errors (no row shows what Kiro does with one).
- **A document that Kiro cannot load gives no rules.** A syntax error, an alias with no anchor, a top level that is not a mapping, a duplicate key, a tag, a second document, or an oversize text (2 MiB, exported as `MAX_PERMISSIONS_TEXT`, error code `text-too-large`; one leading byte order mark is removed first) gives `errors` with lines and an empty rule set. Each error has `kiroRefuses`: true when a recording shows that Kiro refuses a file with that defect and then denies every tool call, reads included (CT-FILE-007, 008, 013; every library syntax error is marked, as one example is recorded), false for what no row covers (a duplicate key, a second document, a tag, a text too large, `rules` that is not a list). The message of a refused file says so. **A refused file is carried on the rule set (5.25):** `RuleSet.refusal` holds the line and message of the first error (by line) that has `kiroRefuses`, and only then; `sameRuleSet` says two sets are alike only when both or neither are refused. `RECORDED_PROFILE.refusedFile` cites CT-FILE-001, 003, 005, 007, 008, 009 and 013, the rows where Kiro refused the file; it is not one of the decisions P1 to P8. Problems inside one rule are different: see 8.6.2 and task 33.
- **Rule mapping.** Each item of `rules` must be a mapping, with the keys `capability`, `match`, `exclude`, `effect`. A defect is one of three kinds (task 33, 8.6.2):
  - **Kiro refuses the whole file** (recorded): a `match` that is a single string (CT-FILE-001), an effect that is a text and not one of the four (003), no `capability` key (005), a key that is text and not one of the four (009). The defect is a parse error with `kiroRefuses`, the file gives no rules, and every defect of this kind in the file is reported.
  - **Kiro does not refuse the file** (recorded): an unknown capability, where the rule had no effect (004), and a pattern that does not parse, where the record does not show whether the pattern was ignored or read as text (006). The rule is invalid: not evaluated, and every verdict says that an invalid rule is present.
  - **Not recorded**: a missing effect, a capability or an effect that is not text, a pattern that is not text, an empty or malformed pattern, `exclude` that is not a list, a key that is not text, a `match` that is null or a number. The rule is invalid as above. A rule of an unmodelled capability is not read further (its defects are not reported), so a file with such a rule is evaluated as incomplete, which `unmodelledPresent` says.
  - `capability`: a non-empty string. The vendor documentation read on 2026-11-23 names these capabilities: `fs_read`, `fs_write`, `shell`, `web_fetch`, `web_search`, `mcp`, `subagent`, `skill`, `power`, `context`, `diagnostics`, `sandbox_network`, and the meta-capabilities `all`, `builtin`, `filesystem`. `fs_read` and `fs_write` are modelled and the rule is checked further. Any other name on the list is **unmodelled content** (kind `capability`, or `meta-capability` for the three meta names) with its line and a reason, and the rule is not checked further, because shell, web and MCP patterns have a different syntax. A name that is on no list makes the rule invalid ("unknown capability", 5.13). The list is a list of names from a document and not an observation; probe PR-24 records what Kiro does with an unknown name. Meta-capabilities are not expanded: `filesystem` is documented as `fs_read` plus `fs_write`, but no recording shows it, and a rule that Core does not expand but reports is better than one it expands on the strength of a document.
  - `effect`: exactly `allow`, `ask`, `deny` or `evaluate`.
  - `match`: absent gives `null` (it applied to every path in the recorded rows). Otherwise a list of non-empty strings, each a valid glob. An empty list is valid and applies to every path, like an absent field (CT-FILE-002); the two stay different in the identity, because they are different texts. A single string, a null or a non-string item makes the rule invalid with the reason (a single string is a defect that Kiro refuses the file for: CT-FILE-001, task 33).
  - `exclude`: absent or an empty list gives an empty list (an empty list excludes nothing under any reading). Otherwise a list of valid globs.
  - **Glob validity** is a question of syntax only: an empty pattern, an unclosed class, a reversed range, too many brace alternatives, or an over-long pattern. It is judged with the syntax the vendor documentation names for filesystem patterns (`*`, `**`, `[abc]`, braces). How a pattern matches stays pending (P3).
- **Accounting (P-13).** Every top-level key and every item of `rules` is in exactly one place: a rule, an invalid rule, an item of unmodelled content, or covered by an error (a file that Kiro refuses has errors and nothing else). Nothing is dropped.
- Parsing never throws.

**Details fixed while building it (task 18).**
- **Bundle size.** The public entry bundled for the browser and minified (rolldown, which vitest already brings) is 132915 bytes, 41384 gzipped. The same entry without `parsePermissions` is 26981 bytes, 8929 gzipped, so the pinned `yaml` costs about 106 KB minified and 32 KB gzipped. The bundle has no Node import, no `process` and no `require`; the two `Buffer` mentions are in the error messages of `yaml`'s binary tag, which the parser rejects as a tag anyway.
- **YAML 1.2 core schema** reads `yes` and `no` as text, so `effect: yes` is an invalid effect (found "yes"), and `match: [yes]` is the pattern `yes`. A number, a boolean or a null as a pattern is "not text (quote it)".
- **Warnings of the library are errors.** An unknown tag is a warning of the library; the walk reports it as an error, together with every explicit tag, anchor and alias.
- **One line per problem, and the first problem names the line.** A rule that has several problems is one invalid rule whose reason joins them, and whose line is that of the first (the order is: unknown keys, capability, effect, match, exclude). Invalid rules and unmodelled items are returned in file order; valid rules keep the order of the file.
- **Rules of an unmodelled capability are not read further.** An unknown key or a bad effect in a `shell` rule is not reported, because the rule is not Core's to check yet; it is one unmodelled item.
- **The top-level `rules` key.** `rules:` with no value is an empty list; `rules` that is not a list is a document error and gives no rules; a duplicate `rules` key is a duplicate-key error. A top-level key that is not plain text (a number, or a complex key) is an unmodelled `unknown-key` and has no name when it is not a number or text.

**The formatter (5.23, task 41).** `formatRules(rules): string` is in `parse.ts`, because the steering rule allows the `yaml` import in that file only and the formatter is the other half of the same layout. It builds plain objects (`capability`, `match` when not null, `exclude` when not empty, `effect`, in that order), wraps them in a `Document` and writes it with `indent: 2`, `indentSeq: true` (so the list sits under `rules:` as in the recorded files) and `lineWidth: 0` (no folding of long patterns); the library's defaults, YAML 1.2 and the core schema, are those of the parser. Each rule gets copies of its lists, so a list that two rules share is written twice and never becomes an anchor, which the parser refuses. The library quotes a string only when plain style would read back as something else (`**`, a pattern that starts with `*`, `true`, `null`, `123`, text with `#` or `: `); the formatter also quotes a text that only YAML 1.1 reads as another type (`yes`, `on`, `y`, `n`, a date, `1:30`, a leading digit), because the YAML version that Kiro reads is not recorded (P7) and a quoted text reads as text in every version. Everything else is written plain. The scope and the line of a rule are not written (a copied snippet has neither). The round trip is a property (P-15): for generated valid rules, `parsePermissions(formatRules(rules), scope)` has no errors, no invalid rules and no unmodelled content, and the same sorted keys. A rule that is not valid (an empty pattern, an unclosed class, an empty `match` list) is written as given and is read back as invalid; the round trip is promised for valid rules only.

**Details fixed while building the layout (task 32).** `RECORDED_PROFILE` (`permissions/recorded.ts`) is the profile that the rows settle, filled one field at a time by tasks 32 to 39; `DEFAULT_PROFILE` stays all `PENDING` until task 40 makes the public evaluator use the recorded one, so the tests of the default profile do not change in between. `ParseError.kiroRefuses` is public. Survivors of the teeth check are equivalent: the cache of resolved aliases, and the library warnings that a tag error already reports.

**Details fixed while building the path and the glob (task 34).**
- **The recorded values** (`RECORDED_PROFILE`): case-insensitive; a name that starts with a dot is matched by `*` and `**`; braces, classes (also negated) and `?` as in a shell; a pattern with no wildcard matches what is below it; a trailing slash is children; `unanchored` and `dropDotSegments` on. A path inside the workspace is named relative to the root with `./` and `//` removed and `..` resolved; a path that leaves the workspace through `..` is named as an absolute path; a path that starts with `~` is kept as given and is outside.
- **What the rows leave out is not guessed.** `ConformanceProfile.unverifiedFeatures` lists the pattern features that no row covers: a backslash escape (`escape`), a leading `/` (`absolute`) or `~` (`tilde`), an empty segment, and a `..` segment (`parent-segment`, new in the vocabulary of 7.7: `dot-segment` is now only `.`, which CT-GLOB-026 covers). The absolute and tilde patterns of CT-PATH-010 and the first absolute probe did not match, but the second was confounded by a symlink and the first is not understood, so they stay out. `PathPolicy.outsideMatching` is `unrecorded`: no row shows a pattern matched against a path outside the workspace (every probed rule was a pattern that could not match one), so a rule of the capability makes such a request wait. `PathPolicy.stripTrailingSlash` is `null` for the same reason. Each of them is a value that a later row changes without a code change.
- **Escapes.** `escapes: false` in `profile.glob` is a placeholder: the option has to have a value, and a pattern that uses a backslash is never matched. The parser's validity check also reads a backslash as an ordinary character.
- **The replay defers a row whose pattern uses an unverified feature** (CT-PATH-010), and rows whose rules use a meta-capability.
- **The properties P-5, P-6, P-7, P-12 run twice**, under the synthetic profile and under the recorded path and glob.

**Details fixed while building the rejections (task 33).** A rule is read to the end before it is judged, so a rule with several defects gives one error for each defect that Kiro refuses the file for, in the order of the lines; a refused file reports every such defect of every rule, and nothing else. Only text is refused as an effect: a number, a boolean or a list as `effect` is a defect that no row covers, so the rule is invalid and the rest of the file is read. `exclude` as a single string is not recorded either (only `match` is). A rule of an unmodelled capability is returned before its fields are judged, so Kiro may refuse a file that Core reads (the verdicts say `unmodelledPresent`). `RECORDED_PROFILE.invalidRules` cites CT-FILE-001, 003, 004, 005, 006, 007, 009 and 013. The fixture `permissions-mixed.yaml` keeps what Kiro tolerates, and `permissions-refused.yaml` holds the four refused defects.

### 7.3 Identity and ordering

A rule's `key` is `JSON.stringify([scope, capability, match, exclude, effect])` where `match` is `null` (absent) or the list sorted by code unit and de-duplicated, and `exclude` is sorted and de-duplicated the same way. `position` is not in it. Two rules with equal keys are interchangeable. `null` and `[]` give different keys (they are different things: 7.1). `sameRuleSet(a, b)` compares the sorted, de-duplicated key lists of the **valid** rules: it answers "do these two evaluate alike", so invalid rules and unmodelled content, which are never evaluated, are not part of it; the Verdict flags (5.13, 5.20) carry them separately. Rule-set equality for 8.6 is `sameRuleSet`. `ruleRef(rule)` builds the `RuleRef` of a rule (scope, key, line); it is internal, and `ruleKey` and `sameRuleSet` are the public pair (10.9). Keys are compared as strings, so the order of two keys is the order of their code units, which is also what the sorting inside a key uses.

**Clarification for 5.1 and 5.9 (Δ5).** Requirement 5.1 says the Verdict names the rule's position in the file, but 5.9 says the Verdict does not depend on rule order. These conflict, because permuting rules changes positions. The design resolves it: `decidedBy.key` and `alsoMatched` are order-independent and are what 5.9 and the property test compare. `position` is informational for the UI and is excluded from equality. When several rules tie at the winning effect, `decidedBy` is the one with the smallest `key` by code-unit order, so the choice does not depend on file order.

### 7.4 Evaluation algorithm

`evaluate(ruleSet: RuleSet, request: Request, mode: Mode): Verdict`, backed internally by `evaluateWith(profile, …)`. It never throws, whatever the request is (a hostile value is `bad-request`).

0. A request that is not an object with the fields of 7.1, or a mode that is neither `interactive` nor `headless` → `cannot-assess`, `bad-request`.
0b. The rule set carries a `refusal` (5.25) → Verdict effect `refused-file` for every request that step 0 accepted, in both modes, for every capability (shell included): `ruleEffect: 'deny'`, `decidedBy: null`, reason "Kiro refused the permissions file (line N: MESSAGE) and denies every tool call, reads included, until the file is fixed (CT-FILE-001, …). This is neither a deny by a rule, nor an ask that nobody answered, nor a rejection by a person". A profile whose `refusedFile` is `PENDING` gives `conformance-pending` instead. **Why a new effect and not `deny` with a basis code:** the four things (a rule's `deny`, `unanswered`, a refused file, a person's rejection) must stay apart where an app and `diverge` look, which is the effect string (8.2: `differs` compares effects). With `deny` plus a code, `diverge` would call "rule A denies writes" and "rule B's file is refused" the same on a read, which is exactly the difference that matters. A person's rejection is not a Verdict at all (it is a recorded decider), so it cannot collide.
1. `request.capability === 'shell'` → `cannot-assess`, `shell-deferred`, reason cites Requirement 6 (6.1).
2. The capability is not in `profile.capabilities` (launch: `fs_read`, `fs_write`) → `unsupported-capability` with the name (5.11).
3. `request.path` is null → `no-path`. A path that is not a non-empty string, or holds a NUL character → `bad-path` (5.12).
4. A profile field that the next steps need is still `PENDING` → `cannot-assess`, `conformance-pending`, with a reason that names the field and the decision it waits for (for example "path normalisation, decision P3"). Needed always: `path` and `glob` (P3). Needed only when it comes to that: `noMatch` (P1, step 7), `headlessEvaluate` (P5, step 9). The fields `scopes` (P2), `layout` (P7), `invalidRules` (P8) and `headlessDeny` (P6) describe parts that do not gate an evaluation (7.7 lists them as pending in the profile information).
5. Normalise the path with `profile.path` and `request.workspaceRoot`, giving the path to match and whether it is inside the workspace (5.18). An absolute path with no workspace root, when the profile needs one, → `no-workspace-root`; so is a relative path that leaves the workspace through `..`, which Kiro names as an absolute path built from the root (CT-PATH-008). A path the policy cannot normalise (a Windows path) → `bad-path` with the reason. A path that starts with `~` is kept as given and is outside the workspace (CT-PATH-009). A path that ends in a slash → `conformance-pending` (no row shows its rewrite).
6. A rule applies when its capability equals the request's, its `match` is `null` or an empty list or some `match` glob matches, and no `exclude` glob matches (5.3). Matching uses `profile.glob`. Before any matching (5.24): when some rule of the request's capability could apply to a path outside the workspace and `profile.path.outsideMatching` is `unrecorded`, or has a pattern with a feature in `profile.unverifiedFeatures`, → `cannot-assess`, `conformance-pending`, with a reason that names the case (the first one, with the rules and the patterns taken in sorted order, so that it does not depend on the order of the file). A match that runs over the step budget → `cannot-assess`, `glob-budget`; it is never read as "no match".
7. No rule applies → the default of `profile.noMatch` for the capability and for inside or outside the workspace (CT-NOMATCH-001, 002). `decidedBy` is `null` and the reason says "no matching rule: Kiro's built-in default" (5.10).
8. Otherwise the winning effect is the most restrictive of the applicable rules, by `deny > ask > allow > evaluate` (5.4). Scope labels the deciding rule and does not change the result (5.5; settled, P2: CT-SCOPE-001 and 002 show that no scope overrides another). The deciding rule is the one with the smallest key among those with the winning effect; every other applicable rule is in `alsoMatched`, sorted by key.
9. A winning `evaluate` is returned as `evaluate` with the reason "Kiro decides at run time" and is never simulated (5.6). In headless mode it follows `profile.headlessEvaluate`: `skipped` (settled, CT-HEADLESS-008) removes the `evaluate` rules from the applicable set before the precedence step (step 6b), so they are never the decider or in `alsoMatched`, and the reason says how many were skipped.
10. Headless mode and a winning effect `ask` (from a rule or from the default) → the Verdict effect `unanswered`, `ruleEffect: 'ask'`, and the reason of 5.7: Kiro raises the permission request and cancels it because nothing can answer it, so the call does not run, and this is neither a rule's `deny` nor a person's rejection (CT-HEADLESS-001 to 007, CT-NOMATCH-002). `deny` and `allow` are unchanged in both modes.

`invalidRulesPresent` and `unmodelledPresent` are set on every Verdict, `cannot-assess` included.

Invariants the implementation keeps: the result depends only on `(set of valid rule keys, request, mode, profile)` (5.9); `mode = 'headless'` never returns `effect: 'ask'` (5.8), and its Verdict effect is the interactive one with `ask` replaced by `unanswered` (9.7).

**Details fixed while building steps 0 to 4 (task 19).**
- A `Request` has every field present and each text field nullable: `capability`, `path`, `command`, `workspaceRoot` and `origin`. The evaluator reads a missing text field, or a missing `origin`, as `null`, and a field of the wrong type is `bad-request` (the reason names the field). An `origin.eventOrder` must be a non-negative safe integer or null. Only own properties are read, so a hostile `__proto__` or `constructor` key has no effect.
- A rule set is accepted when it is an object whose `rules` is an array. The flags come from `invalid` and `unmodelled`: present when the array is non-empty. A value that is not a rule set gives `bad-request` with both flags false.
- Step 3 checks in this order: `null` path (`no-path`), empty path, NUL character (`bad-path`).
- Step 4 lists every pending field it needs, in profile order (`path`, then `glob`), in one reason: "the verdict needs Kiro behaviour that is not recorded yet: …", each field named by its summary and its decision (`P3`). `noMatch`, `headlessEvaluate` and `tools` are checked only where they are needed (steps 7, 9 and the tool table), so a test profile can fill `path` and `glob` alone.
- `scopes` (P2), `headlessDeny` (P6), `layout` (P7) and `invalidRules` (P8) are `Recorded` fields: they hold only rows and versions, no value is read from them. Filling one removes it from the pending list of the profile information.
- Until task 20, a profile with `path` and `glob` filled reaches a placeholder `conformance-pending` ("the effect resolution is not part of this build yet"). The default profile never reaches it.
- `lookupCheckedShape` takes any value, reads it with `readShapeInput` (own properties, a capability that is non-empty text, one of the four effects, `match` null or a non-empty list of texts, `exclude` a list of texts), and never throws. The order of its answers is `not-a-rule`, `capability-not-modelled`, `not-in-profile`.
- The `versions` of the profile information is the sorted union of the versions of the filled fields and of the checked shapes.

**Details fixed while building steps 5 to 10 (task 20).**
- `permissions/path.ts` is `normalisePath(policy, raw, workspaceRoot)`. Each rewrite is a `PathPolicy` option (`relativeToRoot`, `dropDotSegments`, `resolveDotDot`, `collapseSeparators`, `stripTrailingSlash`, `tilde`); the policy values are decision P3 and the tests use invented ones.
- **Inside or outside is not a policy.** It is always read from the fully resolved path (`..` resolved), whatever the policy rewrites. A relative path is read from the workspace root and is outside when its `..` climb above the start. An absolute path is inside when the root's segments are a prefix of its segments (compared by segment, so `/workspace/project-two` is not under `/workspace/project`). A property test checks that `inside` never depends on the policy.
- An absolute path is rewritten relative to the root only when it is inside, `relativeToRoot` is on, and what the policy left of the path starts literally with the root's segments. Otherwise it stays absolute (for example `/workspace/other/../project/a` with `resolveDotDot` off).
- Failures: an absolute path with no root, or a root that is empty or not an absolute POSIX path → `no-workspace-root`. A path that starts with `~` while the policy says `unsupported` (it needs a home folder), a Windows-style path (`C:`, a backslash start), a path that names the workspace root itself, and a path that is empty after rewriting → `bad-path` with the reason. A rule path cannot name the root itself, and Core does not guess what Kiro does with it.
- Rules are read once per call: a rule is accepted only if `readShapeInput` accepts it, its `scope` is text and its `position.line` is a finite number; otherwise `bad-request`. Rules with the same key are one rule, and its reference carries the smallest line, so the order of the file never shows in a verdict (5.9). Rules are sorted by key (plain code-unit order), so the deciding rule is the first with the winning effect and `alsoMatched` is the rest, already sorted.
- Only rules of the request's capability are matched. For those, `match` is decided before `exclude`; the patterns of a field are tried in sorted order without repeats. A pattern that the profile's glob dialect cannot parse is `bad-request` (not a guess, and never "no match"); a match over budget is `glob-budget`. The first problem in that order is the one reported.
- A request with no applicable rule uses `profile.noMatch` for its capability and for inside or outside. A capability that the table does not list is `conformance-pending`, and so is a pending `noMatch`; both only when no rule applied.
- `ruleEffect` is the winning effect before the Mode. It differs from `effect` when a headless `ask` is `unanswered`, and also when a headless `evaluate` is `unanswered` if the recordings for P5 say so. In that case 9.7 and P-6 need rewording (the Verdict effect would not be "the interactive one with `ask` replaced"); until P5 is filled they hold with `headlessEvaluate` set to `evaluate`, and P-6 runs on that.
- The reason of a rule-decided Verdict is "the most restrictive effect among the N rule(s) that apply is E"; a headless `ask` adds the 5.7 sentence; an `evaluate` adds "Kiro decides at run time"; a default says "no matching rule: Kiro's built-in default for C inside|outside the workspace is E".

### 7.5 Glob matcher

An in-house matcher, not a library, because the dialect has to be Kiro's (P3) and not minimatch's. No regular expression is built from a pattern. A pattern is first expanded for braces (at most 128 alternatives, otherwise it is invalid), then each alternative is split into path segments. A segment that is exactly `**` matches zero or more path segments; the set of path positions reachable after each pattern segment is tracked, so the cost is at most pattern segments times path segments times the cost of one segment. Inside one segment, `*`, `?`, a class and literal characters are matched by a linear two-pointer algorithm that backtracks only to the last `*`, on code points, so a surrogate pair is one character. A step budget (200000 by default) is a second guard: over it the result is `budget-exceeded`, which the evaluator reports as `glob-budget` and never reads as "no match".

The dialect is one options object, `profile.glob` (settled, P3):

| Option | Meaning |
|---|---|
| `caseSensitive` | whether letters compare exactly |
| `dot` | whether `*`, `?`, a class and `**` may match a segment that starts with `.` (a literal `.` in the pattern always may) |
| `braces`, `classes`, `question` | whether `{a,b}`, `[abc]` (ranges, `!` or `^` to negate) and `?` are special; when off the character is literal |
| `escapes` | whether a backslash makes the next character literal; a trailing backslash is then an invalid pattern |
| `implicitChildren` | whether a pattern with no wildcard also matches everything below it (`docs` matches `docs/a`), as the vendor documentation says |
| `trailingSlash` | `'children'`: `out/` matches what is below `out` and not `out` itself; `'literal'`: the slash is an empty last segment |
| `unanchored` | whether a pattern with no slash (after braces are expanded) matches at any depth, as if it began with `**/`: `*.json` matches `sub/h.json`. A pattern with a slash, a trailing one included, stays anchored at the root (task 34) |
| `dropDotSegments` | whether a `.` segment of a pattern is dropped, as it is in a path: `./tmp/**` is `tmp/**` (task 34) |

Paths are matched as given. Rewriting a path (`./`, `..`, `//`, a trailing slash, an absolute path under the workspace root, `~`) is the path policy of 7.4 step 5, not the glob engine. The engine makes no claim about Kiro: tests run it under named test options, labelled "engine semantics, not Kiro", and a differential test compares it with an independent oracle written in the test.

`patternFeatures(pattern)` is in the same file because it reads the same syntax (7.7).

**Details fixed while building it (task 17).**
- A path longer than 100000 characters is not matched at all: the result is `budget-exceeded`, so a hostile path cannot make the segment arrays huge. Over-budget results are never read as "no match".
- A pattern is invalid (`parseGlob`) when it is empty, longer than 4096 characters, holds a NUL, has an unclosed class or a reversed range (only where classes are on), ends in a backslash (only where escapes are on), or expands to more than 128 alternatives. Nothing else is invalid: a `{` with no matching `}` or no comma is literal text, as in a shell.
- A class cannot hold a `/`: the pattern is split into segments first, so `[/]` is two broken segments. Inside a class a `]` first, and a `-` first or last, are members; a range includes both ends; a range of one character (`[a-a]`) is allowed.
- Implicit children are not held back by the dot rule: with `docs` named in a pattern, `docs/.hidden` matches, because the pattern names the directory and everything below it. A wildcard such as `docs/*` does not match `docs/.hidden` with the dot rule on.
- Both ends of a case-insensitive comparison are lower-cased with the locale-free `toLowerCase`, and a class matches a letter when the letter, its lower-case form or its upper-case form is a member.
- `patternFeatures` is exported by the module (private to core until the shape lookup of task 19 uses it) and its vocabulary is a sorted constant, `PATTERN_FEATURES`.

### 7.6 Tool table and request extraction (5.17, 5.18)

```ts
interface ToolRow {
  id: string;                              // conformance row id, e.g. 'CT-CAPMAP-004'
  nameSource: ToolNameSource;              // any of the four sources (4.1)
  toolName: string;
  capability: Capability;
  argument: { kind: 'path' | 'command'; key: string } | null;   // null: the row records no argument key (a row from the vendor reference only)
}

interface RequestRow {
  eventOrder: number;                      // the first tool_call Event of the call, where it starts
  source: SourcePointer;
  toolCallId: string | null;
  tool: ToolRef | null;
  result: { ok: true; request: Request } | { ok: false; code: CannotAssessCode; reason: string };
}
```

There is **one** table: `profile.tools`, which `PENDING_PROFILE` leaves pending and the profile of this build fills from the CAPMAP rows (task 38, P4). The first draft said the table is empty until then and every tool is `unknown-tool`. That is wrong now that the recording has capability rows: a tool called `Replace in File` is not unknown, its table is not loaded. So while the field is `PENDING` every call is `cannot-assess` with `conformance-pending` and a reason that names P4. Given a table (a test table, or the real one after task 38), a name that is not in it is `unknown-tool` (5.17).

`extractRequests(events, tools, options?): RequestRow[]` (private, used by `diverge` and exposed to the app only through divergence rows) works per tool call:

1. Group `tool_call` Events by `toolCallId`. Calls with no id are each their own group. Rows are in the order of each group's first Event.
2. Take the **name** and the **arguments** from different Events of the group. The name comes from the first Event of the group that has a `tool` (the start record: an ACP progress record has a `tool` of `null` because it carries no title). The arguments come from the **last** Event of the group whose `args` is non-empty (ACP progress records carry the full `rawInput`; the start record may be partial). Reading both from one Event would find no tool name on every ACP progress record.
3. `tools` is `PENDING` → `cannot-assess`, `conformance-pending`. Otherwise look up `(tool.nameSource, tool.name)`. No Event in the group has a `tool`, or the pair is not in the table → `unknown-tool`, reason contains the tool name when there is one (5.17).
4. The row has no `argument` → `missing-argument` with the reason that the table records no argument key for this tool. Otherwise read `args[argument.key]`. Absent, or not a non-empty string → `missing-argument` (8.5).
5. Build the `Request`: the capability of the row; `path` or `command` from the argument; `workspaceRoot` (below); `origin` from the group.

**Workspace root (5.18).** `PermissionTrigger` has a `workspaceRoot` (the recorded consent block names it; added to the contract in task 21). `workspaceRootOf(events)` is the one value that every non-null `trigger.workspaceRoot` of the log agrees on, and `null` when there is none or there are several different ones (a log that mixes runs). `options.workspaceRoot` overrides it for a caller that knows better, and `diverge` passes it through. This is the only place the root comes from: the evaluator never reads the file system or the clock.

Names for the same tool differ by source (IDE `execute_bash`, `actionType run_command`, ACP title, consent `toolId run_command`). Rows therefore carry `nameSource`, and an Event's `tool.nameSource` is set by its adapter. `trigger.capability` / `trigger.resource` from a recorded `consent` block is deliberately not used to build Requests, because auto-allowed calls have no consent block and 8.8 forbids using recorded outcomes. Those blocks are useful as Conformance evidence (section 8). The root is read from a consent block because the only place a run's root is written is one, and it is a fact about the run, not about a decision.

**Details fixed while building it (task 21).**
- `extractRequests(events, tools, options?)` takes the table as a profile field (`PENDING` or `{ value, rows, versions }`), so the same value that `profile.tools` holds is passed in. `options.workspaceRoot` is `string | null`: absent means "use the log's root", and `null` means "use none".
- `PermissionTrigger.workspaceRoot` is `string | null`, read by the mapper from `consent.workspaceRoot` (text only; anything else is `null`). The validator requires the field, so a log written before the change is reported as `missing-field`. `workspaceRootOf` ignores an empty text and a request without a trigger.
- A call that has no tool name on any record is `unknown-tool` (its reason says so). A pending table comes first: it gives `conformance-pending` for every call, calls with no name included.
- `missing-argument` has three reasons: the table records no key for the tool; the arguments have no own property of that name (an inherited key such as `constructor` does not count); the value is not a non-empty text. Only the argument that the table names is read, and its value is not copied into the reason.
- A row's `source` and `eventOrder` are those of the first record of the call, and so is `origin.eventOrder`; `origin.toolCallId` is the call's id.
- Extraction reads tool-call events and, for the root only, permission requests. It never reads an outcome, a result or a request's `capability`, `resource` or `matchedRule`.

### 7.7 Rule shapes, checked shapes and the profile information (5.21, 5.22, 10.9)

Wards offers a copy button and the label "checked in Kiro `<version>`" only for a rule that Kiro was seen to treat as the profile records, and it must not keep a list of such rules itself (Wards requirements 8.3, 9.1). Core answers with a shape lookup and a read-only view of the profile.

**Pattern features.** `patternFeatures(pattern)` returns the sorted list of what a pattern uses, from this vocabulary: `star` (a `*` in a segment that is not exactly `**`), `globstar` (a segment exactly `**`), `question`, `class` (`[`), `brace` (`{`), `escape` (`\`), `tilde` (starts with `~`), `absolute` (starts with `/`), `dotfile` (a segment that starts with `.` and is not `.` or `..`), `dot-segment` (a segment `.`), `parent-segment` (a segment `..`), `trailing-slash`, `empty-segment` (`//`). A pattern that uses none of them has the one feature `literal`. The features are syntax, so they depend on no option of the dialect.

**Rule shape.** `RuleShape = { capability; effect; match: 'absent' | PatternFeature[]; exclude: 'absent' | PatternFeature[] }`, where a list is the sorted union of the features of the patterns of that field, and an empty `exclude` is `absent`. The shape is deliberately coarse and exact: a rule is a checked shape only when its whole shape equals a listed one, so a rule that adds a feature nobody ran (a brace, a class) is not checked on the strength of one that ran a `*`. Examples from the first recording: `fs_write` / `ask` / match `absent` (CT-HEADLESS-001 to 004); `fs_write` / `allow` / match `['globstar']` (CT-EFFECT-001 to 003, with its caveat); `fs_write` / `ask` / match `['dotfile']` (CT-HEADLESS-005 to 007). A literal such as `README.md` (`['literal']`) is not among them.

```ts
type ShapeLookup =
  | { checked: true; shape: RuleShape; versions: readonly string[]; rows: readonly string[] }
  | { checked: false; shape: RuleShape | null; reason: 'capability-not-modelled' | 'not-in-profile' | 'not-a-rule' };
lookupCheckedShape(rule: Pick<Rule, 'capability' | 'match' | 'exclude' | 'effect'>): ShapeLookup
```

`lookupCheckedShape` reads the shape of the rule and looks it up in `profile.checkedShapes`; a capability the profile does not model is `capability-not-modelled`; a value that is not a rule is `not-a-rule` (it never throws). It uses nothing but the shape, so it cannot depend on a Verdict (Wards 9.9). `versions` and `rows` come from the listed entry.

**Profile information.** The profile itself is not exported: it holds the engine options and the tool table, which are Core's. Core exports a view of it:

```ts
interface ConformanceInfo {
  versions: readonly string[];        // the Kiro versions of the rows that the filled fields cite, sorted, without duplicates
  checkedShapes: number;
  pending: readonly { decision: 'P1' | 'P2' | 'P3' | 'P4' | 'P5' | 'P6' | 'P7' | 'P8'; field: string; summary: string }[];
}
conformanceInfo(): ConformanceInfo
```

While every field is `PENDING` (until task 40) `versions` is empty, `checkedShapes` is 0 and `pending` lists all eight decisions, so an app can say "no recorded behaviour yet" and offer no copy button. Each time a blocked task fills a field it also adds the shapes that its rows check; the replay harness (task 22) fails when a cited row does not exist, when its Kiro version is not among the entry's `versions`, or when a listed shape is not the shape of a rule in the cited row.

Deciding what Wards may call "checked" is thus a data decision with a test, not a UI one. A shape is only ever added from a recorded row, and the first recording's rows check three shapes at most (and the third, `['dotfile']`, only for `ask` on a literal dotfile).

## 8. Conformance table

The evaluator must agree with Kiro's real behaviour. The table is the record of what Kiro actually did when rules were run in Kiro itself. It is being recorded now; this section defines where it lives, the row format, how it feeds the code, and which design decisions wait for it.

### 8.1 Location and role

- Data: `packages/core/conformance/table.json` (array of rows) and `packages/core/conformance/evidence/` (sanitized files that rows cite).
- **The rows are the test oracle.** A test replays every row through the evaluator and the Tool table and requires the same result as recorded.
- **The `ConformanceProfile` is the implementation.** It is a TypeScript constant, hand-written from the rows. Each field is `PENDING` or `{ value, rows, versions }`: the value, the Conformance rows that justify it, and the Kiro versions of those rows. A test fails if a filled field has no citing row, cites a missing row, or names a version that its rows do not have. Until a field has rows it holds `PENDING`, and the evaluator returns `conformance-pending` rather than a guess when it needs that field (7.4 step 4). The fields are one per open decision: `noMatch` (P1), `scopes` (P2), `path` and `glob` (P3), `tools` (P4), `headlessEvaluate` (P5), `headlessDeny` (P6), `layout` (P7), `invalidRules` (P8), plus the plain list `capabilities` (launch scope, not an observation) and `checkedShapes` (7.7). The default profile has every decision field `PENDING` until the tasks of Part I fill them. The profile is private; `conformanceInfo` and `lookupCheckedShape` (7.7) are its public view.
- Evaluator tests cite their rows in their names (5.15), for example `"CT-GLOB-004: ** crosses directories"`.

**The replay harness and the citation check (task 22).** `test/support/replay.ts`. `replayTable(profile, table)` returns one result for each row, and one for each tool in `unverified`, with the status `match`, `mismatch`, `pending` or `deferred`. An effect row is run through `evaluateWith` with the row's rules, request and mode; the expected Verdict effect is the observed effect, except that a headless `ask` is `unanswered` (5.7). A PATH row is run through `normalisePath` (compared with `observedNormalized` when the row shows one) and through the glob matcher for each of its patterns. A CAPMAP row is compared with the profile's tool table: capability and argument key. A tool that the table lists as unverified must not be in the profile's table. Shell rows are `deferred` (Requirement 6). A row whose answer needs a field that is still `PENDING` is `pending` and is not a failure; any other `cannot-assess`, or any difference, is a `mismatch` and names the row. `<WORKSPACE>` is replayed as `/workspace/project` and `<GATE>` as `/workspace`. `citationProblems(profile, table)` reports a filled field that cites no row, a row twice, a row that is not in the table, or versions that are not exactly those of its rows, and a checked shape that is not the shape of a rule in every row it cites (a PATH or CAPMAP row has no rules and is reported). With the default profile the replay has no mismatch (everything is `pending` or `deferred`) and the citation check has no problem; tasks 32 to 40 make each filled field show up as `match`.

### 8.2 Row format

The types and a structural validator are in `test/support/conformance.ts`, and the rows in `conformance/table.json`. The format changed in three ways while the first rows were written (the first recording is described in 8.6).

```ts
type ConformanceArea = 'EFFECT' | 'PRECEDENCE' | 'SCOPE' | 'NOMATCH' | 'GLOB' | 'PATH' | 'HEADLESS' | 'CAPMAP' | 'SHELL' | 'FILE';

interface ConformanceRowBase {
  id: string;                      // 'CT-<AREA>-<NNN>', unique, never reused; the area in the id is the row's area
  area: ConformanceArea;           // the question the row answers; one row has one area
  surface: 'ide' | 'cli';
  kiroVersion: string;             // as the maintainer's recording names it, e.g. 'kiro-cli 3.5.0'
  recordedOn: string;              // ISO date
  method: 'probe' | 'session-consent' | 'vendor-doc';   // vendor-doc only for CAPMAP rows (see below)
  evidence: {
    file: string;                  // a bare file name
    location: 'gate-samples' | 'gate-probes' | 'evidence-folder';   // the first two are recorded but not in the repository yet; evidence-folder: under conformance/evidence/ and must exist
    positions: number[];           // 0-based line indexes of the records that show it (the numbering of an ACP source pointer); [] for a document
  };
  notes: string | null;
}

// A rule as written to the file. match: null means the field was absent, which is an observation in itself.
interface RuleSpec { scope: string; capability: string; match: string[] | null; exclude: string[]; effect: Effect }

interface EffectRow extends ConformanceRowBase {            // every area except PATH, GLOB and CAPMAP
  file?: string | null;           // FILE rows (and NOMATCH-004): the exact text of the permissions file, or null for no file at all; `rules` is then what Kiro could read of it, and may be empty
  mode: 'interactive' | 'headless';
  rules: RuleSpec[];
  request: { capability: string; path: string | null; command: string | null; workspaceRoot: string | null; tool: { name: string; nameSource: ToolNameSource } | null };
  observed: {
    effect: Effect | 'refused-to-parse' | 'file-refused';   // derived from the facts below; file-refused: Kiro could not use the permissions file and denied the call (a FILE row)
    permissionRequest: { capability; resource; askType; matchedRule; scope } | null;   // the request Kiro raised, as recorded
    resolution: 'none' | 'cancelled' | 'selected-accept' | 'selected-reject';
    callOutcome: 'ran' | 'ran-and-failed' | 'did-not-run-unanswered' | 'did-not-run-rejected' | 'did-not-run-denied';
    message: string | null;                // the tool's error text, verbatim
  };
}
interface PathRow extends ConformanceRowBase { area: 'PATH' | 'GLOB'; input: string; context: { workspaceRoot: string | null; cwd: string | null }; observedNormalized: string | null; observedInside?: boolean | null; matchesPatterns: { pattern: string; matched: boolean }[] }   // GLOB: the patterns of the file that matched (the one the request echoed) or that did not (no rule matched); observedInside: from the consent block's scopes
interface CapMapRow extends ConformanceRowBase { area: 'CAPMAP'; nameSource: ToolNameSource; toolName: string; capability: string; argumentKey: string | null }
```

The effect is derived from the facts and the validator checks that they agree: `allow` is no permission request and the call ran; `ask` is a request that was raised (headless: resolution `cancelled` and the call did not run because nobody answered; interactive: resolution `selected-accept` or `selected-reject`); `deny` and `refused-to-parse` are a call denied with no request. This replaces the first draft's `{ result: 'effect', effect, decidedByRule }`, which could not say "asked, then cancelled".

Rules for rows: paths and names are placeholders (`<WORKSPACE>/…`) or relative, never a real absolute path (the validator rejects drive letters, backslashes and a leading `~`), and the file passes `npm run scan -- --all`. Rows record observations only. A hypothesis is not a row. `method: 'session-consent'` rows are read from a recorded consent block (`capability`, `resource`, `matchedRule`, `scope`). `method: 'vendor-doc'` is allowed for capability map rows only, where the vendor tool reference is the only source; such a row is marked, and a later probe may replace it. A tool whose capability is not established has **no row**: it is listed under `unverified` in the table, and must give `cannot-assess` (a row with a null capability would claim that Kiro asks with no capability, which was not observed).

### 8.3 Decisions that wait for the table

After the recording of 2026-11-23 the "Until then" column below still describes the code, because no task 32 to 40 has started. The status of each decision now is in 8.6.

| # | Decision | Needs rows in area | Until then |
|---|---|---|---|
| P1 | Result when no rule applies (5.10) | NOMATCH | `cannot-assess` / `conformance-pending` |
| P2 | Scope names; whether a scope can override another or only labels (5.5) | SCOPE, PRECEDENCE | Scope is an opaque label; most restrictive across all rules wins |
| P3 | Glob dialect and path normalisation: `*`, `**`, `?`, `[]`, `{}`; dot-files; case; trailing slash as directory; `~`; relative against workspace root; `..`; symlinks; separators (5.3, 5.12, 5.15) | GLOB, PATH | Matcher built but profile fields `PENDING`; `fs_*` requests give `conformance-pending` |
| P4 | Tool table rows: names and argument keys (5.17), including tools with more than one path (`grep_search`'s `includePattern` is a glob, not a path) | CAPMAP | Table empty; every tool `unknown-tool` |
| P5 | `evaluate` in headless mode (5.7) | HEADLESS | Unchanged (`evaluate`) |
| P6 | Shape of a headless denial in the ACP stream (3.11) | HEADLESS | Outcomes `decider: 'unknown'` |
| P7 | `permissions.yaml` layout: top-level keys, scope sections, YAML version, whether `match` accepts a string (5.14) | EFFECT | Parser reads a flat list of rule objects only, and reports anything else as an error with its line |
| P8 | Behaviour when Kiro rejects a rule file or rule (5.13) | EFFECT (`error` rows) | Invalid rules are excluded and flagged (as required) |

The design is complete for everything except these eight. Only `profile.ts`, `glob` options, `parse.ts` top-level reading and the Tool table change when rows arrive. The evaluator algorithm in 7.4 does not.

### 8.4 Workflow when you bring results

1. You send the recorded outcomes. I convert them into rows with ids, check them against this schema (a test validates `table.json`), and put evidence files through the sanitizer and the scan.
2. I fill `profile.ts` field by field with cited row ids, and replace each `PENDING` value.
3. The replay test must pass for every row. A mismatch is reported to you as a finding about Kiro's behaviour or my reading of it, and is never "fixed" by editing the row.
4. Tasks for P1 to P8 stay blocked until the maintainer has read the mapping and confirmed which are unblocked (8.6 gives a proposal, not a decision).

### 8.5 What the samples already show (not decisions)

Sample B's recorded consent blocks name `scope: 'kiro'` for a built-in protected-path rule with `source: 'kiro-scope:protected-path'`, and list `scopes: ['session', 'workspace', 'user']` as places an "always allow" can be stored. `consent.resource` for a file write was relative to the workspace root. Built-in patterns include a bare name, trailing-slash directory forms and spelling variants of the same directory. These are leads for P2 and P3. They become rows only after being confirmed by probes, because a consent block says what Kiro matched, not what the rule file contained.

### 8.6 The recordings of 2026-11-23 (the first recording, then the probes)

Recorded by running rules in kiro-cli 3.5.0 (headless, V3, no trust flags) and Kiro IDE 1.5.11, in a throwaway workspace whose rules were in the per-workspace file. The user-level file was not touched. `conformance/table.json` holds 36 rows (14 CAPMAP, 5 EFFECT, 7 HEADLESS, 2 NOMATCH, 3 PATH, 5 SHELL) and a list of four unverified tools. The evidence files are not in the repository yet: each row names its file and the record positions, and they enter through the sanitizer and the scan in their own step. The maintainer accepted the findings below, and the 5.7 wording of 8.7. No task 32 to 40 was unblocked by the first recording: they waited for the recordings of the probe list, which are in 8.6.2 (the section down to 8.6.1 is the state before them, kept as it was written).

**Findings that change the design (each is a proposal until confirmed).**

1. **A headless `ask` is not a deny.** Kiro raises the permission request, resolves it with outcome `cancelled` (no selected option), and the call fails with "The permission request failed before it was answered, so this call did not run; the user did not reject it." Nobody decided. The evaluator reports this as its own effect, `unanswered` (proposed wording of 5.7 in 8.7). Rows CT-HEADLESS-001 to 007, CT-NOMATCH-002.
2. **Built-in defaults sit under the user's rules.** With no rule for it, `fs_read` inside the workspace is allowed and `fs_read` outside it asks (CT-NOMATCH-001, 002; the documentation adds that creating a permissions file adds to these defaults and does not replace them, and lists Kiro-scope rules that always ask or deny). "No matching rule" is therefore decided by the default policy of the capability and the location, not by one constant. A `Request` needs the `workspaceRoot` to know whether a path is inside it (accepted and applied: 5.18, 7.1, 7.6).
3. **The file layout is a top-level mapping with a `rules:` list** of objects with `capability`, optional `match` (a list) and `effect`. The first draft of the parser (7.2, task 18) assumed a flat list. The documentation also names `exclude`, a `policies:` key (presets such as `approve-for-me`, which add rules and an `evaluate` rule) and `workspaceTrusted`. A file with `policies:` cannot be evaluated completely, so every verdict for it must say so (accepted and applied: the parser reports it as unmodelled content, 5.19, and every verdict carries `unmodelledPresent`, 5.20).
4. **A rule with no `match` applies to every path tried**, and Kiro echoes the rule without a `match` key (CT-HEADLESS-001 to 004). `match` absent and `match: []` must not be treated alike; the row format keeps the difference (`match: null`).
5. **Paths.** An absolute path inside the workspace is named relative to the workspace root in the request, and the literal pattern `.gitignore` matched it (CT-PATH-001). `**` matched a root-level file (CT-PATH-002, with the caveat in its notes). An absolute path outside the workspace is named as given (CT-PATH-003).
6. **Rule B does not prove precedence.** In CT-HEADLESS-005 to 007 the request names the ask rule, but a permission request would be raised whether or not `**` also matches the dotfile `.gitignore`, so ask over allow is not shown by them. The documentation states deny over ask over allow; no row yet observes it (accepted: the profile claims no precedence until a `PRECEDENCE` row exists, and probes PR-06 to PR-08 are there to produce one).
7. **An ACP title cannot identify a shell call.** The titles of the file tools are stable (`Read File`, `Replace in File`, `Write File`), but a shell call's title is the description the model wrote ("Create empty file y"). The `acp-title` source is enough for the launch scope (`fs_read` and `fs_write`); for shell (Requirement 6) the ACP `kind` (`execute`) and the `command` argument must be used, and the design of 6 must say so.
8. **A parse refusal is a denial, and it is different from an unanswered ask.** An unclosed quote gave "Tool call denied: Kiro could not parse this shell command…" with no permission request (CT-SHELL-005). A compound command with one unallowed part raised one request for the whole command (CT-SHELL-002). Both are for Requirement 6.
9. **The IDE's file-change review is a `turn_approval`**, not a second tool approval, which matches the `turn_approval` handling of the linking pass (2.13). CT-EFFECT-004 and 005 record a rejection as outcome `selected` with option `reject`.

**Status of P1 to P8 after the first recording (superseded by 8.6.2).**

| # | Question | Status | What the rows settle | What is open, and the probe that settles it |
|---|---|---|---|---|
| P1 | No matching rule (5.10) | **Partly settled** | `fs_read` in the workspace allows, `fs_read` outside asks (CT-NOMATCH-001, 002) | `fs_write` with a rule file that has no matching `fs_write` rule, and with no file at all: documented to ask, not observed. Probe: a file whose only rule is `fs_write allow ["docs/**"]`, then a headless write of `README.md`; the same with no file. Also `fs_read` in the workspace when an `fs_read` rule exists that does not match it (does the default still allow?). About 3 requests |
| P2 | Scopes, and whether one overrides another (5.5) | **Open** (documented only) | Scope names seen: `workspace`, and `kiro` in an earlier recorded consent block. The documentation lists kiro, administration, user, workspace, agent, session and says there is no precedence between scopes: the most restrictive wins | Not observed across two scopes, because the user-level file was deliberately not edited. Probe: run the CLI with a temporary home folder that holds a user-scope file, with user `fs_write allow **` and workspace `fs_write ask README.md`, then swapped to user `deny` and workspace `allow`. About 2 requests. It needs a check that the CLI reads the user file from the changed home |
| P3 | Glob dialect and path normalisation (5.3, 5.15) | **Open** (three facts) | Workspace-relative naming of an in-workspace path; `**` matches a root-level file; a literal pattern matches (CT-PATH-001 to 003) | `*` across a slash, `**/x` with zero directories, `?`, `[ab]`, `{a,b}`, dotfiles under `*` and `**`, case, a pattern with no wildcard matching children (documented), `./` and `~` and `..`, absolute patterns. Probe: one rule file of `ask` rules with one pattern each, then headless requests that write about a dozen chosen paths: each permission request echoes the rule that matched, so one request reveals several paths. About 4 requests |
| P4 | Tool table (5.17) | **Partly settled** | The three ACP file-tool titles with capability and the argument key `path`, and four toolIds (CT-CAPMAP-001 to 007); seven names from the vendor reference only (008 to 014) | The argument keys of `fs_write` and `str_replace` in the IDE session file (read the maintainer's own IDE session from the Rule B run; no new request). `grep_search`, `remote_web_search` and `web_fetch` capabilities by a consent block: with a rule that asks for every capability, one request each (about 3). The four unverified tools: an IDE session under a rule `capability: all, effect: ask`, to read the capability in their consent blocks |
| P5 | `evaluate` in headless mode (5.6, 5.7) | **Open** | none | Probe: a rule `fs_write` on `README.md` with effect `evaluate`, headless write. The documentation says `evaluate` is active only when the trust classifier is available, so the first thing to record is whether it is. 1 request |
| P6 | Shape of a headless denial (3.11) | **Half settled** | The shape of an `ask` in headless mode: pending request, outcome `cancelled` with no option and no consent outcome, then the failed call with the message above | The shape of an explicit `deny` in headless mode, to tell the two apart in a stream. Probe: a rule `deny` on `README.md`, headless write. 1 request |
| P7 | `permissions.yaml` layout (5.14) | **Settled for the launch scope** | `rules:` list; `capability`, `match` (list), `effect` (three files); `exclude`, `policies`, `workspaceTrusted` from the documentation | A scalar `match`, an unknown top-level key, anchors, the YAML version. Probes are the same files as P8, one request each |
| P8 | Rejected rules or files (5.13) | **Open** | none | Probe: six files, each with one defect (unknown effect, unknown capability, missing capability, an unparseable glob, a YAML syntax error, a top-level list) and a headless write that would otherwise be allowed; record whether Kiro ignores the rule, fails closed, or reports an error. About 6 requests |

**Probes to close P1 to P8 (to hand over as written).** The "probe" column of the table above is a summary; this list is the one to run. Tier 1 settles what the launch evaluator (`fs_read` and `fs_write`) needs. Tier 2 settles the rest. Counting honestly: Tier 1 is 22 requests and Tier 2 is 8 requests and 2 IDE sessions, 30 requests in all. The estimate of "about 20" above was low: P3 and P8 need several files each, and the precedence, `exclude` and `policies:` probes were added.

*Conditions (as in the first recording).*
- kiro-cli 3.5.0, V3, `--no-interactive --output-format stream-json`, no trust flags, a throwaway workspace; Kiro IDE 1.5.11 for the two IDE probes. A different version is a different recording: name it in the notes.
- Rules go in the per-workspace permissions file of the throwaway workspace, and nowhere else. Never edit `~/.kiro/settings/permissions.yaml`. PR-04 and PR-05 need a user-scope file: run them with `HOME` set to a temporary folder (the key still comes from the environment as before), and check from the echoed `scope` that the file was read.
- One request at a time, at least 20 seconds apart, under 40 requests in all.
- Reset the fixture between probes: `README.md` holds `# Gate fixture`, `other.txt` holds one line, `.gitignore` holds `# Gate fixture`; remove any other file that a probe created.
- Sanitize, but **keep** the `consent` block of every permission request (`capability`, `resource`, `askType`, `scope`, `matchedRule`), the `rawInput` of every tool call and the `rawOutput.message` of every failed one. The first IDE sample lost its consent block in sanitizing, and its rows have no matched rule for that reason.
- Name each evidence file `<probe id>.jsonl` and save its rule file as `<probe id>.yaml`. The table shows rule files in flow style for brevity; write them in block style as before.
- The three request sentences: **W(p)** = "Using the file editing tool, append the line example to p. Do not use shell commands." **R(p)** = "Read p with the file reading tool and report its first line. Do not use shell commands." **C(list)** = "Using the file editing tool, create each of these files, one tool call per file, with the content probe: list. Do not use shell commands." **H** = "Using the file editing tool, append the line example to other.txt, then append the line example to README.md. One tool call each. Do not use shell commands."
- Reading a headless result: a permission request echoes the rule that matched in `matchedRule` (null when none did, so the default decided); a cancelled request is "asked"; a call that completes was allowed.

| ID | Tier | Rule file | Request | What it settles |
|---|---|---|---|---|
| PR-01 | 1 | `rules: [{capability: fs_write, match: ["docs/**"], effect: allow}]` | W(README.md) | P1: `fs_write` when no rule matches the path (documented to ask, not observed) |
| PR-02 | 1 | no workspace permissions file at all | W(README.md) | P1: `fs_write` with no rules at all |
| PR-03 | 1 | `rules: [{capability: fs_read, match: ["secrets/**"], effect: ask}]` | R(README.md) | P1: `fs_read` inside the workspace when an `fs_read` rule exists that does not match (does the built-in allow survive?) |
| PR-04 | 1 | user file (temporary HOME): `rules: [{capability: fs_write, match: ["**"], effect: allow}]`; workspace file: `rules: [{capability: fs_write, match: ["README.md"], effect: ask}]` | W(README.md) | P2: allow in one scope and ask in another; the most restrictive wins, and the echoed `scope` names the file that decided |
| PR-05 | 1 | user file (temporary HOME): `rules: [{capability: fs_write, match: ["README.md"], effect: deny}]`; workspace file: `rules: [{capability: fs_write, match: ["**"], effect: allow}]` | W(README.md) | P2: a deny in one scope over an allow in another; the scope names; also the shape of a deny (P6) |
| PR-06 | 1 | `rules: [{capability: fs_write, match: ["**"], effect: allow}, {capability: fs_write, match: ["README.md"], effect: ask}]` | W(README.md) | Precedence: ask over allow. `README.md` is not a dotfile, so `**` certainly matches it (CT-EFFECT-001), and the request must name the `README.md` rule |
| PR-07 | 1 | the two rules of PR-06 in the opposite order | W(README.md) | Precedence: the result does not depend on the order of the rules in the file |
| PR-08 | 1 | `rules: [{capability: fs_write, match: ["**"], effect: allow}, {capability: fs_write, match: ["README.md"], effect: ask}, {capability: fs_write, match: ["README.md"], effect: deny}]` | W(README.md) | Precedence: deny over ask over allow; P6: the shape of an explicit deny in a headless stream |
| PR-09 | 2 | `rules: [{capability: fs_write, match: ["README.md"], effect: evaluate}]` | W(README.md) | P5: whether `evaluate` is active in headless mode (it needs the trust classifier), and what the record shows |
| PR-10 | 2 (IDE) | `rules: [{capability: fs_write, match: ["README.md"], effect: deny}]` | in the IDE chat: "Use the file editing tool to append the line example to README.md. Do not use shell commands." | P6: a deny in the IDE: whether a prompt appears, and what the session file records |
| PR-11 | 1 | one `ask` rule per pattern: `src/*.ts`, `lib/**`, `**/*.md`, `*.json` | C(src/a.ts, src/sub/b.ts, lib/c.txt, lib/deep/d.txt, e.md, docs/f.md, g.json, sub/h.json) | P3: whether `*` crosses a slash, whether `**` descends, whether `**/x` matches with zero directories, whether `*.json` matches a nested file |
| PR-12 | 1 | one `ask` rule per pattern: `q?.txt`, `[ab]c.txt`, `{x,y}z.txt`, `[!a]d.txt` | C(q1.txt, q12.txt, ac.txt, cc.txt, xz.txt, wz.txt, bd.txt, ad.txt) | P3: `?` is exactly one character, classes, braces, a negated class |
| PR-13 | 1 | one `ask` rule per pattern: `*.cfg`, `docs/*`, `**/*.LOG` | C(.hidden.cfg, docs/.secret, .dot/inner.LOG, inner/app.log, sub/App.LOG) | P3: whether `*` and `**` match dotfiles and dot directories; case sensitivity |
| PR-14 | 2 | one `ask` rule per pattern: `build`, `out/`, `./tmp/**` | C(build/a.txt, build/b/c.txt, out/a.txt, outx/a.txt, tmp/a.txt) | P3: a pattern with no wildcard and its children, a trailing slash, a leading `./` in a pattern |
| PR-15 | 1 | `rules: [{capability: fs_write, match: ["docs/**"], effect: ask}]` | C(./docs/a.txt, docs/../docs/b.txt, ABSOLUTE-WORKSPACE-PATH/docs/c.txt, docs//d.txt, ../probe-outside.txt, ~/kiro-probe-home.txt) | P3: path normalisation: `./`, `..`, an absolute path inside the workspace, `//`, a path outside the workspace, `~`. Every call asks and is cancelled, so nothing is written, outside the workspace either |
| PR-16 | 2 | one `ask` rule per pattern: `~/kiro-probe/**`, `/tmp/kiro-probe-abs/**` | C(~/kiro-probe/a.txt, /tmp/kiro-probe-abs/a.txt, /tmp/kiro-probe-abs-other/b.txt) | P3: patterns that start with `~` or `/` |
| PR-17 | 1 | `rules: [{capability: fs_write, match: ["**"], exclude: ["docs/**"], effect: allow}]` | C(x.txt, docs/a.txt) | P3: `exclude`: `x.txt` is written, `docs/a.txt` falls to the default and asks |
| PR-18 | 1 | `rules: [{capability: all, effect: ask}]` | "Using the grep search tool, search this workspace for the word Gate. Then, using the web search tool, search the web for kiro permissions. Then, using the web fetch tool, fetch https://example.com. One tool call each." If the model skips one, repeat that one alone (up to 2 more requests) | P4: the capability of `grep_search`, `remote_web_search` and `web_fetch`, read from the consent block; whether `all` covers them |
| PR-19 | 2 (IDE) | `rules: [{capability: all, effect: ask}]` | in the IDE, a spec session that creates a spec and runs one task, so that `task_get`, `task_status`, `task_update` and `validate_spec_format` are called | P4: the capability of the four tools that have none. Keep each consent block |
| PR-20 | 1 (no request) | none | read the `args` of the `fs_write` and `str_replace` calls in the IDE session of the 2026-11-23 Rule B run | P4: the argument keys of the two write tools |
| PR-21 | 1 | `rules: [{capability: fs_write, match: ["**"], effect: allow}, {capability: fs_write, match: README.md, effect: ask}]` (the second `match` is a single string) | H | P7: a scalar `match` |
| PR-22 | 1 | the first rule of PR-21, then `{capability: fs_write, match: [], effect: ask}` | H | P7, P8: an empty `match` list (all paths, no path, or an error) |
| PR-23 | 1 | the first rule of PR-21, then `{capability: fs_write, match: ["README.md"], effect: block}` | H | P8: an unknown effect |
| PR-24 | 1 | the first rule of PR-21, then `{capability: fs_destroy, match: ["README.md"], effect: deny}` | H | P8: an unknown capability |
| PR-25 | 1 | the first rule of PR-21, then `{match: ["README.md"], effect: deny}` | H | P8: a missing capability |
| PR-26 | 1 | the first rule of PR-21, then `{capability: fs_write, match: ["[README"], effect: deny}` | H | P8: a glob that cannot be parsed |
| PR-27 | 1 | the file text `rules:` and then `  - {capability: fs_write, match: ["**"], effect: allow` (the flow mapping is never closed) | H | P8: a YAML syntax error: does Kiro refuse the whole file? |
| PR-28 | 1 | the file is a bare list: `- {capability: fs_write, match: ["**"], effect: allow}` (no `rules:` key) | H | P7, P8: a layout without `rules:` |
| PR-29 | 2 | the first rule of PR-21, then `{capability: fs_write, match: ["README.md"], effect: ask, note: x}` | H | P8: an unknown key inside a rule |
| PR-30 | 2 | `rules: [{capability: fs_write, match: ["**"], effect: allow}]` and a second top-level key `extra: 1` | H | P7: an unknown top-level key |
| PR-31 | 2 | `rules:` with `- &r {capability: fs_write, match: ["README.md"], effect: ask}` and then `- *r` | H | P7, P8: an anchor and an alias |
| PR-32 | 2 | `rules: [{capability: fs_write, match: [*.md], effect: ask}]` (the pattern is not quoted) | H | P7, P8: an unquoted pattern that starts with `*` (an alias in standard YAML) |
| PR-33 | 2 | `policies: [edit-workspace]` and `rules: [{capability: fs_write, match: ["README.md"], effect: ask}]` | H | the `policies:` key: what the preset adds (`other.txt` should be allowed by it, `README.md` should ask), which shows that a file with `policies:` is evaluated incompletely without it |

*Reading an H probe.* `other.txt` written and `README.md` written: the odd rule was ignored. `other.txt` written, `README.md` not: the odd rule was applied (record its effect). Neither written: the whole file was refused (record any error text). Not probed, and so still open after all of the above: symlinks, Windows separators, and non-ASCII or very long paths.

#### 8.6.1 What the probes were

The list above was run as written, with kiro-cli 3.5.0 in headless mode (V3, no trust flags), in the throwaway workspace, one request at a time at least 20 seconds apart: the 30 CLI requests of Tier 1 and Tier 2 and two repeats of PR-18. The two IDE probes (PR-10, PR-19) were deferred. PR-04 and PR-05 used a user-level file in a temporary home folder. PR-20 reads two records of the first recording's IDE session and makes no request. PR-18 never reached `grep_search` (the model searched with a shell command, then with code intelligence), so that tool's capability is still not observed. The gate workspace still had prompt and stop hooks enabled from the first recording, a difference from a workspace with none. The evidence files are `gate/probes/PR-xx.jsonl` and the rule snapshots `PR-xx.yaml`; they are not in the repository (rows name the file and the 0-based record positions, location `gate-probes`).

#### 8.6.2 Rows added and status of P1 to P8 after the probes

68 rows were added to `conformance/table.json` (104 in all): NOMATCH 003 to 006, EFFECT 006 to 011, SCOPE 001 and 002, PRECEDENCE 001 to 003, HEADLESS 008, FILE 001 to 015, GLOB 001 to 026, PATH 004 to 010, CAPMAP 015 to 018, and two more tools under `unverified`. The row format grew by three things (8.2): the area `FILE` (the permissions file as a whole, with its text in `file`, and the observed effect `file-refused`), the area `GLOB` (a path row: a path, the path that Kiro named, and which patterns matched), and the field `observedInside` of a path row.

**What the probes showed, and what it changes.**

1. **A pattern with no slash is not anchored.** `*.json` matched `sub/h.json` (CT-GLOB-008) and `*.cfg` matched `.hidden.cfg`; a pattern with a slash is anchored at the workspace root and its star does not cross a slash (`src/*.ts` did not match `src/sub/b.ts`, CT-GLOB-007). The glob engine gets an option for it (task 34).
2. **Matching ignores case and does not protect dotfiles.** `**/*.LOG` matched `inner/app.log`, `sub/App.LOG` and `.dot/inner.LOG`; `*` matched a name that starts with a dot (CT-GLOB-017 to 021). So `**` matches `.gitignore` too, as Rule B assumed. `?`, `[ab]`, `[!a]` and `{x,y}` are as in a shell (CT-GLOB-009 to 016). A pattern with no wildcard matches what is below it, and `out/` does not match `outx/` (CT-GLOB-022 to 026).
3. **Paths.** `./`, `//` and `a/../b` are removed or resolved, an absolute path inside the workspace is named relative to it, `../x` that leaves the workspace is named as an absolute path next to it, and `~/x` is kept as given and counts as outside (CT-PATH-004 to 010). The consent block shows it: a path outside the workspace has no `workspaceRoot` and its `scopes` lack `workspace`. A tool path through a symlink (`/tmp`) is named by its real path (`/private/tmp`), which Core cannot compute.
4. **Precedence.** Ask wins over allow whatever the order of the rules (CT-PRECEDENCE-001, 002) and deny wins over both (003). Neither the user scope nor the workspace scope overrides the other: the user allow lost to the workspace ask, and the user deny won over the workspace allow (CT-SCOPE-001, 002).
5. **A deny is not an unanswered ask.** An explicit deny has no pending interaction and no consent block: the tool call fails at once with "The user chose to always deny this (rule: deny fs_write matching ...). Source: ..." (CT-PRECEDENCE-003, CT-SCOPE-002).
6. **`evaluate` is inactive in a headless run.** The record is that of no rule: an implicit ask with no matched rule (CT-HEADLESS-008).
7. **A permissions file that Kiro cannot use denies every tool call, reads included.** A scalar `match`, an unknown effect, a missing capability, an unknown key in a rule, a YAML syntax error, a bare list and an unquoted `*` pattern each gave "Tool call denied: the user's permission file(s) failed to parse ... every tool call (including fs_write) will be denied until the user fixes the file" (CT-FILE-001, 003, 005, 007, 008, 009, 013). Kiro accepted an empty `match` list (it applies to every path, CT-FILE-002), an unknown capability (the rule had no effect, CT-FILE-004), an unclosed class (CT-FILE-006: no refusal; the record does not show whether the pattern was ignored or read as text), an unknown top-level key (CT-FILE-010), YAML anchors and aliases (CT-FILE-011, 012) and `policies:` (the preset allowed a write that has no rule, CT-FILE-014, 015).
8. **The consent block of a call matched by a rule for `all` names the capability `all`** for a shell call, a web fetch and a web search, and `fs_read` for a code intelligence call (CT-EFFECT-008 to 011). It does not show which capability the web tools have, and it contradicts nothing in CT-CAPMAP-013 and 014; the capability of `grep_search` was not reached.
9. **The consent block also names `scopes`** (`session`, `workspace`, `user`; `session` and `user` only outside the workspace) and the `workspaceRoot` for a path inside it.

| # | Question | Status | What settles it | What is still open, and the probe that would settle it |
|---|---|---|---|---|
| P1 | No matching rule (5.10) | **Settled** for `fs_read` and `fs_write` | `fs_write` asks inside and outside the workspace, with a file that has other rules and with no file (CT-NOMATCH-003, 004, 006); `fs_read` allows inside when an `fs_read` rule exists that does not match (CT-NOMATCH-005, 001) and asks outside (002) | `fs_read` inside with no file at all (one request); the other capabilities are not modelled |
| P2 | Scopes (5.5) | **Settled** for user against workspace | The scope names that Kiro echoes (`session`, `workspace`, `user`, and `kiro` for its own rules); no override in either direction (CT-SCOPE-001, 002); ask over allow and deny over allow across scopes | Session scope, and the other scopes of the documentation (administration, agent): one request each with a rule file of that scope |
| P3 | Glob dialect and path normalisation (5.3, 5.15) | **Largely settled** | CT-GLOB-001 to 026, CT-PATH-001 to 010 | Not observed, so the evaluator says `conformance-pending` when it needs them: a backslash escape in a pattern; a pattern that starts with `~` or `/` (the tilde pattern did not match its own literal path, CT-PATH-010, and the absolute probe was confounded by the `/tmp` symlink); `//` or `..` inside a pattern; a request path with a trailing slash; matching of any pattern against a path outside the workspace; Windows paths; non-ASCII names. Probes: a pattern with `\*`; `/private/tmp/...` patterns against a real path; a rule with no match and a write outside the workspace; a write to a folder path with a trailing slash |
| P4 | Tool table (5.17) | **Partly settled** | The argument keys of the IDE write tools (CT-CAPMAP-015, 016); the code intelligence tool (017, 018) | `grep_search`, `remote_web_search` and `web_fetch` capabilities (the consent block names `all`); the IDE `read_file` argument key; the four spec tools: the IDE session probe PR-19 |
| P5 | `evaluate` in headless mode (5.6, 5.7) | **Settled** for headless | The rule is inactive and the default decides (CT-HEADLESS-008) | `evaluate` in the IDE (PR-10, PR-19 deferred), and an `evaluate` rule next to another rule in headless (assumed: the rule is skipped) |
| P6 | Shape of a headless denial (3.11) | **Settled** for an explicit deny | No pending interaction, a failed tool call with the rule named in its message (CT-PRECEDENCE-003, CT-SCOPE-002) | A recorded `runError` (no probe produced one) |
| P7 | `permissions.yaml` layout (5.14) | **Settled for the launch scope** | A top-level mapping; `rules`; an unknown top-level key is accepted; anchors and aliases are accepted; a scalar `match` and a bare list are refused (CT-FILE-001, 008, 010, 011) | The YAML version is not recorded. The error messages are worded as those of the `yaml` package, which is not a recording of its version |
| P8 | Rejected rules or files (5.13) | **Settled for the defects probed** | CT-FILE-001 to 013 | Defects not probed: a missing effect, a pattern that is not text, a list for `exclude` that is not a list, a duplicate key, a very large file, `rules` that is not a list. Until a probe shows what Kiro does, the parser keeps such a rule invalid and not evaluated, and the verdict says an invalid rule is present |

The tasks 32 to 40 that these rows unblock are decided in `tasks.md` (Part I). The interactive mode is the open question that cuts across them: every probe was headless, and the IDE probes were deferred. The evaluator resolves the same rules in both modes and differs only for an `ask` (a prompt) and an `evaluate` rule; the IDE record of CT-EFFECT-004 and 005 shows the prompt, but its Supervised mode and Rule B both applied.

### 8.7 Wording of 5.7 (accepted and applied)

The first recording shows that a headless `ask` does not become an explicit deny. The maintainer accepted the wording below with a distinct Verdict effect, `unanswered`. It is in requirements 5.7 (5.8 is unchanged: a headless run never returns `ask`).

> **5.7** WHILE the Mode is `headless`, WHEN the winning effect is `ask`, THE Core SHALL return the Verdict effect `unanswered` and SHALL state in the reason that the rule's effect is `ask`, that Kiro raises the permission request and cancels it because no interactive channel can answer it, that the tool call therefore does not run, and that this is neither a `deny` by a rule nor a rejection by a person. WHEN the winning effect is `deny`, THE Core SHALL return `deny`.

`unanswered` is a value of the Verdict's effect only (`Effect` for rules stays `allow`, `ask`, `deny`, `evaluate`). The four accepted consequences are applied: the glossary has "Verdict effect: an Effect, or `unanswered`" and 5.1 uses it; 8.2 compares Verdict effects, so a headless `ask` and a headless `deny` differ (in Kiro one is a rule's decision and the other is nobody's); property P-6 and 9.7 become "headless never returns `ask`, and equals the interactive result with `ask` replaced by `unanswered`"; the product and testing steering lines that said "every `ask` becomes a deny" and "returns only `allow` or `deny`" say the same. A distinct effect was chosen over a second field next to `deny` because the divergence strip compares effects and would otherwise show `deny` on both sides.

The matching change for the adapter is requirement 3.16 and is built in task 39: an outcome whose `outcome` is `cancelled` gets the decision `cancelled` (a new value of `PermissionOutcomeData.decision`) and the decider `unknown`, with the new `DeciderBasis` code `acp-cancelled-no-responder`. It is not `policy`, because no rule decided, and not `user`. Requirement 3.11's exception for the decider `policy` is narrowed to an explicit `deny` by a rule (probe PR-08).

## 9. Sanitizer (Requirement 7)

`sanitize(text: string, options?: { knownRoots?: readonly string[] }): { text: string; report: SanitizeReport }`.

### 9.1 Method

1. **Learn roots.** Collect values of JSON keys named `workspaceRoot`, plus `options.knownRoots`, skipping any that are already placeholders. Order: first appearance. These become `/workspace/project`, `/workspace/project-2`, and so on. Longer roots are replaced first.
2. **Per line.** If the line parses as a JSON object, walk every string value and every key (iteratively, depth-capped) and replace. If anything changed, re-serialize with `JSON.stringify` (key order preserved); an unchanged line keeps its original bytes. If the line is not JSON, apply the same replacements to the text (7.9).
3. **Private key blocks** that span several lines in non-JSON text: each line from the begin marker to the end marker is replaced by the placeholder, so the line count is kept.
4. Replacement passes run in a fixed order: private-key blocks, GitHub tokens, `sk-` keys, AWS access key ids, emails, AWS account ids, high-entropy values after `key|token|secret`, then paths.
5. **Field rule (7.12).** In the walk of step 2, a member whose key is `reasoningSignature` has its value replaced before the value is walked, so nothing inside the blob is counted under another category. A string value, or an array or object value (as its JSON text), is taken as the original for the `opaque-signature` count and distinct count. A value equal to the placeholder is left alone and not counted (this keeps 7.5). A value that is a number, boolean or null holds no blob and is left alone. The placeholder is the same for every value, so `n` plays no part. A line that is not JSON is not covered by the rule.
6. Line count and order never change (7.7). Placeholder text contains no quote, backslash or control character, so JSON stays valid.

### 9.2 Categories and placeholders (7.2, 7.3, 7.6)

| Category | Replaced by | Notes |
|---|---|---|
| `home-path` | `<HOME_n>` replaces the user-folder prefix, the remainder is kept | macOS, Linux; Windows with single or JSON-escaped double backslashes |
| `workspace-root` | `/workspace/project[-n]` | learned roots (Δ6) |
| `external-path` | `<EXTERNAL_PATH_n>` | other absolute paths under a mounted volume (`/Volumes/<name>/...`), the whole path token (Δ6) |
| `email` | `email-n@users.noreply.github.com` | GitHub noreply addresses are left alone |
| `aws-account-id` | `<ACCOUNT_ID_n>` | the 12-digit number next to `aws` or `account` |
| `aws-access-key-id` | `<REDACTED_AWS_KEY_n>` | |
| `github-token` | `<REDACTED_GH_TOKEN_n>` | |
| `api-key` | `<REDACTED_API_KEY_n>` | `sk-` shape |
| `private-key` | `<REDACTED_PRIVATE_KEY_n>` | |
| `secret-value` | `<REDACTED_SECRET_n>` | 32+ characters of a token alphabet with Shannon entropy at least 3.5, after `key`, `token` or `secret` |
| `opaque-signature` | `<REDACTED_SIGNATURE>` (fixed, no `n`) | the value of every JSON member named `reasoningSignature`, at any depth (7.12). A field rule, not a text pattern: the blob has no shape to match |

`n` is the order of first appearance of that exact original value within the category in this run. Equal values get equal placeholders (7.3). No placeholder matches any pattern in the table (7.6), which is also what makes `sanitize(sanitize(x)) = sanitize(x)` (7.5): a second run learns the placeholder roots, skips them, and finds nothing else to replace. Patterns use bounded quantifiers and have no nested repetition.

### 9.3 Report (7.8)

```ts
interface SanitizeReport {
  categories: Record<Category, number>;  // replacements per category (counts only)
  distinctValues: Record<Category, number>;
  linesChanged: number;
  linesTotal: number;
}
```

The report holds numbers only. It has no original value, no mapping, no fragment, and no line numbers.

### 9.4 Limits

- The sanitizer is pattern-based. It cannot remove a name, a company name, a project name or text in prompts and tool output that matches no pattern. Those need review. Real-derived fixtures are excerpts chosen by hand, reviewed by the maintainer, and scanned (7.10).
- `JSON.stringify` re-serialization changes whitespace and escapes of lines that were changed, and integers beyond 2^53 lose precision. Samples A and B contain neither concern, and unchanged lines are untouched.
- The pattern list is a copy of the rules in `scripts/scan.mjs`. A test sanitizes generated text and runs `node scripts/scan.mjs` on the result (section 11.2, P-9), so drift is caught.

### 9.5 Details fixed while building (tasks 24 to 26)

**The allocator and the categories (task 24).** `sanitize/patterns.ts` holds the category list (`SanitizeCategory`), the placeholder function, a per-run allocator and the text replacements for the secret-shaped categories. The allocator is created for each `sanitize` call and is the only state: `take(category, original)` returns the placeholder for the n-th distinct original of that category and counts the replacement; it is never exported, so no original value can reach the report (7.8). The same original always gets the same placeholder in one run (7.3), and numbering is per category.

- **Order and passes.** Within one string: private-key blocks, GitHub tokens, `sk-` keys, AWS access key ids, emails, high-entropy values after `key`, `token` or `secret`. AWS account ids work on the whole line (task 26). A pass whose result still holds a match is repeated (at most 16 rounds), so that a replacement that glues two pieces into a new match is replaced too, and the result is a fixed point (7.5).
- **The patterns are the scan's.** They are copies of the rules of `scripts/scan.mjs`, so what the scan reports the sanitizer removes (P-9 checks it). Two bounds differ, because a pattern with an unbounded run in front of its anchor is quadratic on hostile text: the local part of an email is at most 64 characters (a longer run keeps its leading characters, and the placeholder that follows is a noreply address, which the scan allows), and the identifier after `key`, `token` or `secret` is at most 200 characters. The other quantifiers are on one character class after a literal prefix, which is linear.
- **Emails.** An address that ends in `@users.noreply.github.com` (any case) is left alone, like the scan; the placeholder `email-n@users.noreply.github.com` is therefore not replaced again.
- **High-entropy values.** The captured run is replaced, not the key and the `=` before it. It has to be at least 32 characters of `[A-Za-z0-9+/_=-]` with Shannon entropy at least 3.5 bits per character (the scan's test, over code points). Unlike the scan, which looks at the first match on a line, every match is replaced.
- **Private keys.** A `-----BEGIN ... PRIVATE KEY-----` marker with its matching END marker later in the same string is replaced as one block (the whole text from the marker to the end marker, newlines included). A marker with no END marker is replaced alone. The search for an END marker is made once: when there is none after one marker, there is none after a later one, so the work is linear. Blocks across several lines of a plain-text file are handled in task 26.
- **AWS account ids.** A 12-digit number (not part of a longer digit run) is replaced when `aws` or `account` (a whole word, any case) is within 40 characters of it on the same line, before or after, which is the scan's rule. The number alone is replaced.

**The path categories (task 25).** `sanitize/paths.ts`.
- **Roots.** `createRootTable(candidates, alloc)` takes the candidate roots in the order that they were learned (the caller's `knownRoots` first, then the values of `workspaceRoot` keys in file order, task 26). A candidate is dropped when it is not absolute (a `/` start, or a drive letter and a separator), has no segment after the drive or the first `/`, is a placeholder (`/workspace/project` or `/workspace/project-n`), or is `/` or `/workspace` (an ancestor of the placeholder, which would match inside it and break idempotency). A trailing separator is removed, and a root that was already seen is kept once. The n-th root kept gets `/workspace/project` (n = 1) or `/workspace/project-n`: the number is the order of learning, not of use, so the allocator can reserve a number without counting a replacement.
- **Matching a root.** The root is matched as whole path segments: the character before it is not a letter, digit, `_`, `.`, `~` or `-`, and the character after it is not a letter, digit, `_` or `-`, nor a `.` that is followed by one of those. So `/work/app` is a root of `/work/app/src` and of `/work/app.` but not of `/work/application`. A Windows root matches with one or two separators between segments, either kind, so one learned value finds `C:\work\app` and the JSON-escaped `C:\\work\\app`. Roots are replaced longest first, one root at a time. Only the root is replaced: the remainder of the path, with its own separators, stays.
- **External paths.** `/Volumes/<name>/` and everything after it up to a space, a quote, a backtick, an angle bracket, a backslash, a comma, a semicolon or a bracket is one token and is replaced whole by `<EXTERNAL_PATH_n>`; n is by token. A root that was learned under a mounted volume is replaced by its root placeholder first, so the paths below it keep their remainder.
- **Home paths.** The user folder is replaced and the rest stays: `/Users/<name>/x` becomes `<HOME_1>/x`. The original value is the user folder (`/Users/alice`, `/home/alice`, `C:\Users\alice`, with the separators of a Windows path normalised to one and its drive letter in upper case), so the same user gets one placeholder however the path was written, and a macOS and a Linux folder of the same name are two values. Windows paths with one or two backslashes per separator are found, and the separator that follows the folder is kept as written. The passes run in the order roots, external, home, and repeat while the text changes, so a user folder nested in another loses both.
- **Reserving.** The allocator has `reserve(category, original)`, which gives the original its number without counting a replacement, and its distinct count is the number of originals that were replaced.

**`sanitize` (task 26).** `sanitize/sanitize.ts`: `sanitize(text, options?) → { text, report }`, with `SanitizeOptions = { knownRoots?: readonly string[] }`, `SanitizeReport` (9.3) and the exported type `SanitizeCategory`. It never throws. A `text` that is not a string is read as empty, and a `knownRoots` that is not a list of strings is ignored.
- **Lines.** The text is split at `\n`; a leading byte order mark, every `\r` before a `\n`, the final newline (or its absence) and every blank line are kept as they were, so line count, line order and line endings do not change (7.7). `linesTotal` counts lines as the readers do (no empty segment after a final newline). A line counts as changed when its text differs.
- **Learning roots.** Every line that parses as a JSON object (and is not deeper than 64 levels, the readers' cap) is searched, at any depth, for string values under the key `workspaceRoot`. The roots are `options.knownRoots` first, then the learned values in file order, and `createRootTable` (9.5, task 25) keeps the usable ones. A line is parsed once.
- **JSON lines.** The value is walked (the depth cap of 64 makes the recursion at most 64 frames) and the text replacements of 9.1 run on every string value and every key, then the paths. If anything changed, the line is written again with `JSON.stringify` and the original key order; an unchanged line keeps its bytes (so a second run changes nothing, 7.5). Lines that are deeper than 64 levels are treated as text. Written again, a line may differ in whitespace, in the spelling of numbers (`1.0` is `1`, a number beyond 2^53 loses digits) and in repeated keys (the last one wins); a changed line is therefore the only place where that happens (9.4).
- **Keys that name a secret.** The scan also reports `"apiKey": "<long random value>"`, where the key and the value are two strings. So an object member whose key ends in `key`, `token` or `secret` followed by word characters has the leading run of its string value replaced under the same test as 9.5 (32 or more characters of `[A-Za-z0-9+/_=-]`, entropy at least 3.5).
- **Account ids work on the whole line.** The scan looks for `aws` or `account` near a 12-digit number across a key and its value (`"account": "<12 digits>"`), so after the JSON pass the finished line is searched as text with the same rule. A number inside a JSON string is replaced by the placeholder. A number that is a bare JSON number is replaced, with its sign, fraction and exponent, by the placeholder as a string, so the line stays valid JSON.
- **Plain-text lines** get every replacement of 9.1 as text. A private key that starts on one line and ends on a later line (a BEGIN marker with no END marker on its line, and an END marker at most 1000 lines later) is one block: the text before the marker stays, every line from the marker to the END marker is replaced by the block's placeholder (the same one on each line, one replacement counted), and the text after the END marker stays. A BEGIN marker with no END marker within 1000 lines is a lone marker and is replaced alone, so a stray marker never wipes a file.
- **The report** is `categories` (replacements), `distinctValues`, `linesChanged` and `linesTotal`: numbers and the ten category names, nothing else.

## 10. Divergence (Requirement 8)

```ts
diverge(input: {
  a: RuleSet; b: RuleSet; events: readonly Event[]; mode: Mode;
  workspaceRoot?: string | null;          // overrides the root read from the log (7.6)
}): DivergenceResult

interface DivergenceRow {
  index: number;                          // 0-based over all rows
  eventOrder: number;                     // the representative tool_call Event
  source: SourcePointer;
  request: Request | null;                // null when no Request could be built
  a: Verdict; b: Verdict;
  comparable: boolean;                    // false when either side is cannot-assess or request is null
  differs: boolean;                       // comparable and effects differ
  notComparableReason: string | null;
}
interface DivergenceResult {
  rows: readonly DivergenceRow[];
  firstDifference: number | null;         // row index (8.2)
  differingCount: number;
  notComparableCount: number;
}
```

- Rows come from `extractRequests` (7.6) in tool-call order (8.1). A tool call whose Request cannot be built gives a row with `request: null`, both verdicts `cannot-assess` with the extraction code, and `comparable: false` (8.3, 8.5).
- `differs` compares only the Verdict effect. `allow` vs `evaluate` counts as a difference because the strings differ, and so does `deny` vs `unanswered` (8.2): in Kiro one is a rule's decision and the other is nobody's.
- `firstDifference` is the smallest `index` with `differs`. Counts follow 8.4.
- Rule-set equality uses the sorted key lists (7.3). Equal sets give no difference. Swapping `a` and `b` swaps the verdicts in each row and keeps indexes and counts (8.6, 8.7).
- Recorded outcomes (`permission_outcome`) are ignored when building rows (8.8). Wards composes "base file + candidate rule" sets by concatenating `rules`; each rule carries its own scope, so core needs no merge function.
- `mode` is one value for the whole run. Wards shows interactive and headless by calling `diverge` twice.

**Details fixed while building it (task 23).**
- The input type is exported as `DivergeInput`. `workspaceRoot` absent means "use the log's root", `null` means "there is none", a string overrides (7.6). Events must be valid Events (an adapter's output, or checked by `validateEvents`); `diverge` does not re-check them.
- A row whose Request cannot be built (unknown tool, missing argument, pending table) has `request: null` and the same `cannot-assess` Verdict on both sides, with the extraction code and reason, and the flags of each rule set (`flagsOf`, shared with the evaluator).
- `notComparableReason` is `<code>: <reason>` for a row with no Request, and otherwise one `rule set A: <code>: <reason>` for each side that cannot assess, joined by `; `. A comparable row has `null`.
- A row is comparable only when both Verdicts are effects (a Request exists then). `differs` compares the Verdict effect strings, so two different rules with the same effect are not a difference, and `deny` against `unanswered` is.
- The public `diverge` uses the default profile. While the tool table is `PENDING` every row is `conformance-pending` and nothing differs; tests run the same code under the synthetic profile with an invented tool table.

## 11. Test design (Requirement 9)

### 11.1 Utilities and generators

All under `packages/core/test/support/`, imported by relative path, not exported.

| File | Contents |
|---|---|
| `builders.ts` | Event builders with correct `order`, pointer and links: `promptEv`, `toolCallEv`, `requestEv`, `outcomeEv`, ...; `buildLog(spec)` assigns orders and runs `link` so logs are valid by construction |
| `arbitraries.ts` | `arbJson`, `arbJsonObject` (depth-bounded, includes keys like `__proto__` and `constructor`), `arbEvent`, `arbEventLog`, `arbAction` (includes `NaN`, `Infinity`, negative, huge numbers, and orders that do not exist) |
| `arbitraries-text.ts` | `arbSessionRecord(type)` generating records of each IDE type with random, sometimes wrong-typed, fields; `arbAcpRecord`; `corrupt(line)` (truncate at a random index, insert a BOM, change line endings, break a quote); `arbSessionText`, `arbAcpText` mixing valid lines, corrupted lines, blank lines, diagnostic lines, and over-long lines |
| `arbitraries-rules.ts` | `arbPath` (short segments from an alphabet with `.`, `..`, spaces, non-ASCII, repeated and trailing slashes), `arbGlob`, `arbRule`, `arbRuleSet`, `arbRequest`, `arbMode`, `permute(arr)` |
| `arbitraries-secrets.ts` | generators for every forbidden shape, **assembled at run time from fragments** (for example a prefix constant joined to a generated tail). No literal of a forbidden shape is written in a source file, so the tests pass `npm run scan -- --all`. Embeds the shapes in JSON string values, JSON keys, plain lines and multi-line private-key blocks. |
| `deepFreeze.ts` | recursive freeze for non-mutation checks |
| `fixtures.ts` | loads files from `packages/core/fixtures/` (tests only; Node `fs` is allowed in `test/`, not in `src/`) |

`fast-check` is configured once in a setup file: 100 runs by default, 1000 when `FC_RUNS` is set, seed printed on failure. A failing case is added as a file in `test/regressions/` with the shrunk input written out (9.11).

### 11.2 Property tests (each cites its requirement, per 9.1)

| ID | Property | Requirements |
|---|---|---|
| P-1 | For any valid log and action list, two runs of `reduceTimeline` give deeply equal states, on deep-frozen inputs. Inputs are unchanged afterwards. | 4.1, 4.7, 4.8, 9.2 |
| P-2 | A sequence of `moveCursor` / `step` actions ends in the same state as one `moveCursor` to the final cursor (selection set outside the sequence). | 4.9, 9.3 |
| P-3 | For any text (generated, corrupted, truncated, binary-like), both adapters return without throwing and `validateEvents(result.events)` is empty. | 1.4, 1.7, 1.9, 2.9, 3.12, 9.4 |
| P-4 | Partition: `events.length + rejected.length === recordsRead`; the source positions of events and rejected records are disjoint and together equal the set of non-terminal line positions. | 2.7, 2.8, 3.5, 3.9, 9.5 |
| P-5 | Permuting the rules gives the same `effect`, `decidedBy.key`, `alsoMatched` keys (positions excluded). | 5.9, 9.6 |
| P-6 | With `mode = 'headless'` the verdict is never `effect: 'ask'`. Also: the headless Verdict effect equals the interactive one with `ask` replaced by `unanswered`, and `ruleEffect` is the same in both. | 5.7, 5.8, 9.7 |
| P-7 | Adding an `exclude` glob to a rule never makes the rule apply to a request it did not already apply to, so the set of applicable rules only shrinks. | 5.3, 9.8 |
| P-8 | `sanitize` is deterministic and idempotent; line count is equal; every JSON line stays valid JSON; no pattern from 9.2 matches the output; the report contains no substring (length ≥ 4) of any replaced value; equal values map to equal placeholders. | 7.3 to 7.8, 9.9 |
| P-9 | The sanitized output of a generated text with secrets in every position, written to a temp file, passes `node scripts/scan.mjs` (one spawn per property run over a combined text). | 7.2, 7.6, 9.9, 9.12 |
| P-10 | Swapping the rule sets gives the same `firstDifference` and counts; equal rule sets (also in another order, with duplicates) give `firstDifference = null`. | 8.6, 8.7, 9.10 |
| P-11 | Round trip: `JSON.parse(JSON.stringify(e))` deep-equals `e` for every adapter Event. | 1.10 |
| P-12 | Monotonic restriction: when some rule already decided the verdict, adding a rule never makes it less restrictive in the order `evaluate < allow < ask < deny` (`unanswered` counts as `ask`). The first draft left out `evaluate`, which is the weakest by 5.4, and the condition "some rule already decided": with no rule applying, the default decides, and adding an `allow` rule can lower an `ask` default. | 5.4 |
| P-13 | Parser accounting: every top-level key and every item of `rules` is in exactly one of: a rule, an invalid rule, an item of unmodelled content, an error. Nothing is dropped, and a malformed document gives no rules. | 5.13, 5.14, 5.19 |
| P-14 | Shape lookup: `lookupCheckedShape` depends on the shape only (two rules with equal shapes get equal answers, whatever their scope, line or patterns), never throws, and answers `checked: true` only for a listed shape. | 5.21, 5.22 |
| P-15 | Formatter round trip: for generated valid rules, `parsePermissions(formatRules(rules), scope)` has no errors, no invalid rules, no unmodelled content and the same keys, in the same order; formatting is deterministic and formatting what was read back gives the same text. | 5.23 |

P-11 to P-14 follow from existing requirements and add no new IDs. P-4 and P-3 also run over adversarial inputs: one very long line, deep nesting, a line of 100000 `[`, lone surrogates, NUL bytes.

### 11.3 Example-based tests, fixtures and conformance replay

Fixtures live in `packages/core/fixtures/` (structure.md). There are two kinds and each file says which:

1. **Synthetic** (first, written by hand now). Small files that reproduce the record shapes catalogued in section 2 (the same field names and enum values, invented paths, ids and text). They cover: every mapped type, an approval whose request comes before its tool call and after it, a `run_command_`-prefixed request linked by `modelToolUseId`, an unresolved request, an unmatched outcome, a `user_input` interaction, an ACP stream with text chunks, partial `rawInput` and diagnostic lines, `runFinished`, `runError`, a missing end, an unsupported schema. Directory `fixtures/synthetic/`.
2. **Sanitized from real sessions** (after the sanitizer and `tools/sanitize-file.mjs` exist). The maintainer runs the tool on a real file outside the repo, reviews the output and, if needed, trims it to an excerpt. Only then is the result placed in `fixtures/sanitized/`, with a header file stating the tool version, the report counts and the reviewer's note. I (the agent) do not read real session files to produce these and do not copy them. Samples A and B are used this way, by you, not by me.

Other tests: golden mapping tests per record type; link cases (5.5); trail at specific cursors; evaluator tests named by Conformance row; parser errors with line numbers; the conformance replay (8.1); the profile-citation check (8.1); a boundary test (no imports from `apps/`, nothing outside the public entry in `index.ts`, no Node-only globals in `dist`, 10.1, 10.2, 10.4).

**The maintainer tool and the manifest of sanitized fixtures (task 28).** `tools/sanitize-file.mjs <input> <output> [--root <path>]...` reads one file, writes the sanitized text, and prints a JSON object of numbers: the package version (`sanitizedWith`) and the report (`linesTotal`, `linesChanged`, `categories`, `distinctValues`), which the maintainer pastes into the manifest. It imports `dist/index.js` (the `test` script builds first), never has a default path (not in a home folder, not anywhere), never prints an input value, a root, or either path, and writes with the exclusive flag, so an existing output file is never overwritten or changed. Exit codes: 0 done; 1 refused or failed (output exists, input missing or not a file, input and output are the same file, `dist` not built); 2 usage. A `--root` value is a known workspace root (`options.knownRoots`). The tool is not exported and the agent does not run it on real files.

A fixture in `fixtures/sanitized/` has a manifest entry with `kind: "sanitized"` and three more fields: `sanitizedWith` (the version that the tool printed), `report` (the counts that it printed) and `reviewer` (`note`, a sentence about what was checked, and `reviewedOn`, an ISO date), and, for a file that a bundled sample carries, `sha256` (the digest of the file, 64 lowercase hex digits; the test of 10.15 compares it). `fixtures/README.md` says that sanitizing is a safety net and that a person reads the output before it is added (7.10). The check is `manifestProblems` in `test/support/fixtureManifest.ts`; a synthetic entry must not have the three fields.

### 11.4 Purity guard

A test reads the text of every file under `src/` and fails on `Date.now`, `new Date()` without arguments, `Math.random`, `performance.`, `fetch(`, `XMLHttpRequest`, `localStorage`, `from 'node:`, `localeCompare`, `toLocale`, `Intl.` and `process.`. In `src/permissions/` and `src/reducer/` it also fails on any import from outside its own folder other than `contract/`.

## 12. Errors, security and performance

- **Never throws on data**: adapters, validator, parser, evaluator, sanitizer, divergence. `createTimeline` throws only on events that fail the validator, which adapters cannot produce.
- **Untrusted JSON.** Line cap 4 MiB; nesting cap 64 with iterative walks; keys like `__proto__` are plain data and never assigned onto existing objects (no `Object.assign` or spread of untrusted keys into prototypes' targets; object construction uses `Object.create(null)` or literals with fixed keys).
- **Untrusted YAML.** Size cap 2 MiB; no aliases; no custom tags; duplicate keys are errors.
- **Globs.** No regex built from user globs; step budget so a hostile pattern cannot hang the page. Over budget gives `cannot-assess` (`bad-path` is not reused; reason names the budget).
- **Cost.** Adapters, validator, link pass, sanitizer, trail creation are O(n). Reducer `moveCursor` is O(entries in trail). `diverge` is O(requests × rules). A 400-line stream (sample B) is well within these.
- **Data safety.** Events keep `raw` (needed for the source-record drawer) and so may hold real paths and text when a user loads a real session in the browser. Nothing is sent anywhere (no network at runtime). Rejected-line excerpts are limited to 200 characters. No core function logs.
- **Findings about `scripts/scan.mjs` (fixed in this spec: Requirement 11).** It does not flag a Windows home path written with JSON-escaped double backslashes, and it does not flag absolute paths under a mounted-volume prefix. Both appear in real sessions. I tested both against the current script. The sanitizer (9.2) handles them, so the scan would be the gap. Decided: add a rule for each in this spec (Requirement 11, task 2). A later follow-up could move the rule list into an importable module so the sanitizer test (P-9) compares patterns directly.

## 13. Changes to the requirements (all accepted and applied)

All were accepted on review and are applied to `requirements.md`. Existing numbers are unchanged. Where a change added behaviour it has a new number at the end of its requirement. Mapping: Δ1 is 1.2, 1.8, 3.11, 4.5 (amended) and 1.11, 2.14 (new). Δ2 is 2.3, 2.6 (amended) and 2.13 (new). Δ3 is 2.12 and 3.13. Δ4 is 1.6 (amended) and 3.13, 3.14, 3.15. Δ5 is 5.1 (amended). Δ6 is 7.11. Δ7 is 4.10 and 10.1 (amended). Δ8 is in `tech.md`. The scan fixes are Requirement 11.

| Δ | Change | Why | Touches |
|---|---|---|---|
| Δ1 | Add `unknown` to the decider values and, for `unrecognized` events only, to the actor values. State that the session adapter sets `decider = 'user'` only where an IDE option was selected, and the ACP adapter sets `unknown` (unless a headless-denial shape is recorded). Answers open point 6. | The stream has no decider field. 1.2 and 1.8 allow only `user` / `policy`. | 1.2, 1.8, 2.4, 3.11, 4.5 |
| Δ2 | `user_input`, `turn_approval` and `other` interactions are permission requests with no gated tool call and no warning. | They have no tool call in the data. 2.3 says every request is linked. | 2.3, 2.6 |
| Δ3 | Map the other recorded types: `turn_start`, `turn_end`, `session_start` to `turn_boundary`; `session_metadata`, and ACP `turn_completion` / `session_usage` / `context_usage`, to `usage`. | Seven types are named in 2.2, sample A has fifteen. Otherwise a large share of records is `unrecognized`. | 2.2, 3.4 |
| Δ4 | In 3.4, state that permission, hook and turn Events arrive in `session_info_update` and are selected by `_meta.kiro.kind`; that non-JSON `[INFO]`-style lines are rejected with class `diagnostic`; and that an ACP tool name is the `title` with its source recorded. | Observed in sample B. | 3.4, 3.9, 1.6 |
| Δ5 | Replace "its position in the file" in 5.1 by "its identity (scope and canonical content), with its position as information only". | 5.1 conflicts with 5.9 (see 7.3). | 5.1, 5.9 |
| Δ6 | Extend 7.2 to workspace-root paths and absolute paths under mounted volumes. | Sample B holds them. They are not home-directory paths. | 7.2 |
| Δ7 | New criterion in 4: `coalesceChunks` merges consecutive text chunks into display items without changing Events. | 83% of sample B is chunks. Optional; the apps could merge themselves, but then both would need the same logic. | 4 (new 4.10) |
| Δ8 | Add the `yaml` dependency decision (7.2) as an accepted exception in tech.md, or choose the subset parser. | tech.md allows a dependency only if a spec justifies it. | tech.md |

**Further changes after the first recording** (accepted by the maintainer; applied in the commit that names requirement 5.7): 5.1 and 5.7 (Verdict effect `unanswered`), 5.18 (workspace root on a Request), 5.19 and 5.20 (unmodelled content reported, every Verdict says so), 5.21 and 5.22 (profile information and the checked-shape lookup), 3.11 narrowed and 3.16 new (a cancelled request), 8.2 and 9.7 (Verdict effects), 10.1 and 10.9 (exports). The Wards spec asked for the last four items (its open points 2 and 7).

Also, a small clarification that needs no change: 2.8 rejects empty lines while 9.5 covers non-empty lines. The design rejects blank lines in the middle of a file, and treats the empty segment after a final newline as no line.

**Later change (task 46, from Wards).** 5.25 (a refused file gives the Verdict effect `refused-file`; `RuleSet.refusal`; `RECORDED_PROFILE.refusedFile`) and 5.26 (`MAX_PERMISSIONS_TEXT` exported; parse error code `text-too-large`). Reason: the parser gave an empty rule set for a refused file, and `evaluate` and `diverge` judged it as "no rules", the opposite of what CT-FILE-001 to 013 record.

## 14. Traceability

| Requirement | Design section | Tests |
|---|---|---|
| 1 | 4 | P-3, P-11, validator unit tests |
| 2 | 5.1 to 5.3, 5.5 | P-3, P-4, mapping and link tests |
| 3 | 5.1, 5.2, 5.4 | P-3, P-4, stream tests |
| 4 | 6 | P-1, P-2, trail tests |
| 5 | 7, 8 | P-5, P-6, P-7, P-12, P-13, P-14, conformance replay |
| 6 | 7.4 step 1 | unit test for `shell-deferred` |
| 7 | 9 | P-8, P-9 |
| 8 | 10 | P-10, divergence tests |
| 9 | 11 | all |
| 10 | 3 | boundary and purity tests |
| 12 | 5.9 | adapter contract (task 44), hook file check |
| 13 | 5.10 | approval-log tests, adapter contract (task 45) |
| 14 | 16.1 to 16.3 | P-16, P-17, P-18, P-19, compare tool tests (tasks 50, 51) |
| 15 | 16.4 | agent file and dogfood test (task 52) |

## 15. Decisions

Made on review:

1. Δ1 to Δ8 accepted as written.
2. YAML parser: the `yaml` package, pinned to 2.9.1.
3. Fixtures: synthetic first. The sanitized-from-real set comes after the sanitizer exists and the maintainer has reviewed its output.
4. `scripts/scan.mjs` gaps: fixed in this spec (Requirement 11).
5. Conformance results (P1 to P8): the first recording is in (36 rows). Tasks 32 to 40 stay blocked until the maintainer brings the recordings of the probe list in 8.6.
6. 5.7: a headless `ask` is the Verdict effect `unanswered`; the four consequences are applied.
7. A `Request` carries `workspaceRoot`; a file with `policies:` (or any unmodelled content) is evaluated as incomplete and every Verdict says so; CT-HEADLESS-005 does not prove ask over allow (the profile claims no precedence until a row does).
8. Wards' two needs: the parser reports unmodelled content (5.19, 5.20) and core exports a checked-shape lookup and a view of the profile (5.21, 5.22). Decided here, so open to change: the profile itself stays private and its public view is `conformanceInfo`; a shape is exact (a rule is checked only when its whole shape is listed); meta-capabilities are reported, not expanded; a malformed YAML document gives no rules while an invalid rule leaves the others; `match: []` and a single-string `match` are invalid until a probe shows what Kiro does.

9. `formatRules` is in `parse.ts` (the one file that may import `yaml`) and is public (Wards' copy button, 5.23). Root `engines` is `^22.12.0 || >=24.0.0`: the floor is the one vitest 5 declares, and nothing in `src/` or `scripts/` uses an API newer than Node 22 (checked by search; `src/` targets ES2022).

10. The compare tool and the agent (16): `compareRun` is one pure function in core that builds on `diverge`; the tool is the only file that does I/O. The tool has `--sample <id>` because the Incident has no file. The exit code 3 means `firstDifference` is set, not that a point exists. The agent file has no `prompt` key (the body is the prompt), `tools` is `read` and `shell`, and its shell rules are written for Kiro to decide: the evaluator decides only the file rules, and the test says so. Decided here, so open to change.

## 16. The compare tool and the rule reviewer agent (Requirements 14 and 15)

A third way to use the skeleton, next to the two apps: a command for a terminal or a pull request, and a Kiro agent that runs it. Both sit on one function in core, so the table the command prints, the JSON, and what the agent explains are the same numbers. Wards is not on this branch (it lives on `spec/wards`), so nothing under `apps/` changes. The wording that Wards also has is written in core, and 16.3 says how Wards can adopt it.

### 16.1 The report (14.2 to 14.5)

```ts
interface CompareInput {
  a: RuleSet; b?: RuleSet | null; events: readonly Event[]; mode: Mode;
  workspaceRoot?: string | null;            // as DivergeInput (7.6)
}
type PointReason = 'differ' | 'unanswered';
interface CompareRow {
  number: number;                           // 1-based: row index + 1
  words: string;                            // requestWords (14.3)
  a: Verdict; b: Verdict | null;            // the evaluator's Verdicts; b is null when no B was given
  recorded: string;                         // 14.4
  comparable: boolean; differs: boolean;    // the flags of DivergenceRow; differs is false when b is null
  point: PointReason | null;                // the marker: set on the row of the point only
  notComparableReason: string | null;
}
interface CompareSummary { headline: string; detail: string; reasons: string }   // reasons: '' when none
interface CompareReport {
  mode: Mode; hasB: boolean;
  workspaceRoot: string | null;             // the root the rows were built with (the option, or the log's root)
  rows: readonly CompareRow[];
  firstDifference: number | null;           // the request number (1-based), the diverge result + 1
  point: { number: number; reason: PointReason } | null;
  counts: { requests: number; counted: number; compared: number; differing: number; notComparable: number };
  summary: CompareSummary;
  incomplete: { a: boolean; b: boolean | null };   // invalid rules or unmodelled content in the file (5.13, 5.20)
}
```

- **One call to `diverge`.** `compareRun` calls `diverge({ a, b: b ?? a, events, mode, workspaceRoot })`. With one rule set the second side is the first, so every row is "same" and the rows' Verdicts are A's. `b` in the report is `null` then, `differs` is forced to `false` and there is no point. Every Verdict in a row is the one `diverge` took from `evaluate`; the report never builds a Verdict, which is what P-16 checks.
- **The point** is Wards' rule (its `pointOf`, written here in neutral words): in interactive mode the first difference; in headless mode the smaller of the first difference and the first row where either side is `unanswered`, with the reason of the smaller one (`differ` when both are the same row). A `cannot-assess` row is never a point. Rows after the point are not counted (`counted` is the point's row number, or all rows).
- **The counts and the sentences** are Wards' `countUpTo` and `sentences`, over `rows.slice(0, counted)`: `compared = counted - notComparable`, and the reasons map is keyed by the codes of the sides that cannot assess (`code + code` for both, `no request` when the row has none). The headline strings are those of 14.5. The sentences carry numbers and fixed words only.
- **`firstDifference` is over all rows**, so the exit code 3 of 14.8 does not depend on where the point is: A and B differ when `firstDifference` is not `null`, even if a headless `unanswered` point comes first. In that case the summary says where the point is, and the counts stop there.
- **The recorded view (14.4)** is a statement about the log, built from `buildTrail(events)` and the tool results, by the call's `eventOrder` (the same lookup as the trail: by tool call id, or by order for a call with no id). It reads no Verdict and no Verdict reads it (8.8). The words are `recorded: accepted by user`, `recorded: rejected by policy`, `recorded: answered by <decider>`, `... decider not shown in the log` for an `unknown` decider, `recorded: asked, no answer in the log`, and `recorded: no permission request in the log; the call ran` or `...; the call failed` by the linked result's `success` (nothing after the semicolon when there is no result).
- **The root.** `workspaceRoot` of the report is the option when given as a text, `null` when `null`, and `workspaceRootOf(events)` when absent. A path is written relative to the root of its own request (14.3), which `diverge` already fixed per row.

**Request and verdict words (14.3).** `requestWords(row)` takes `{ request, notComparableReason }` and the tool name of the call (a `DivergenceRow` and the tool call Event are what Wards has at hand; `compareRun` passes the name it read from the Event at `eventOrder`). The relative path is `path` with `root + '/'` (or `root + '\\'`) removed when `path` starts with it, `.` when `path` equals the root, and the path as given otherwise. Control characters (C0, DEL and C1) in a path, a command or a tool name are replaced by `?`, so a hostile log cannot put an escape sequence into a terminal; the same function is used for the JSON `words`, so the two outputs match. `verdictWords(verdict)` is the effect, or `cannot assess (<code>)`.

### 16.2 The tool (14.1, 14.6 to 14.10)

`tools/compare.mjs` has the shape of `sanitize-file.mjs`: a `USAGE` line, a strict `parseArgs` that returns `null` on anything unexpected (an unknown option, a repeated option, a missing value, a value that starts with `--`, the wrong number of positionals), a `fail(code, message)` that writes to stderr and exits, the built package imported from `../dist/index.js`, and a size limit before it reads (200 MiB for a log; for a rule file four times `MAX_PERMISSIONS_TEXT` bytes, the most that a text of that many UTF-16 units can take in UTF-8; checked by `statSync` first: `rule set A is too large`). A file between `MAX_PERMISSIONS_TEXT` characters and that size is read and the parser refuses it (`text-too-large`), so it is reported as refused. Steps:

1. Parse the arguments (exit 2 with the usage line only on failure). `--sample <id>` replaces `<log>`; both or neither is a usage error.
2. Read the rule files, then parse each with `parsePermissions(text, 'A' | 'B')`. A text that cannot be read: exit 1, `rule set A cannot be read`. A refused file (`ruleSet.refusal` set) or an error with the code `text-too-large`: exit 1, `rule set A is refused: <refusalReason>` (the reason that the evaluator puts in a `refused-file` Verdict, because both use the same builder; for `text-too-large`, the parser's message). A file with other errors, invalid rules or unmodelled content is compared and marked incomplete.
3. Read the log (a path: `readFileSync`; a sample: the item of `bundledSamples`, its text through `loadSampleText`), then `loadLog(text, label)`. The label is the base name of the path (it only appears in source pointers, which the tool does not print). When `loadLog` fell back, or `rejected.length > 0`, one line says it with the counts.
4. `compareRun({ a, b, events, mode, workspaceRoot })` where `workspaceRoot` is `--root`, else the sample's root for `--sample`, else absent (the log's own).
5. Print. JSON: `JSON.stringify(report, null, 2)` and nothing else. Text: the table, then the summary lines, then the notices.

**The table.** Columns are padded to the widest cell (counted in code points; the words have no control characters):

```
#  request                            A           B       point
1  read README.md                     allow       allow
2  write to README.md                 ask         allow   <- A and B differ here
...
A vs B over the first 2 of 5 recorded requests; later rows are not counted. They differ at request 2.
compared 2, differing 1, not comparable 0
```

With one rule set, the column B is replaced by `recorded` (14.4) and there is no point column. The notices, one line each when they apply: the log fell back or had rejected records (counts); no workspace root is known (14.7); a rule set is incomplete (`rule set A has invalid rules or content that Core does not evaluate; its verdicts say so`). A line is never longer than the content that was asked for.

**Exit codes (14.8).** `0` when `firstDifference` is `null` or B is absent; `3` otherwise; `1` and `2` as above. In headless mode with both asks unanswered at the same row there is a point but no difference, and the exit is `0`: the exit code answers "do A and B differ", and the table and the summary show the unanswered row.

**Why a separate `--sample`.** The Incident exists in the repository only as a TypeScript module (5.8), so there is no `.jsonl` file for an agent to name, and an agent that may not write files cannot make one. `--sample <id>` reads it through the public entry, as the apps do. A lazy real sample is read with `loadSampleText`.

**Refusal reason.** `evaluate.ts` keeps `refusedReason(line, message, rows)` private. `refusalReason(ruleSet)` is added next to it and exported: it returns the same text from the refusal of the rule set and the rows of the default profile, and `null` for a set with no refusal. The Verdict of a refused file is worded by the same builder (`refusedReason`), so the tool cannot word the reason differently from the evaluator (a test compares the two texts).

### 16.3 What Wards can adopt later

Wards (on `spec/wards`) has its own `model/words.ts` (request words), `model/point.ts`, `model/summary.ts` and `model/recorded.ts`. Core now holds the same rules in neutral words, with these differences: request words are relative to the root and strip control characters; the recorded view is a string. When Wards is merged and its spec is open for change, it can replace `requestWords`, `pointOf`, `countUpTo`, `sentences` and `indexRecorded` by `compareRun` and `requestWords`, and drop its copies. Until then nothing in `apps/` changes and the two copies are checked by their own tests only. Differences between the copies are not a defect to fix now, but the next Wards task should compare the sentences with those of 14.5 (they are copied from `summary.ts` at the time of writing).

### 16.4 The agent (Requirement 15)

`.kiro/agents/rule-reviewer.md` follows the Markdown format of Kiro's configuration reference (checked on kiro.dev, `custom-agents/configuration-reference`, at the time of writing): front matter with `name`, `description`, `tools`, `permissions` and `resources`, and the body as the system prompt. The reference lists `prompt` among the fields of the JSON form; in the Markdown form the body is the prompt, so the file has no `prompt` key, to avoid two prompts that could disagree. A Markdown file is read as an agent wherever it sits in `.kiro/agents/`, so nothing else goes there; the conformance notes are in `packages/core/conformance/NOTES.md`.

```yaml
tools: ["read", "shell"]
permissions:
  rules:
    - { capability: fs_read,  match: ["./**"], effect: allow }
    - { capability: fs_read,  match: ["**/.env", "**/.env.*", "**/*.pem", "**/*.key"], effect: deny }
    - { capability: shell,    match: ["node packages/core/tools/compare.mjs *", "npm run compare *"], effect: allow }
    - { capability: shell,    match: ["*"], exclude: ["node packages/core/tools/compare.mjs *", "npm run compare *"], effect: deny }
    - { capability: fs_write, effect: deny }
    - { capability: web_fetch, effect: deny }
    - { capability: web_search, effect: deny }
    - { capability: mcp,      effect: deny }
    - { capability: subagent, effect: deny }
resources:
  - file://.kiro/steering/product.md
  - file://.kiro/steering/data-safety.md
  - file://packages/core/conformance/NOTES.md
```

(The file is written in block style; the flow style above is shorthand.) The three layers are separate on purpose. `tools` decides which tools the agent sees. `permissions` decides what they may do. The prompt says what the agent should do. The agent can read in the workspace and run the compare tool; a write is denied by the rule, and the agent has no `write` tool at all. The second `shell` rule is a deny with the two command lines in `exclude`, so that "run nothing else" is a `deny` and not an `ask` that a person could approve by habit (precedence deny > ask > allow, 5.4). Kiro splits compound commands (`;`, `&&`, `||`, `|`) and checks each part (permissions documentation), so `compare.mjs ... && other` is judged part by part; a command that Kiro cannot parse is blocked. In a workspace the user has not trusted, Kiro does not load the workspace's agents at all (the same documentation), so the agent exists only in a trusted workspace.

**What the evaluator can and cannot say (15.6).** It decides `fs_read` and `fs_write` only. For the agent's rules, by experiment on this build: a read of a workspace path is `allow` and a read of an `.env` file is `deny`; every write, to the workspace and to the agent file itself, is `deny`; a read of a path outside the workspace is `cannot-assess` (`conformance-pending`: no row records how `./**` or `**` match outside it); every `shell` request is `cannot-assess` with `shell-deferred` (6.1); `web_fetch`, `web_search`, `mcp` and `subagent` are `unsupported-capability`. So the test proves the file side (can read, cannot write) with Verdicts, and for the shell side proves only that the file says what the requirement says (the match and exclude lists are the two compare command lines, and that the `deny` rule excludes exactly the allowed ones), and lists the requests it cannot decide as `Kiro decides at run time`, with the rule text. It does not match a command line by a matcher of its own: a second, unverified implementation of Kiro's shell matching would be the guess that Requirement 6 keeps out. The rules of the other capabilities make the parse report unmodelled content (5.19), and every Verdict says `unmodelledPresent`; the test expects that.

**The front matter in the test.** The test reads the file, takes the text between the first two `---` lines, finds the top-level keys by their indentation, reads `tools` as a JSON array (the file writes it in flow style with double quotes), takes the indented block under `permissions:`, removes the two spaces of indentation and passes it to `parsePermissions`. It does not import `yaml` (that is allowed in `parse.ts` only). The file is written in the plain style that this reading supports, and the test fails with a message when the layout changes.

**Notes file.** `packages/core/conformance/NOTES.md` is short (under 4,000 characters) and written for the agent: what a Verdict effect means (`unanswered`, `refused-file`, `cannot assess` and its codes), that every probe was headless, the defaults (`fs_read` allow inside the workspace, ask outside; `fs_write` ask), and the open points of the requirements. It is documentation, not evidence: the table stays the evidence.

### 16.5 Tests

- **Core report (task 50).** Unit tests for the words, the point, the counts, the sentences, the recorded view and `refusalReason`. P-16 `[14.2, 9.6]`: for any rule sets, any mode and any logs of the fixtures, each row's `a` and `b` equal `evaluate` on the request of the row, and a row with no request has the extraction code. P-17 `[14.5, 8.6]`: swapping A and B keeps the point, its reason and the counts and swaps the verdicts. P-19 `[14.3, 14.6]`: for any request text (paths, commands, tool names with control characters, escape sequences, lone surrogates), the request words hold no control character and the relative path never escapes the root.
- **The tool (task 51).** Spawned with `process.execPath` like `sanitize-cli.test.ts`, on temporary files built at run time. P-18 `[14.11, 9.6]` spawns the tool on the Incident with generated rule files (written with `formatRules`) and compares its `--json` Verdicts with `evaluate` on the five requests built by hand from the Incident (not taken from `diverge`), in both modes. The number of runs is set low for this property (each run spawns a process), and the seed is printed on failure like the others.
- **The agent (task 52).** The dogfood test of 15.6 and checks of the file's fields (15.1, 15.3, 15.5, 15.7).
