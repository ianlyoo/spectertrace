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
```

- `"types": []` and `lib: ["ES2022"]` make `process`, `Buffer`, `fs`, `window` and `document` compile errors in `src/`. This enforces 10.4 at build time.
- `npm run build` runs `tsc` and emits `dist/` (ESM and `.d.ts`). The apps import `dist` through the package name. Vitest imports `src` directly.
- A purity test (section 11.4) scans `src/` for `Date.now`, `new Date(` with no argument, `Math.random`, `performance`, `fetch`, `node:` imports and `localeCompare`.

### 3.2 Public entry (10.1)

```ts
// packages/core/src/index.ts
export type { Event, EventKind, Actor, Time, SourcePointer, /* kind-specific data types */ } from './contract/event.js';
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
// DeciderBasis (10.8) is exported with the other contract types, from './contract/event.js'.

export { parsePermissions, evaluate } from './permissions/index.js';
export type { Rule, RuleSet, Request, Mode, Effect, Verdict /* ... */ } from './permissions/index.js';

export { sanitize } from './sanitize/sanitize.js';
export type { SanitizeReport, SanitizeOptions } from './sanitize/sanitize.js';

export { diverge } from './diverge/diverge.js';
export type { DivergenceResult, DivergenceRow } from './diverge/diverge.js';
```

Nothing else is exported. `ConformanceProfile`, the Tool table, the glob matcher and the arbitraries are private and are imported by tests through relative paths. `coalesceChunks` (Δ7), `lineAt`, `detectFormat`, `DisplayItem` and `DeciderBasis` are in the list because both apps need them: the Autopsy spec found that each app would otherwise copy them (requirements 4.10, 4.11, 10.5 to 10.8).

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
  } | null;
}

// Why an outcome's decider has its value (1.11, 3.11, 10.8). One code per rule of 5.5 step 6; a code is added only
// together with the rule that produces it.
type DeciderBasis =
  | 'ide-option-selected'     // session file: an option was selected or a question answered (2.14)
  | 'no-selection-recorded'   // session file: the record shows no selection, so nobody is named
  | 'acp-no-decider-field';   // ACP stream: no field shows who answered (3.11)
// Pending the Conformance table (P6): a code for the headless cancellation that the 2026-11-23 recording showed.

interface PermissionOutcomeData {                          // 1.8, 2.4
  decision: 'accept' | 'reject' | 'answered' | 'unknown';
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
| everything else (`session_event`, `sub_agent_start`, `sub_agent_complete`, `agent_note`, unknown) | `unrecognized` | `recordType` kept; `raw` kept (2.7) |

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
type Effect = 'allow' | 'ask' | 'deny' | 'evaluate';
type Mode = 'interactive' | 'headless';
type Capability = string;               // 'fs_read' | 'fs_write' modelled at launch; others pass through

interface Rule {
  scope: string;                        // label of where the rule came from; opaque until P2
  capability: Capability;
  match: readonly string[];             // globs
  exclude: readonly string[];           // globs; empty when absent
  effect: Effect;
  position: { line: number };           // informational; excluded from identity
}
interface InvalidRule { line: number; reason: string }
interface RuleSet { rules: readonly Rule[]; invalid: readonly InvalidRule[] }

interface Request {
  capability: Capability;
  path?: string;                        // fs_*
  command?: string;                     // shell, deferred
  origin: { toolName: string | null; toolCallId: string | null; eventOrder: number | null };
}

type Verdict =
  | { status: 'effect'; effect: Effect; mode: Mode;
      decidedBy: RuleRef | null;        // null when the profile's no-match default decided
      alsoMatched: readonly RuleRef[];  // every other applicable rule, sorted by canonical key
      reason: string; headlessConverted: boolean; invalidRulesPresent: boolean }
  | { status: 'cannot-assess'; code: CannotAssessCode; reason: string; invalidRulesPresent: boolean };

type CannotAssessCode =
  | 'unsupported-capability' | 'shell-deferred' | 'no-path' | 'bad-path'
  | 'unknown-tool' | 'missing-argument' | 'conformance-pending';

interface RuleRef { scope: string; key: string; position: number }  // key = canonical identity, see 7.3
```

### 7.2 Parser (5.13, 5.14)

`parsePermissions(text: string, scope: string): { ruleSet: RuleSet; errors: ParseError[] }` with `ParseError = { line: number; message: string }`.

- Step 1, YAML to a tree with line numbers. **Decided:** use the `yaml` npm package (no dependencies, runs in a browser, reports line positions, has no code-executing tags), pinned to the exact version 2.9.1 (ISC licence, checked by the maintainer), as the one runtime dependency of core. The exception is recorded in `tech.md` (Δ8). Kiro reads real YAML, so a subset parser would silently disagree on any file that uses a YAML feature outside the subset, for example unquoted globs that start with `*` (an alias in YAML, an error in Kiro) or `yes`/`no` scalars. A subset parser would have to reject every such case itself. The cost is bundle size and one pinned dependency. The bundle size is recorded in the task that adds the package. **⏳ pending** also on which YAML version Kiro assumes (P7); until recorded the parser uses YAML 1.2 core schema, unique keys, and no aliases.
- Step 2, tree to rules. Field names are `capability`, `match`, `exclude`, `effect`. Each is validated: `capability` non-empty string; `match` a non-empty string or list of strings; `exclude` optional, same type; `effect` one of the four. Anything else makes the rule an `InvalidRule` with its line and a reason. The top-level layout of `permissions.yaml` (a `rules:` list, scope sections, anything else) **⏳ pending** the file layout in the Conformance recording (P7); I will not guess it. The parser's top-level step is isolated in `parse.ts` so it can change without touching the evaluator.
- A rule with an unparseable glob (empty pattern, unclosed bracket) is invalid (5.13). Invalid rules are never evaluated, and every Verdict has `invalidRulesPresent: true` when any exist.
- Parsing never throws. Input size is capped (2 MiB) and alias expansion is off.

### 7.3 Identity and ordering

A rule's `key` is the canonical JSON of `{ scope, capability, match: sorted, exclude: sorted, effect }` (keys in fixed order, arrays sorted by code unit, no `position`). Two rules with equal keys are interchangeable. Rule-set equality for 8.6 compares the sorted, de-duplicated list of keys.

**Clarification for 5.1 and 5.9 (Δ5).** Requirement 5.1 says the Verdict names the rule's position in the file, but 5.9 says the Verdict does not depend on rule order. These conflict, because permuting rules changes positions. The design resolves it: `decidedBy.key` and `alsoMatched` are order-independent and are what 5.9 and the property test compare. `position` is informational for the UI and is excluded from equality. When several rules tie at the winning effect, `decidedBy` is the one with the smallest `key` by code-unit order, so the choice does not depend on file order.

### 7.4 Evaluation algorithm

`evaluate(ruleSet: RuleSet, request: Request, mode: Mode): Verdict`, backed internally by `evaluateWith(profile, …)`.

1. If `request.capability === 'shell'` → `cannot-assess`, `shell-deferred`, reason cites Requirement 6 (6.1).
2. If the capability is not in `profile.capabilities` (launch: `fs_read`, `fs_write`) → `unsupported-capability` with the name (5.11).
3. If `request.path` is absent → `no-path`. Normalise it with `profile.path` (see 8.3). If the profile cannot normalise it → `bad-path` (5.12). **⏳ pending** on P3 for what normalisation means.
4. For each valid rule with the same capability: the rule applies when some `match` glob matches the normalised path and no `exclude` glob does (5.3). Matching uses the dialect in `profile.glob`. **⏳ pending** (P3).
5. No rule applies → `profile.noMatch`. If the profile has no recorded value, the result is `cannot-assess` with `conformance-pending` and the reason "no-match default not yet recorded". It is never assumed. **⏳ pending** (P1)
6. Otherwise take the most restrictive effect by `deny > ask > allow > evaluate` (5.4). Scope does not change the result, only the label (5.5). **⏳ pending** (P2): the Conformance table must show that no scope overrides another.
7. `evaluate` is returned as `evaluate` with reason "Kiro decides at run time" and is never simulated (5.6). In headless mode it stays `evaluate` (5.7, **⏳ pending** P5).
8. Headless mode with winning effect `ask` → effect `deny`, `headlessConverted: true`, reason says it was `ask` before conversion (5.7, 5.8). `deny` never becomes anything else.

Invariants the implementation keeps: the result depends only on `(set of valid rule keys, request, mode, profile)` (5.9), and `mode = 'headless'` never returns `effect: 'ask'` (5.8).

### 7.5 Glob matcher

An in-house matcher, not a library, because the dialect has to be Kiro's (P3) and not minimatch's. It is a linear-time matcher over path segments (no regular expressions built from user input, so no catastrophic backtracking), with a step budget as a second guard. The dialect options are fields of `profile.glob`: how `*`, `**`, `?`, `[...]`, and `{a,b}` behave; whether `*` matches dot-files; case sensitivity; trailing-slash patterns as directory prefixes; how `~` expands. All are **⏳ pending** (P3). The matcher is written against an options object so that finding a difference means changing data, not code.

### 7.6 Tool table and request extraction (5.17)

```ts
interface ToolRow {
  id: string;                              // conformance row id, e.g. 'CT-CAP-003'
  nameSource: ToolNameSource;              // any of the four sources (4.1)
  toolName: string;
  capability: Capability;
  argument: { kind: 'path' | 'command'; key: string };
}
```

There is **one** table: `profile.tools: readonly ToolRow[]`. It is data, not code, and every row cites a Conformance row. **⏳ pending** (P4). Until rows exist the table is empty and every tool is `unknown-tool`.

`extractRequests(events): RequestRow[]` (private, used by `diverge` and exposed to the app only through divergence rows) works per tool call:

1. Group `tool_call` Events by `toolCallId`. Calls with no id are each their own group.
2. Take the **name** and the **arguments** from different Events of the group. The name comes from the first Event of the group that has a `tool` (the start record: an ACP progress record has a `tool` of `null` because it carries no title). The arguments come from the **last** Event of the group whose `args` is non-empty (ACP progress records carry the full `rawInput`; the start record may be partial). Reading both from one Event would find no tool name on every ACP progress record.
3. Look up `(tool.nameSource, tool.name)` in the table. No Event in the group has a `tool`, or the pair is not in the table → `cannot-assess`, `unknown-tool`, reason contains the tool name when there is one (5.17).
4. Read `args[argument.key]`. Absent or not a string → `cannot-assess`, `missing-argument` (8.5).
5. Build the `Request` with the capability from the row.

Names for the same tool differ by source (IDE `execute_bash`, `actionType run_command`, ACP title, consent `toolId run_command`). Rows therefore carry `nameSource`, and an Event's `tool.nameSource` is set by its adapter. `trigger.capability` / `trigger.resource` from a recorded `consent` block is deliberately not used to build Requests, because auto-allowed calls have no consent block and 8.8 forbids using recorded outcomes. Those blocks are useful as Conformance evidence (section 8).

## 8. Conformance table

The evaluator must agree with Kiro's real behaviour. The table is the record of what Kiro actually did when rules were run in Kiro itself. It is being recorded now; this section defines where it lives, the row format, how it feeds the code, and which design decisions wait for it.

### 8.1 Location and role

- Data: `packages/core/conformance/table.json` (array of rows) and `packages/core/conformance/evidence/` (sanitized files that rows cite).
- **The rows are the test oracle.** A test replays every row through the evaluator and the Tool table and requires the same result as recorded.
- **The `ConformanceProfile` is the implementation.** It is a TypeScript constant, hand-written from the rows, in which every field has `rows: string[]` listing the Conformance rows that justify it. A test fails if a field has no citing row or cites a missing row. Until a field has rows it holds `PENDING` and the evaluator returns `conformance-pending` rather than a guess.
- Evaluator tests cite their rows in their names (5.15), for example `"CT-GLOB-004: ** crosses directories"`.

### 8.2 Row format

The types and a structural validator are in `test/support/conformance.ts`, and the rows in `conformance/table.json`. The format changed in three ways while the first rows were written (the first recording is described in 8.6).

```ts
type ConformanceArea = 'EFFECT' | 'PRECEDENCE' | 'SCOPE' | 'NOMATCH' | 'GLOB' | 'PATH' | 'HEADLESS' | 'CAPMAP' | 'SHELL';

interface ConformanceRowBase {
  id: string;                      // 'CT-<AREA>-<NNN>', unique, never reused; the area in the id is the row's area
  area: ConformanceArea;           // the question the row answers; one row has one area
  surface: 'ide' | 'cli';
  kiroVersion: string;             // as the maintainer's recording names it, e.g. 'kiro-cli 3.5.0'
  recordedOn: string;              // ISO date
  method: 'probe' | 'session-consent' | 'vendor-doc';   // vendor-doc only for CAPMAP rows (see below)
  evidence: {
    file: string;                  // a bare file name
    location: 'gate-samples' | 'evidence-folder';   // evidence-folder: under conformance/evidence/ and must exist
    positions: number[];           // 0-based line indexes of the records that show it (the numbering of an ACP source pointer); [] for a document
  };
  notes: string | null;
}

// A rule as written to the file. match: null means the field was absent, which is an observation in itself.
interface RuleSpec { scope: string; capability: string; match: string[] | null; exclude: string[]; effect: Effect }

interface EffectRow extends ConformanceRowBase {            // every area except PATH and CAPMAP
  mode: 'interactive' | 'headless';
  rules: RuleSpec[];
  request: { capability: string; path: string | null; command: string | null; workspaceRoot: string | null; tool: { name: string; nameSource: ToolNameSource } | null };
  observed: {
    effect: Effect | 'refused-to-parse';   // derived from the facts below
    permissionRequest: { capability; resource; askType; matchedRule; scope } | null;   // the request Kiro raised, as recorded
    resolution: 'none' | 'cancelled' | 'selected-accept' | 'selected-reject';
    callOutcome: 'ran' | 'ran-and-failed' | 'did-not-run-unanswered' | 'did-not-run-rejected' | 'did-not-run-denied';
    message: string | null;                // the tool's error text, verbatim
  };
}
interface PathRow extends ConformanceRowBase { area: 'PATH'; input: string; context: { workspaceRoot: string | null; cwd: string | null }; observedNormalized: string | null; matchesPatterns: { pattern: string; matched: boolean }[] }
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

### 8.6 The recording of 2026-11-23 (proposed reading, awaiting the maintainer's confirmation)

Recorded by running rules in kiro-cli 3.5.0 (headless, V3, no trust flags) and Kiro IDE 1.5.11, in a throwaway workspace whose rules were in the per-workspace file. The user-level file was not touched. `conformance/table.json` holds 36 rows (14 CAPMAP, 5 EFFECT, 7 HEADLESS, 2 NOMATCH, 3 PATH, 5 SHELL) and a list of four unverified tools. The evidence files are not in the repository yet: each row names its file and the record positions, and they enter through the sanitizer and the scan in their own step. No task 32 to 40 is unblocked by this section.

**Findings that change the design (each is a proposal until confirmed).**

1. **A headless `ask` is not a deny.** Kiro raises the permission request, resolves it with outcome `cancelled` (no selected option), and the call fails with "The permission request failed before it was answered, so this call did not run; the user did not reject it." Nobody decided. The evaluator reports this as its own effect, `unanswered` (proposed wording of 5.7 in 8.7). Rows CT-HEADLESS-001 to 007, CT-NOMATCH-002.
2. **Built-in defaults sit under the user's rules.** With no rule for it, `fs_read` inside the workspace is allowed and `fs_read` outside it asks (CT-NOMATCH-001, 002; the documentation adds that creating a permissions file adds to these defaults and does not replace them, and lists Kiro-scope rules that always ask or deny). "No matching rule" is therefore decided by the default policy of the capability and the location, not by one constant. A `Request` needs the `workspaceRoot` to know whether a path is inside it (change to 7.1, task 19).
3. **The file layout is a top-level mapping with a `rules:` list** of objects with `capability`, optional `match` (a list) and `effect`. The first draft of the parser (7.2, task 18) assumed a flat list. The documentation also names `exclude`, a `policies:` key (presets such as `approve-for-me`, which add rules and an `evaluate` rule) and `workspaceTrusted`. A file with `policies:` cannot be evaluated completely, so every verdict for it must say so (an `invalid-or-partial` flag like 5.13's).
4. **A rule with no `match` applies to every path tried**, and Kiro echoes the rule without a `match` key (CT-HEADLESS-001 to 004). `match` absent and `match: []` must not be treated alike; the row format keeps the difference (`match: null`).
5. **Paths.** An absolute path inside the workspace is named relative to the workspace root in the request, and the literal pattern `.gitignore` matched it (CT-PATH-001). `**` matched a root-level file (CT-PATH-002, with the caveat in its notes). An absolute path outside the workspace is named as given (CT-PATH-003).
6. **Rule B does not prove precedence.** In CT-HEADLESS-005 to 007 the request names the ask rule, but a permission request would be raised whether or not `**` also matches the dotfile `.gitignore`, so ask over allow is not shown by them. The documentation states deny over ask over allow; no row yet observes it.
7. **An ACP title cannot identify a shell call.** The titles of the file tools are stable (`Read File`, `Replace in File`, `Write File`), but a shell call's title is the description the model wrote ("Create empty file y"). The `acp-title` source is enough for the launch scope (`fs_read` and `fs_write`); for shell (Requirement 6) the ACP `kind` (`execute`) and the `command` argument must be used, and the design of 6 must say so.
8. **A parse refusal is a denial, and it is different from an unanswered ask.** An unclosed quote gave "Tool call denied: Kiro could not parse this shell command…" with no permission request (CT-SHELL-005). A compound command with one unallowed part raised one request for the whole command (CT-SHELL-002). Both are for Requirement 6.
9. **The IDE's file-change review is a `turn_approval`**, not a second tool approval, which matches the `turn_approval` handling of the linking pass (2.13). CT-EFFECT-004 and 005 record a rejection as outcome `selected` with option `reject`.

**Status of P1 to P8 (proposed).**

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

About 20 further requests would close everything above, within the account limits of the first recording (serialized, 20 seconds apart).

### 8.7 Proposed wording for 5.7 (not applied)

The first recording shows that a headless `ask` does not become an explicit deny. The change, with every other criterion of 5 unchanged:

> **5.7** WHILE the Mode is `headless`, WHEN the winning effect is `ask`, THE Core SHALL return the effect `unanswered` and SHALL state in the reason that the rule's effect is `ask`, that Kiro raises the permission request and cancels it because no interactive channel can answer it, that the tool call therefore does not run, and that this is neither a `deny` by a rule nor a rejection by a person. WHEN the winning effect is `deny`, THE Core SHALL return `deny`.
>
> **5.8** (unchanged) WHILE the Mode is `headless`, THE Core SHALL NOT return `ask` as an Effect.

`unanswered` is a value of the Verdict's effect only (`Effect` for rules stays `allow`, `ask`, `deny`, `evaluate`). The consequences, each a one-line change when confirmed: the glossary gets "Verdict effect: an Effect, or `unanswered`"; 8.2 compares verdict effects, so a headless `ask` and a headless `deny` now differ (they are different in Kiro: one is a rule, the other nobody); property P-6 becomes "headless never returns `ask`, and equals the interactive result with `ask` replaced by `unanswered`"; the product steering line "in headless mode every `ask` becomes a deny" is reworded the same way. I chose a distinct effect over a second field on the verdict, because the divergence strip compares effects and would otherwise show `deny` on both sides. A field named `cause` next to `deny` is the alternative, and costs only the divergence labelling.

The matching change for the adapter (3.11, task 39): an outcome whose `outcome` is `cancelled` gets the decision `cancelled` (a new value) and the decider `unknown`, with a new basis code `acp-cancelled-no-responder`; it is not `policy`, because no rule decided, and not `user`.

## 9. Sanitizer (Requirement 7)

`sanitize(text: string, options?: { knownRoots?: readonly string[] }): { text: string; report: SanitizeReport }`.

### 9.1 Method

1. **Learn roots.** Collect values of JSON keys named `workspaceRoot`, plus `options.knownRoots`, skipping any that are already placeholders. Order: first appearance. These become `/workspace/project`, `/workspace/project-2`, and so on. Longer roots are replaced first.
2. **Per line.** If the line parses as a JSON object, walk every string value and every key (iteratively, depth-capped) and replace. If anything changed, re-serialize with `JSON.stringify` (key order preserved); an unchanged line keeps its original bytes. If the line is not JSON, apply the same replacements to the text (7.9).
3. **Private key blocks** that span several lines in non-JSON text: each line from the begin marker to the end marker is replaced by the placeholder, so the line count is kept.
4. Replacement passes run in a fixed order: private-key blocks, GitHub tokens, `sk-` keys, AWS access key ids, emails, AWS account ids, high-entropy values after `key|token|secret`, then paths.
5. Line count and order never change (7.7). Placeholder text contains no quote, backslash or control character, so JSON stays valid.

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

## 10. Divergence (Requirement 8)

```ts
diverge(input: {
  a: RuleSet; b: RuleSet; events: readonly Event[]; mode: Mode;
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
- `differs` compares only `effect`. `allow` vs `evaluate` counts as a difference because the strings differ. Open point 5 in the requirements asks you to confirm.
- `firstDifference` is the smallest `index` with `differs`. Counts follow 8.4.
- Rule-set equality uses the sorted key lists (7.3). Equal sets give no difference. Swapping `a` and `b` swaps the verdicts in each row and keeps indexes and counts (8.6, 8.7).
- Recorded outcomes (`permission_outcome`) are ignored when building rows (8.8). Wards composes "base file + candidate rule" sets by concatenating `rules`; each rule carries its own scope, so core needs no merge function.
- `mode` is one value for the whole run. Wards shows interactive and headless by calling `diverge` twice.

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
| P-6 | With `mode = 'headless'` the verdict is never `effect: 'ask'`. Also: headless verdict equals the interactive verdict with `ask` mapped to `deny`. | 5.7, 5.8, 9.7 |
| P-7 | Adding an `exclude` glob to a rule never makes the rule apply to a request it did not already apply to, so the set of applicable rules only shrinks. | 5.3, 9.8 |
| P-8 | `sanitize` is deterministic and idempotent; line count is equal; every JSON line stays valid JSON; no pattern from 9.2 matches the output; the report contains no substring (length ≥ 4) of any replaced value; equal values map to equal placeholders. | 7.3 to 7.8, 9.9 |
| P-9 | The sanitized output of a generated text with secrets in every position, written to a temp file, passes `node scripts/scan.mjs` (one spawn per property run over a combined text). | 7.2, 7.6, 9.9, 9.12 |
| P-10 | Swapping the rule sets gives the same `firstDifference` and counts; equal rule sets (also in another order, with duplicates) give `firstDifference = null`. | 8.6, 8.7, 9.10 |
| P-11 | Round trip: `JSON.parse(JSON.stringify(e))` deep-equals `e` for every adapter Event. | 1.10 |
| P-12 | Monotonic restriction: adding a rule never makes the verdict less restrictive in the order `allow < ask < deny` (when the verdict is not `evaluate` and not `cannot-assess`). | 5.4 |

P-11 and P-12 follow from existing requirements and add no new IDs. P-4 and P-3 also run over adversarial inputs: one very long line, deep nesting, a line of 100000 `[`, lone surrogates, NUL bytes.

### 11.3 Example-based tests, fixtures and conformance replay

Fixtures live in `packages/core/fixtures/` (structure.md). There are two kinds and each file says which:

1. **Synthetic** (first, written by hand now). Small files that reproduce the record shapes catalogued in section 2 (the same field names and enum values, invented paths, ids and text). They cover: every mapped type, an approval whose request comes before its tool call and after it, a `run_command_`-prefixed request linked by `modelToolUseId`, an unresolved request, an unmatched outcome, a `user_input` interaction, an ACP stream with text chunks, partial `rawInput` and diagnostic lines, `runFinished`, `runError`, a missing end, an unsupported schema. Directory `fixtures/synthetic/`.
2. **Sanitized from real sessions** (after the sanitizer and `tools/sanitize-file.mjs` exist). The maintainer runs the tool on a real file outside the repo, reviews the output and, if needed, trims it to an excerpt. Only then is the result placed in `fixtures/sanitized/`, with a header file stating the tool version, the report counts and the reviewer's note. I (the agent) do not read real session files to produce these and do not copy them. Samples A and B are used this way, by you, not by me.

Other tests: golden mapping tests per record type; link cases (5.5); trail at specific cursors; evaluator tests named by Conformance row; parser errors with line numbers; the conformance replay (8.1); the profile-citation check (8.1); a boundary test (no imports from `apps/`, nothing outside the public entry in `index.ts`, no Node-only globals in `dist`, 10.1, 10.2, 10.4).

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

Also, a small clarification that needs no change: 2.8 rejects empty lines while 9.5 covers non-empty lines. The design rejects blank lines in the middle of a file, and treats the empty segment after a final newline as no line.

## 14. Traceability

| Requirement | Design section | Tests |
|---|---|---|
| 1 | 4 | P-3, P-11, validator unit tests |
| 2 | 5.1 to 5.3, 5.5 | P-3, P-4, mapping and link tests |
| 3 | 5.1, 5.2, 5.4 | P-3, P-4, stream tests |
| 4 | 6 | P-1, P-2, trail tests |
| 5 | 7, 8 | P-5, P-6, P-7, P-12, conformance replay |
| 6 | 7.4 step 1 | unit test for `shell-deferred` |
| 7 | 9 | P-8, P-9 |
| 8 | 10 | P-10, divergence tests |
| 9 | 11 | all |
| 10 | 3 | boundary and purity tests |

## 15. Decisions

Made on review:

1. Δ1 to Δ8 accepted as written.
2. YAML parser: the `yaml` package, pinned to 2.9.1.
3. Fixtures: synthetic first. The sanitized-from-real set comes after the sanitizer exists and the maintainer has reviewed its output.
4. `scripts/scan.mjs` gaps: fixed in this spec (Requirement 11).
5. Conformance results (P1 to P8): still being recorded. Tasks for them are blocked until the rows exist.
