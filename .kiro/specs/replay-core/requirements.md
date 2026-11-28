# Requirements: replay-core

## Introduction

`replay-core` is the shared skeleton in `packages/core`. Both apps use it: `apps/autopsy` replays one session, `apps/wards` compares permission rules against recorded requests. This spec covers the log contract, two adapters, the reducer, the permission rule evaluator, the sanitizer, the divergence function and the property-based tests for the core invariants. It also closes two gaps in the repository scan script that real sessions exposed (Requirement 11). Requirements 14 and 15 add a third way to use the skeleton, from a terminal and from Kiro itself: a command that checks a rule change against a recorded run, and a Kiro custom agent that runs it.

This spec adds no UI. It adds no runtime dependency to core unless the design justifies one (for example a YAML parser). Any such dependency is a design decision for review.

## Glossary

- **Core**: the package at `packages/core`, imported only through its public entry.
- **Event**: one normalized record in the log contract.
- **Source pointer**: the reference from an Event back to its raw record. For session files it is the file and 1-based line number. For streams it is the 0-based stream index.
- **Session JSONL**: the per-session `messages.jsonl` file that Kiro writes, and the `sub-executions/<id>.jsonl` file of a sub-agent, which has the same line shape. Record types: `user`, `assistant`, `tool_call`, `tool_result`, `pending_interaction`, `interaction_resolved`, `usage_summary`.
- **ACP stream**: the stream-json output of `kiro-cli chat --no-interactive --output-format stream-json`. It starts with `runStarted` (with `payloadSchema: "acp"`), carries `sessionUpdate` records, and ends with `runFinished` or `runError`.
- **Rule**: an entry in `permissions.yaml` with `capability`, `match`, `exclude` and `effect`.
- **Rule set**: the Rules to evaluate together, each labelled with the scope it came from. It also lists the invalid Rules and the unmodelled content of the file it was parsed from (5.13, 5.19).
- **Effect**: one of `allow`, `ask`, `deny`, `evaluate`.
- **Request**: one recorded permission request: a capability plus a path or a command, the workspace root of the run, and the Event it came from.
- **Verdict**: the evaluator's result for one Request and one Rule set. It is a Verdict effect, or `cannot-assess`, plus the deciding Rule and a reason.
- **Mode**: `interactive` or `headless`.
- **Verdict effect**: an Effect, or `unanswered`. `unanswered` is what a headless run gives when the winning effect is `ask`: Kiro raises the permission request and cancels it because nobody can answer, so the tool call does not run. It is neither a `deny` by a rule nor a rejection by a person (5.7).
- **Unmodelled content**: content of a `permissions.yaml` that is valid but that Core does not evaluate: a `policies:` key, a `workspaceTrusted:` key, a top-level key it does not know, and a rule for a capability it does not model (5.19).
- **Rule shape**: the capability, the effect, the forms of the `match` patterns (or their absence) and the forms of the `exclude` patterns (or their absence) of a Rule (5.22).
- **Checked shape**: a Rule shape that the conformance profile lists, together with the Kiro versions and the Conformance rows in which Kiro was run with a Rule of that shape (5.22).
- **Display item**: one entry of the list that the chunk-merging function returns. It shows one Event, or a run of merged text chunks.
- **Decider**: who answered a permission request: `user`, `policy` or `unknown`. `unknown` means the source record does not show it.
- **Tool table**: the one table that maps a Kiro tool name to a permission capability and to the argument that holds the path or the command (Requirement 5.17).
- **Conformance table**: the recorded results of running rules in real Kiro. It will be added to the design and is the reference for evaluator behaviour.

## Requirements

### Requirement 1: Log contract

**User story:** As an app developer, I want one normalized event model for every record the apps show, so that both apps render any Kiro log without knowing its file format.

#### Acceptance Criteria

1.1 THE Core SHALL define one Event type with these fields: actor, kind, time, order, tool name, tool arguments, and source pointer.

1.2 THE Core SHALL restrict actor to `user`, `agent`, `hook` or `policy`, and SHALL allow the additional value `unknown` for `unrecognized` Events only.

1.3 THE Core SHALL restrict kind to `prompt`, `message`, `tool_call`, `tool_result`, `permission_request`, `permission_outcome`, `hook_run`, `usage`, `turn_boundary` or `unrecognized`.

1.4 THE Core SHALL give every Event an order value that is unique within its log and increases with the position of its source record.

1.5 WHEN a source record carries no timestamp, THE Core SHALL set the Event time to an explicit "unknown" value and SHALL NOT infer or invent a time.

1.6 WHERE an Event is a tool call, a tool result or a permission request, THE Core SHALL carry the tool name and the tool arguments as recorded. WHEN the source record has no tool name field and gives only a title, as the ACP stream does, THE Core SHALL record the title as the tool name and SHALL record which source the name came from.

1.7 THE Core SHALL give every Event a source pointer that identifies the exact source record it came from.

1.8 WHEN a permission outcome Event exists, THE Core SHALL link it to the permission request Event it answers, SHALL link it to the tool call Event it gates when the request gates one, and SHALL record who decided (`user`, `policy` or `unknown`) with a short basis code that says why.

1.9 THE Core SHALL export a validator for the log contract that returns each violation with the Event order and the field name.

1.10 THE Core SHALL keep Events as plain serializable data, so that serializing and parsing an Event returns an equal Event.

1.11 THE Core SHALL set the decider to `unknown` whenever the source record does not show who decided, and SHALL NOT infer `user` or `policy` without a documented basis.

### Requirement 2: Session JSONL adapter

**User story:** As a user of Autopsy, I want to load a Kiro `messages.jsonl` file, so that I can replay what the agent did.

#### Acceptance Criteria

2.1 WHEN given the text of a Session JSONL file, THE Core SHALL return the Events in file order, a list of rejected records, and a count of records read.

2.2 THE Core SHALL map `user` to a `prompt` Event, `assistant` to a `message` Event, `tool_call` to a `tool_call` Event, `tool_result` to a `tool_result` Event, and `usage_summary` to a `usage` Event.

2.3 WHEN a record has type `pending_interaction`, THE Core SHALL produce a `permission_request` Event and, WHEN the interaction is a tool approval, SHALL link it to the tool call it gates.

2.4 WHEN a record has type `interaction_resolved`, THE Core SHALL produce a `permission_outcome` Event that records accept or reject, records the option chosen, and links to the matching `permission_request` Event and the tool call it gates.

2.5 IF a `pending_interaction` has no `interaction_resolved` in the file, THEN THE Core SHALL keep the `permission_request` Event and mark it unresolved.

2.6 IF an `interaction_resolved` cannot be matched to a `pending_interaction`, or answers a tool approval and cannot be matched to its tool call, THEN THE Core SHALL keep the `permission_outcome` Event, leave the link empty and add a warning that names the source pointer.

2.7 WHEN a record has a type that the adapter does not recognize, THE Core SHALL produce an `unrecognized` Event that keeps the raw record and its source pointer, and SHALL NOT drop the record.

2.8 IF a line is empty, is not valid JSON, or is not a JSON object, THEN THE Core SHALL add an entry to the rejected records with the line number and a reason, and SHALL continue with the next line.

2.9 THE Core SHALL NOT throw for any text input.

2.10 THE Core SHALL set each Event's source pointer to the file label passed by the caller and the 1-based line number of the record.

2.11 WHEN a line has no trailing newline, such as the last line of a file that is still being written, THE Core SHALL read it as a normal record if it parses and SHALL reject it with a reason if it does not.

2.12 THE Core SHALL map `turn_start`, `turn_end` and `session_start` records to `turn_boundary` Events, and `session_metadata` records to `usage` Events.

2.13 WHEN a `pending_interaction` is a user question, a turn approval or any other interaction that gates no tool call, THE Core SHALL keep the `permission_request` Event with no gated tool call and SHALL NOT add a warning for the missing link.

2.14 WHEN an `interaction_resolved` record shows that an option was selected or a question was answered, THE Core SHALL set the decider to `user` with the basis `ide-option-selected`, and otherwise THE Core SHALL set it to `unknown`.

2.15 WHEN a record has type `ContextualHookInvoked`, THE Core SHALL produce a `hook_run` Event with actor `hook`. `hookName` SHALL come from `name`, `status` from `status`, `actionType` from `hookActionType`, `operationId` from `operationId`, and `hookId` from `hookId` reduced to the part after the last `/.kiro/hooks/`, so that no absolute path is kept in that field. WHEN `hookId` is missing, is not a string or has no `/.kiro/hooks/` in it, THE Core SHALL set `hookId` to null. WHEN any other of the five fields is missing or is not a string, THE Core SHALL set it to null, SHALL still produce the `hook_run` Event, and SHALL NOT throw. The record shape was observed in Kiro IDE 1.5.11 (design 2.4) and is recorded in the observation list there.

2.16 THE Core SHALL read a sub-execution file (`sub-executions/<id>.jsonl` next to a session) with the Session JSONL adapter, as a file of the same line shape, and SHALL detect it by content (12.6), as it does a session file. THE Core SHALL NOT read the sub-execution files of a session on its own; the caller passes each file's text and label.

2.17 WHEN two or more `tool_call` Events have the same non-null `toolCallId`, THE Core SHALL give one `tool_call` Event for that call, at the position of its first record, and SHALL fold the later records into it. This holds for the ACP stream, where `kiro-cli` announces a call (`tool_call`, title, `rawInput` `{}`) and then fills it in with `tool_call_update` records of status `in_progress`, and for the Session JSONL adapter, whose own files have not been seen to do it. The folded Event takes its `tool` from the first record that has one, its `args` from the last record whose arguments are not empty (else the first record's), its `status` from the last record that has one, and its `toolKind` from the first record that has one. Its `phase`, `source`, `raw` and `time` are those of the first record. A record with a null `toolCallId` is never folded. A `tool_result` is never folded: it stays its own Event.

2.18 THE `tool_call` Event SHALL list every later record that was folded into it in `data.updates`, in stream order, each with its Source pointer, its parsed record, its `phase` and its `status`, so that an app can show every record that contributed and link each to its line. `updates` is `[]` for a call that was one record. The Event orders stay contiguous from 0 after folding, and the Source pointers of the Events and of all `updates` together are strictly increasing.

### Requirement 3: ACP stream adapter

**User story:** As a user of either app, I want to load the stream-json output of a headless Kiro run, so that I can replay and test rules against it.

#### Acceptance Criteria

3.1 WHEN given the text of an ACP stream, THE Core SHALL return the Events in stream order, a list of rejected records, and a run status of `finished`, `error` or `incomplete`.

3.2 WHEN the stream contains a `runStarted` record whose `payloadSchema` is `acp`, THE Core SHALL produce a `turn_boundary` Event for the start of the run.

3.3 IF the stream contains a `runStarted` record whose `payloadSchema` is not `acp`, THEN THE Core SHALL report an unsupported schema, name the value found, and produce no Events from the `sessionUpdate` records of that run.

3.4 WHEN the stream contains a `sessionUpdate` record, THE Core SHALL map it to a prompt, message, tool call, tool result, permission request, permission outcome or usage Event according to its update type.

3.5 WHEN a `sessionUpdate` record has an update type that the adapter does not recognize, THE Core SHALL produce an `unrecognized` Event that keeps the raw record and its source pointer.

3.6 WHEN the stream contains `runFinished`, THE Core SHALL produce a `turn_boundary` Event for the end of the run and set the run status to `finished`.

3.7 WHEN the stream contains `runError`, THE Core SHALL produce a `turn_boundary` Event that records the error and set the run status to `error`.

3.8 IF the stream ends with neither `runFinished` nor `runError`, THEN THE Core SHALL set the run status to `incomplete` and SHALL keep every Event read so far.

3.9 IF a line is empty, is not valid JSON, or is not a JSON object, THEN THE Core SHALL add an entry to the rejected records with the stream index and a reason, and SHALL continue with the next line.

3.10 THE Core SHALL set each Event's source pointer to the stream label passed by the caller and the 0-based stream index of the record.

3.11 THE Core SHALL set the decider of every permission outcome read from an ACP stream to `unknown`, because the stream has no decider field, EXCEPT WHERE the Conformance table records a distinctive shape for an explicit `deny` by a rule in headless mode, in which case THE Core SHALL set the decider to `policy` for outcomes of that shape and SHALL cite the Conformance row.

3.12 THE Core SHALL NOT throw for any text input.

3.13 THE Core SHALL read permission requests, permission outcomes, hook runs, turn boundaries and usage records that arrive inside `session_info_update` records, selected by the kind recorded in the update's `_meta.kiro.kind`, and SHALL map them to the matching Event kinds: `pending_interaction` to `permission_request`, `interaction_resolved` to `permission_outcome`, `hook_update` to `hook_run`, `turn_start` and `turn_end` to `turn_boundary`, and `turn_completion`, `session_usage` and `context_usage` to `usage`.

3.14 IF a line of the stream is not JSON and starts with a bracketed log level such as `[INFO]`, THEN THE Core SHALL reject it with the class `diagnostic` and SHALL continue with the next line.

3.15 WHEN a tool call update has no tool name field, THE Core SHALL use its title as the tool name and SHALL mark the name source as `acp-title`.

3.16 WHEN an `interaction_resolved` record has the outcome `cancelled` (no option was selected), as Kiro records a permission request that a headless run cancels, THE Core SHALL record the decision `cancelled`, the decider `unknown` and the basis `acp-cancelled-no-responder`, and SHALL NOT record the decider `policy` or `user`, because no rule decided and nobody answered. THE Core SHALL cite the Conformance rows that record this shape.

### Requirement 4: Deterministic reducer

**User story:** As an app developer, I want a reducer from Events to timeline state, so that scrubbing, selection and the decision trail behave the same every time.

#### Acceptance Criteria

4.1 THE Core SHALL provide a reducer that takes timeline state and an action and returns new timeline state, and SHALL NOT mutate its inputs.

4.2 THE Core SHALL define timeline state as the ordered Events, the cursor position, the selected Event, and the decision trail up to the cursor.

4.3 WHEN given a list of Events, THE Core SHALL provide an initial state with the cursor at the first Event and no Event selected.

4.4 WHEN the cursor-move action targets a position outside the Events, THE Core SHALL clamp the cursor to the nearest valid position.

4.5 WHEN the cursor moves, THE Core SHALL recompute the decision trail so that it contains, in order, exactly the permission requests and permission outcomes at or before the cursor, each paired with the tool call it gates and who decided (`user`, `policy` or `unknown`).

4.6 WHEN the select action targets an Event, THE Core SHALL set it as the selected Event, and WHEN the target does not exist, THE Core SHALL leave the state unchanged.

4.7 THE Core SHALL compute state from its arguments only, using no clock, no randomness and no I/O.

4.8 WHEN the same Events and the same sequence of actions are applied twice, THE Core SHALL return deeply equal states.

4.9 WHEN a sequence of cursor-move actions ends at position P, THE Core SHALL return the same state as a single cursor-move to P, except for selection set between the moves.

4.10 THE Core SHALL provide a pure function that merges consecutive partial `message` Events of the same channel and turn into display items that list the orders of the Events they merge, WITHOUT changing, removing or reordering the Events.

4.11 THE chunk-merging function SHALL return display items that together show every Event exactly once and in order: one merged item for each run of partial `message` Events, and one single-Event item for every other Event, so that an app never has to add the Events that were not merged.

### Requirement 5: Permission rule evaluator (launch scope)

**User story:** As a user of Wards, I want to know what Kiro would do with a recorded request under a given rule set, so that I can trust a rule before I use it.

#### Acceptance Criteria

5.1 WHEN given a Rule set, a Request and a Mode, THE Core SHALL return a Verdict that contains a Verdict effect or `cannot-assess`, the deciding Rule (with its scope and its identity, which is its canonical content, and with its position in the file as information only), and a reason.

5.2 THE Core SHALL support the capabilities `fs_read` and `fs_write` at launch, with `match` and `exclude` written as path globs.

5.3 A Rule SHALL apply to a Request WHEN the Rule's capability equals the Request's capability, the Request's path matches at least one `match` glob, and the Request's path matches no `exclude` glob.

5.4 WHEN more than one Rule applies, THE Core SHALL pick the effect by the precedence deny, then ask, then allow, then evaluate, and SHALL report a Rule that carries that effect as the deciding Rule.

5.5 WHEN Rules from more than one scope apply, THE Core SHALL apply the most restrictive effect across all scopes and SHALL name the scope of the deciding Rule.

5.6 WHILE the Mode is `interactive`, WHEN the winning effect is `evaluate`, THE Core SHALL return the effect `evaluate` with the reason "Kiro decides at run time" and SHALL NOT simulate the evaluation. WHILE the Mode is `headless`, THE Core SHALL treat an `evaluate` Rule as not active: it does not apply, it is not listed as a deciding or matched Rule, and the reason says how many were skipped (CT-HEADLESS-008). Not recorded: `evaluate` in the IDE.

5.7 WHILE the Mode is `headless`, WHEN the winning effect is `ask`, THE Core SHALL return the Verdict effect `unanswered` and SHALL state in the reason that the rule's effect is `ask`, that Kiro raises the permission request and cancels it because no interactive channel can answer it, that the tool call therefore does not run, and that this is neither a `deny` by a rule nor a rejection by a person. WHEN the winning effect is `deny`, THE Core SHALL return `deny`.

5.8 WHILE the Mode is `headless`, THE Core SHALL NOT return `ask` as an Effect.

5.9 WHEN the Rule set and the Request are the same, THE Core SHALL return the same Verdict regardless of the order of the Rules, except where the precedence in 5.4 and the scope rule in 5.5 define an order.

5.10 IF no Rule applies to a Request, THEN THE Core SHALL return the result that the Conformance table records for that case, and SHALL name it as "no matching rule" in the reason.

5.11 IF a Request uses a capability that the evaluator does not model, THEN THE Core SHALL return `cannot-assess` with a reason that names the capability, and SHALL NOT guess an Effect.

5.12 IF a Request has no path, or has a path that cannot be read as a path, THEN THE Core SHALL return `cannot-assess` with a reason.

5.13 IF a Rule has a defect that a recording shows Kiro refuses the whole file for (a `match` that is a single string, an effect that is not one of the four, a missing capability, a key that is not capability, match, exclude or effect), THEN THE Core SHALL return a parse error for it that says that Kiro refuses the file and denies every tool call until it is fixed, and SHALL return no Rules from the file. IF a Rule has an unknown capability, or a glob that cannot be parsed (a recording shows that Kiro does not refuse the file for either), or any other defect that no recording covers (a missing effect, a pattern that is not text, an `exclude` that is not a list), THEN THE Core SHALL report the Rule as invalid with its position and reason, SHALL NOT use it for any Verdict, and SHALL mark every Verdict as made with an invalid Rule present.

5.14 WHEN given the text of a `permissions.yaml` file, THE Core SHALL parse it into a Rule set at the boundary and SHALL return parse errors with a line number instead of throwing. THE Core SHALL read the layout that the Conformance table records: a top-level mapping with a `rules` list; a top-level key that it does not know is accepted (as Unmodelled content); YAML anchors and aliases are accepted (at most 100 aliases in one file) and an alias is read as the node that it names; an alias that names no anchor before it, a syntax error, and a top level that is not a mapping are errors and give no Rules; a `match` that is an empty list is a Rule that applies to every path. WHEN a recording shows that Kiro refuses a file with a defect, and denies every tool call until it is fixed, THE Core SHALL mark the parse error for that defect as one that Kiro refuses.

5.15 THE Core SHALL match globs and normalize paths as the Conformance table records, and SHALL cite the matching Conformance table row in the evaluator's test names.

5.16 THE Core SHALL NOT read the file system, the clock or the network in the evaluator.

5.17 THE Core SHALL turn a recorded tool call into a Request through one table that maps each Kiro tool name to its permission capability and names the argument that holds the path or the command, and IF a tool name is missing from the table, THEN THE Core SHALL return `cannot-assess` with the tool name in the reason. The rows of the table SHALL come from the capability map in the Conformance table.

5.18 THE Core SHALL carry on every Request the workspace root of the run it comes from, as a path that the log shows or as null when the log shows none or shows several different ones, and SHALL use it, and nothing else, to decide whether a path is inside the workspace. WHEN that decision is needed and the Request has no workspace root, THEN THE Core SHALL return `cannot-assess` with a reason and SHALL NOT assume a root.

5.19 WHEN given the text of a `permissions.yaml` file, THE Core SHALL report, in the result of the parser, every part of the text that is valid but that it does not evaluate (Unmodelled content): a `policies:` key, a `workspaceTrusted:` key, a top-level key it does not know, and a rule for a capability it does not model, including the meta-capabilities `all`, `builtin` and `filesystem`. Each item SHALL have its line and a reason. THE Core SHALL NOT drop any such part silently and SHALL NOT evaluate it.

5.20 WHEN a Rule set holds Unmodelled content, THE Core SHALL mark every Verdict made with it, including `cannot-assess` Verdicts, as made with unmodelled content present, so that no Verdict is read as the behaviour of the whole file.

5.21 THE Core SHALL provide read-only information about the conformance profile: the Kiro versions named by the Conformance rows that the profile cites, the number of checked shapes, the decisions that are still pending, and the pattern features that no row covers, so that an app can say which behaviour its Verdicts follow.

5.22 THE Core SHALL provide a lookup that takes a valid Rule and returns whether its Rule shape is a Checked shape. WHEN it is, THE lookup SHALL return the Kiro versions and the Conformance row ids that check it. WHEN it is not, THE lookup SHALL return that it is not, with a reason. THE lookup SHALL depend on the Rule's shape only, never on a Request, a Mode or a Verdict, and SHALL NOT throw for any input.

5.23 THE Core SHALL provide a function `formatRules(rules)` that takes a list of Rules and returns the text of a `permissions.yaml` in the layout that the parser reads: a top-level `rules` list in block style, each Rule written with `capability`, then `match` (only WHEN the Rule has one), then `exclude` (only WHEN it is not empty), then `effect`. THE text SHALL hold no anchor, alias, tag or comment. WHEN the text of a list of valid Rules for modelled capabilities is parsed, THE parser SHALL return no errors, no invalid Rules and no Unmodelled content, and Rules whose canonical keys equal those of the input once the scope is the same (the scope and the line of a Rule are not written). An empty list gives a file with an empty `rules` list.

5.24 WHEN a Request needs a decision that no Conformance row records, THE Core SHALL return `cannot-assess` with the code `conformance-pending` and a reason that names the case and the decision, and SHALL NOT guess. The cases are: a Rule of the Request's capability that has a pattern with a feature that no row covers (a backslash escape, a leading `/` or `~`, an empty segment, a `..` segment); a Rule of the Request's capability when the path is outside the workspace; and a path that ends in a slash. THE profile information of 5.21 SHALL list the pattern features that no row covers.

5.25 WHEN the parse of a `permissions.yaml` has a parse error that Kiro refuses the file for (`kiroRefuses`, recorded in CT-FILE-001, 003, 005, 007, 008, 009, 013), THE Core SHALL carry the first such error (line and message) on the Rule set it returns, and WHEN a Rule set carries it, THE evaluator SHALL return for every Request, in both Modes and whatever the capability, the Verdict effect `refused-file`, with `ruleEffect` `deny`, no deciding Rule, and a reason that gives the line and message of that error, says that Kiro refused the file and denies every tool call, reads included, until it is fixed, cites the CT-FILE rows, and says that this is neither a `deny` by a rule, nor an `ask` that nobody answered (`unanswered`), nor a rejection by a person. `refused-file` is a Verdict effect of its own, so the divergence of Requirement 8 treats it like any other (8.2). A parse error without `kiroRefuses` SHALL leave the Rule set as it is, with no Rules and no refusal.

5.26 THE Core SHALL export the limit on the size of a `permissions.yaml` text (`MAX_PERMISSIONS_TEXT`, in UTF-16 code units) from its public entry, and the parse error for a text above it SHALL have the code `text-too-large`, so that an app does not match on the message. Not recorded, so that error has `kiroRefuses` false.

### Requirement 6: Shell capability (deferred)

**User story:** As a user of Wards, I want shell commands checked against rules too, so that I can test the rules that matter most for risk.

This requirement is not part of the launch scope. It is recorded here so that its number stays stable. It will be specified and designed separately before any shell code is written.

#### Acceptance Criteria

6.1 UNTIL this requirement is accepted for implementation, THE Core SHALL return `cannot-assess` for every Request with capability `shell`, with a reason that says shell support is a later requirement (Requirement 6).

6.2 WHEN this requirement is accepted, its acceptance criteria SHALL cover command parsing, compound commands and the Conformance table rows for shell.

### Requirement 7: Sanitizer

**User story:** As a maintainer, I want to turn one of our own sessions into a publishable one, so that I can use real behaviour as a fixture without leaking anything personal.

#### Acceptance Criteria

7.1 WHEN given the text of a session or stream file, THE Core SHALL return sanitized text and a report.

7.2 THE Core SHALL replace absolute home-directory paths for macOS, Linux and Windows, email addresses other than GitHub noreply addresses, AWS account ids, AWS access key ids, GitHub tokens, `sk-` style keys, private key blocks, and long high-entropy values after `key`, `token` or `secret`.

7.3 THE Core SHALL replace each distinct original value with a placeholder that depends only on the category and on the order in which that value first appears, so that equal values receive equal placeholders within one run.

7.4 WHEN the same input is sanitized twice, THE Core SHALL return identical text and an identical report.

7.5 WHEN already sanitized text is sanitized again, THE Core SHALL return it unchanged.

7.6 THE Core SHALL choose placeholders that match none of the shapes in 7.2.

7.7 THE Core SHALL apply replacements inside JSON string values and JSON object keys, SHALL keep every line valid JSON if it was valid JSON, and SHALL keep line count and line order unchanged, so that source pointers stay valid.

7.8 THE Core SHALL return a report that holds only counts per category and the number of lines changed, and SHALL NOT include any original value, any placeholder-to-original mapping, or any part of an original value.

7.9 WHEN a line is not valid JSON, THE Core SHALL still replace matches in it as plain text.

7.10 THE Core SHALL document in its test fixtures that sanitizing is a safety net and that the maintainer reviews sanitized output before it is added to the repository.

7.11 THE Core SHALL also replace workspace root paths recorded in the input (values of keys named `workspaceRoot`, and roots given by the caller), absolute paths under a mounted-volume prefix (`/Volumes/<name>/`), and Windows home paths whose backslashes are JSON-escaped, with stable placeholders, and SHALL count each under its own category.

7.12 THE Core SHALL replace the value of every member named `reasoningSignature`, at any depth of a JSON record (a session record or an ACP stream record), with the fixed placeholder string `<REDACTED_SIGNATURE>`, and SHALL count each replacement, and each distinct original value, under the category `opaque-signature`. The value is an opaque, provider-issued blob tied to the account that produced the log. THE Core SHALL NOT print or keep the value in the report, and SHALL NOT count anything found inside it under another category. A member that already holds the placeholder is left as it is and is not counted, so that 7.5 holds.

### Requirement 8: Divergence

**User story:** As a user of Wards, I want to see where two rule sets first give different results on the same run, so that I can find the request that matters.

#### Acceptance Criteria

8.1 WHEN given two Rule sets, a list of Events and a Mode, THE Core SHALL extract the Requests from the Events in order, evaluate each Request under both Rule sets, and return one row per Request with both Verdicts and the Event it came from.

8.2 THE Core SHALL return the index of the first row where the two Verdict effects differ, or no index when they never differ. `unanswered` is a Verdict effect of its own, so a row where one side is `deny` and the other `unanswered` differs.

8.3 WHEN either Verdict is `cannot-assess`, THE Core SHALL mark the row as not comparable, SHALL NOT count it as a difference, and SHALL list the row separately.

8.4 THE Core SHALL return the count of differing rows and the count of not comparable rows.

8.5 WHEN a Request has no tool call Event to read from, or its tool arguments do not contain the data needed to build a Request, THE Core SHALL return a row marked not comparable with a reason.

8.6 WHEN the two Rule sets are equal as sets of Rules, THE Core SHALL return no first-difference index.

8.7 WHEN the two Rule sets are swapped, THE Core SHALL return the same first-difference index and the same counts.

8.8 THE Core SHALL use the recorded Requests only and SHALL NOT use the recorded outcomes to choose an Effect.

### Requirement 9: Property-based tests

**User story:** As a maintainer, I want the core invariants checked with generated input, so that bugs in edge cases show up before the apps do.

#### Acceptance Criteria

9.1 THE Core test suite SHALL include a fast-check property for each invariant in 9.2 to 9.10, each citing the requirement it checks.

9.2 (Requirements 4.7, 4.8) For any list of Events and any action sequence, running the reducer twice returns deeply equal states.

9.3 (Requirement 4.9) For any list of Events and any cursor positions, a sequence of cursor moves returns the same state as a single move to the last position.

9.4 (Requirements 1.4, 1.7, 1.9, 2.9, 3.12) For any text input, including malformed and truncated text, each adapter returns without throwing, and every Event it returns passes the log contract validator.

9.5 (Requirements 2.7, 2.8, 3.5, 3.9) For any text input, every non-empty line is accounted for exactly once, as an Event or as a rejected record.

9.6 (Requirement 5.9) For any Rule set, Request and Mode, permuting the Rules within one scope returns the same Verdict.

9.7 (Requirements 5.6, 5.7, 5.8) For any Rule set and Request in `headless` Mode, the Verdict is never `ask`, and its Verdict effect equals the one in `interactive` Mode for the same Rule set without its `evaluate` Rules, with `ask` replaced by `unanswered`.

9.8 (Requirement 5.3) For any Rule and Request, adding an `exclude` glob to the Rule never makes the Rule apply to more Requests.

9.9 (Requirements 7.4, 7.5, 7.6, 7.7, 7.8, 7.12) For any text input, sanitizing is deterministic and idempotent, preserves line count, and produces output where none of the shapes in 7.2 remain, and the report contains no substring of any replaced value.

9.10 (Requirements 8.6, 8.7) For any two Rule sets and any Events, swapping the Rule sets returns the same first-difference index, and two equal Rule sets return none.

9.11 THE Core test suite SHALL record every shrunk counterexample found as a fixed regression test.

9.12 THE Core tests SHALL use synthetic fixtures only, SHALL NOT read from `~/.kiro` or the network, and SHALL pass `npm run scan -- --all`.

### Requirement 10: Package boundary

**User story:** As an app developer, I want one public entry for Core, so that Autopsy and Wards stay independent products.

#### Acceptance Criteria

10.1 THE Core SHALL export the log contract types and validator, both adapters, the bundled samples and the function that loads a sample's text, the reducer and the chunk-merging function, the evaluator and `permissions.yaml` parser, the sanitizer, the divergence function and the compare report of 14.2 from `packages/core/src/index.ts`, together with the functions and types named in 10.5 to 10.9, and SHALL export nothing else.

10.2 THE Core SHALL import nothing from `apps/autopsy` or `apps/wards`.

10.3 THE Core SHALL define `test` and `build` scripts so that `npm test` and `npm run build` from the repository root run them.

10.4 THE Core SHALL run in a browser without Node-only APIs, so that both apps can bundle it for a static site with no network access at runtime.

10.5 THE Core SHALL export a function `lineAt(text, pointer)` that returns the full text of the source line that a source pointer names, using the line-splitting rules of the shared line reader (a leading byte order mark removed, lines ending at `\n`, one `\r` before the `\n` removed, the empty segment after a final newline not a line, numbering from 1 for the unit `line` and from 0 for `stream-index`), and that returns `null` WHEN the pointer names no line or is not a well-formed pointer. THE function SHALL NOT throw for any input.

10.6 THE Core SHALL export a function `detectFormat(text)` that returns `session-jsonl`, `acp-stream` or `unknown` from the content of the text alone, never from a file name: it SHALL examine at most the first 20 records that parse as JSON objects (ignoring blank, diagnostic and unparseable lines), SHALL return `session-jsonl` WHEN at least one has a `payload` object with a string `type` and none looks like an ACP record, `acp-stream` WHEN at least one has a string `type` of `runStarted`, `runFinished`, `runError` or `sessionUpdate` and none looks like a session record, and `unknown` otherwise. THE function SHALL NOT throw for any input.

10.7 THE Core SHALL export the `DisplayItem` type that the chunk-merging function returns.

10.8 THE Core SHALL export the `DeciderBasis` type, the union of the codes that say why an outcome's decider has its value, and the log contract SHALL use it as the type of `deciderBasis`.

10.9 THE Core SHALL export the rule identity functions `ruleKey` and `sameRuleSet`, the conformance profile information of 5.21, the checked-shape lookup of 5.22, the Rule formatter of 5.23, and the types that these and the parser and the evaluator use, so that an app can compare Rules, say which Kiro behaviour its Verdicts follow, and decide which Rules were checked in Kiro, without a list of its own.

10.10 THE Core SHALL export a function `formatRules` that satisfies 5.23.

10.11 THE Core SHALL export a function `loadLog(text, label, format?)` that reads a text into a log in one call, so that no app has its own format detection, adapter choice or fallback. It SHALL return the Events, the format it used (`session-jsonl` or `acp-stream`), whether it fell back, the rejected records, the warnings, the number of records read, the run status and the unsupported schema. WHEN `format` is `session-jsonl` or `acp-stream`, THE function SHALL use that adapter and report that it did not fall back. OTHERWISE it SHALL use the result of `detectFormat`, and WHEN that is `unknown` it SHALL read the text with the session JSONL adapter and report that it fell back. THE run status and the unsupported schema SHALL be those of the ACP adapter, and `null` for the session JSONL adapter, which has neither. THE result SHALL equal that of the chosen adapter on the same text and label, and THE function SHALL NOT throw for any input.

10.12 THE Core SHALL export `bundledSamples`, a read-only list of sample logs that both apps bundle, so that no app holds a copy. Each item SHALL be plain data with: `id`, `title`, `label` (the provenance, `synthetic` or `sanitized`), `format` (`session-jsonl` or `acp-stream`), `fileLabel` (the label to give `loadLog`), `text`, `kiroVersion` (the Kiro version whose log shape the text follows), `description` (one line), `workspaceRoot` (the root of the run, for a log that does not name one), `lazy` (`true` when the text is not in the list, see 10.17) and `moment` (the Event that the sample is about: its tool call id, its Source pointer and a one-line description).

10.13 THE list SHALL hold the Incident: a synthetic ACP stream, in the shape of `kiro-cli chat --no-interactive --output-format stream-json`, of a headless run in which the file tools were trusted. THE stream SHALL hold no permission request, because the writes ran with no prompt. The agent SHALL read `README.md`, edit `README.md`, read `.gitignore`, append `/.kiro/` to `.gitignore`, and then append a cache entry to `.gitignore`, each call with a result that has `success` true. THE Incident's moment SHALL be the call that appends `/.kiro/`. THE text SHALL load with no rejected record and no warning, pass the validator, end with a finished run, and hold no path outside its workspace root and no value that the scan reports.

10.14 THE list SHALL hold one real sample: a Kiro IDE session of the sub-agent that ran task 45 of this spec, that is, Kiro building this repository's approval-log adapter, after the sanitizer and a person's reading of the output (7.10). Its `id` SHALL be `real-t45-approval-log`, its `label` `sanitized` (the word that the fixtures manifest already uses for a real file after the sanitizer), its `format` `session-jsonl`, and its `kiroVersion` the Kiro IDE version of the run. THE `description` SHALL begin with the provenance, in these words: "sanitized from a real Kiro IDE session: Kiro building this repository's approval-log adapter". THE sample SHALL NOT be described or labelled as synthetic anywhere.

10.15 THE file of the sample SHALL be in `fixtures/sanitized/`, with a manifest entry of kind `sanitized` that holds the version of the sanitizer, its report, the reviewer's note and the `sha256` of the file. THE file in the repository SHALL be byte-identical to the file that the person approved, and a test SHALL compute its sha256 and compare it with the manifest entry and with the value of the approval. THE text that the sample carries SHALL equal the bytes of that file, and a test SHALL check it, so that the module that carries the text cannot drift from the approved file.

10.16 THE sample's `moment` SHALL name the `tool_call` Event of the agent's `fs_write` of `packages/core/src/adapters/approval-log.ts` (tool call id `toolu_bdrk_013bdZ7cW9xFFJUYGxk15twA`), with its Source pointer in the text (line 43). THE log SHALL hold exactly one `hook_run` Event from a contextual hook, and it SHALL follow that call: the Event after the call's `tool_result` (line 44) is the hook record (line 45), 48 ms after the call. THE text SHALL load with no rejected record and no warning, pass the validator, and produce nothing that the repository scan reports.

10.17 THE text of a real sample is large (more than 300 KB), so it SHALL NOT be in `bundledSamples` or in the module that the public entry loads first. An item with `lazy` `true` SHALL have `text` equal to the empty string, and THE Core SHALL export `loadSampleText(sample)`, which returns a promise of the text: the `text` of the item when `lazy` is `false`, and otherwise the text that it loads with a dynamic `import()` of a module of Core (not `fetch`, not a file read), so that an app served with `connect-src 'none'` and `script-src 'self'` can load it from its own origin. THE function SHALL return the same string for the same item every time and SHALL reject for an item that is not in `bundledSamples`. THE module that holds the text SHALL contain one string constant and no code, and the purity guard (10.4) SHALL treat that folder as data, not code.

### Requirement 11: Scan coverage for paths seen in real sessions

**User story:** As a maintainer, I want the repository scan to catch the path shapes that real sessions contain, so that a leak is caught before commit even when the sanitizer is not used.

#### Acceptance Criteria

11.1 THE scan script SHALL fail on absolute paths under a mounted-volume prefix (`/Volumes/<name>/`) and SHALL print only the file, the line and the rule name.

11.2 THE scan script SHALL fail on Windows home paths whose backslashes are JSON-escaped (two backslashes per separator), as well as on those with single backslashes.

11.3 WHEN the name segment of a path is a placeholder (starts with `<`, `$`, `{` or `*`), THE scan script SHALL NOT flag the path.

11.4 THE scan script SHALL keep every existing detection unchanged, and the repository SHALL still pass `npm run scan -- --all` after the change.

11.5 THE scan script SHALL have a fixed test case for each of 11.1, 11.2 and 11.3, and each test SHALL build its forbidden sample at run time from fragments, so that no test file contains a literal that the scan flags.

### Requirement 12: Adapter extension and the hooks of the repository

**User story:** As a maintainer, I want a new log format to need one adapter module and no change to the reducer, the evaluator or the apps, so that Core is a skeleton for formats other than Kiro's, and I want the repository's hooks to do the routine work of adding one.

#### Acceptance Criteria

12.1 THE Core SHALL hold the properties that every adapter must meet in one shared adapter contract, `packages/core/test/support/adapterContract.ts`, which takes an adapter's parse function, the label it uses, a set of valid texts and a text generator, and SHALL check, for each adapter: (a) every Event passes `validateEvents`, every unreadable record is reported as rejected, and the adapter never throws, for valid, truncated and garbage text; (b) parsing the same text twice gives deeply equal results, and `createTimeline` and a move to every cursor do not throw; (c) for every Event, `JSON.parse(lineAt(text, event.source))` equals `event.raw`, and for every rejected record `lineAt(text, r.source)` gives the line that its excerpt was cut from; (d) the Events carry the origin of the adapter and no other.

12.2 THE two existing adapters SHALL have a contract test that calls the shared adapter contract.

12.3 THE repository SHALL have a Kiro hook in the v1 format, `.kiro/hooks/new-adapter-contract.json`, that fires when the agent creates a file under `packages/core/src/adapters/` (trigger `PostFileCreate`), and that asks the agent, WHEN the file is a new adapter module (not a helper, not one of the existing adapters, not a test, and with no contract test yet), to create that adapter's contract test from the shared adapter contract, to add a synthetic fixture with its manifest entry, and to register the adapter with `detectFormat` and `loadLog`. WHEN the file is not a new adapter module, the hook SHALL ask the agent to do nothing.

12.4 THE hook SHALL use a trigger that the current Kiro documentation lists for agent-created files (File Create), SHALL NOT use a manual trigger, and SHALL NOT be a legacy `.kiro.hook` file.

12.5 THE repository SHALL keep the secret and path scan hook (`.kiro/hooks/scan-on-stop.json`) and the pre-commit scan unchanged, and the design SHALL say which hooks exist and what each does.

12.6 WHEN an adapter is registered, `detectFormat` SHALL return its format only from the content of the text, SHALL keep every existing result for session and ACP texts, and SHALL return `unknown` for a text that has the shape of two formats. `loadLog` SHALL use the registered adapter for that format and SHALL keep 10.11 for the others. 10.6 and 10.11 are read as extended by this criterion.

### Requirement 13: Approval log adapter

**User story:** As a developer of a review workflow that is not Kiro, I want Autopsy to replay my approval log and Wards to test rules against its requests, so that I can see that the same skeleton serves another source.

#### Acceptance Criteria

13.1 THE Core SHALL read an approval log: JSONL, one record per line, each record an object with a string `type` of `submitted`, `review_requested` or `decided`, a string `itemId`, and a string `at` (a UTC timestamp in the format of 4.3). A `submitted` record SHALL have `requestedBy`, `action` and `target`, and MAY have `summary`. A `review_requested` record SHALL have `reviewer`. A `decided` record SHALL have `reviewer` and `decision` (`approve`, `reject` or `no_answer`), and MAY have `note`. Records of one item share the `itemId` and MAY be interleaved with those of other items.

13.2 THE adapter SHALL produce a `tool_call` Event from a `submitted` record (the requested action, with the `target` as the argument), a `permission_request` Event of interaction `tool_approval` from a `review_requested` record, linked to the `tool_call` of the same `itemId`, and a `permission_outcome` Event from a `decided` record, linked to that request. Each record SHALL produce one Event, so every Event has its own source line.

13.3 THE adapter SHALL record who decided: `approve` and `reject` give decision `accept` and `reject` with decider `user` and a basis code that says the log names a reviewer; `no_answer` gives decision `unknown` with decider `unknown` and a basis code that says the log records no answer. A review request with no `decided` record SHALL stay unresolved, and the adapter SHALL NOT add a warning for it.

13.4 THE adapter SHALL give each Event the origin `approval-log`, the source pointer unit `line`, and a time from `at` by the rules of 4.3.

13.5 THE adapter SHALL reject, with the shared classes and the 200-character excerpt, a line that is not JSON, not an object, of an unknown `type`, or with a field of the wrong type, and SHALL keep every other line. A `decided` or `review_requested` record whose `itemId` has no `submitted` record before it SHALL be kept with no link and a warning. THE adapter SHALL NOT throw for any text.

13.6 THE Core SHALL detect the format `approval-log` from content (12.6): a record is approval-log-shaped WHEN it has no `payload`, a string `type` of the three values, and a string `itemId`.

13.7 WHEN the action of a `submitted` record is `read` or `write`, THE Core SHALL give the tool call the capability `fs_read` or `fs_write` and the `target` as its path, so that Wards can build a Request from it. Any other action SHALL give a `cannot-assess` Verdict with the code `unknown-tool`. THE mapping SHALL be declared by the adapter and SHALL be reported as declared, not as observed in Kiro (5.21), because the rule semantics of Kiro are applied to a log that Kiro did not write.

13.8 THE fixtures of the adapter SHALL be synthetic: invented items, reviewers and targets under a placeholder root, and no value that the scan reports.

### Requirement 14: Compare tool

**User story:** As a developer who proposes a change to a `permissions.yaml`, I want to check it against a recorded run from a terminal or a pull request, so that I see which requests would change before I trust the rule, without opening Wards.

#### Acceptance Criteria

14.1 THE repository SHALL hold `packages/core/tools/compare.mjs`, a command-line tool in the style of `tools/sanitize-file.mjs`: it imports the built package (`dist/index.js`), makes no network call, has no default path, and is not exported. It SHALL be called as `node packages/core/tools/compare.mjs <log> --a <rules-a.yaml> [--b <rules-b.yaml>] [--headless] [--root <workspace root>] [--json]`, or with `--sample <id>` in place of `<log>` (14.7). `--a` is required. Each option SHALL be given at most once. A root script `compare` in the repository's `package.json` SHALL run it, so that `npm run compare -- <arguments>` is the same call.

14.2 THE Core SHALL export `compareRun(input)`, a pure function that builds the report that the tool prints, and SHALL export `requestWords` and `verdictWords` (14.3). The input is a rule set A, an optional rule set B, the Events of a log, a Mode and an optional workspace root (absent: the log's root; `null`: none; a text: that root, as in 7.6). THE report SHALL be plain data and SHALL hold, for each recorded request in log order: its number (from 1), its request words, the Verdict of A and, when B is given, the Verdict of B (the Verdicts of `evaluate`, so a row has no verdict that `evaluate` would not give), what the log recorded about the request (14.4), whether the row is comparable and whether it differs (the flags of 8.2 and 8.3), and the marker of 14.5. THE report SHALL be built with `diverge`, so that its rows, its first difference and its counts are those of Requirement 8. WHEN B is absent, the report SHALL hold no verdict of B and SHALL NOT call a row different.

14.3 THE request words of a row SHALL name the verb and the path or command of the request, in plain text and never as markup: `read <path>` for `fs_read`, `write to <path>` for `fs_write`, `run <command>` for `shell`, `<capability> call on <path>` or `<capability> call` for another capability, and `read from an unknown path`, `write to an unknown path` or `run a shell command` when the request has none. A path under the workspace root of the request SHALL be written relative to it (`README.md`, not an absolute path); any other path SHALL be written as the log has it. A row with no request SHALL say `<tool> call (no request could be built: <reason>)`. THE verdict words SHALL be the effect (`allow`, `ask`, `deny`, `evaluate`, `unanswered`, `refused-file`) or `cannot assess (<code>)`. These words are product-neutral so that Wards can adopt them (design 16.3).

14.4 THE report SHALL say, for each request, what the log recorded as a statement about the log and never as a Verdict: a permission request linked to the call and its outcome with the decider (`recorded: accepted by user`, `rejected by user`, `answered by policy`, `decider not shown in the log`, `asked, no answer in the log`), or, with no permission request, `recorded: no permission request in the log; the call ran` or `...; the call failed` or `...` with nothing more when the result is unknown. It SHALL NOT read the recorded outcome to build a Verdict (8.8).

14.5 THE report SHALL mark the divergence point: the row of the first difference between A and B (reason `differ`), and, in headless mode, the first row where either side is `unanswered` when that row comes before the first difference (reason `unanswered`: the call does not run, because nobody could answer). A `cannot-assess` row SHALL NOT be a point on its own. WHEN B is absent there SHALL be no point. THE report SHALL give the summary that Wards shows over the rows up to and including the point (all rows when there is none): `compared C, differing D, not comparable M`, a headline (`A vs B over N recorded requests: no difference.`, or `A vs B over the first K of N recorded requests; later rows are not counted. They differ at request R.` or `The call at request R does not run, because nobody could answer.`), the not comparable rows counted by reason, and `No recorded requests in this session.` for a log with none. WHEN B is absent the headline SHALL be `A over N recorded requests.` and the detail `compared C, not comparable M`. The report SHALL also say, for each rule set, whether the file had invalid rules or unmodelled content (5.13, 5.20), because the Verdicts are then incomplete.

14.6 THE tool SHALL print a plain-text table with one line per request: the number, the request words, the Verdict of A, the Verdict of B (when given) or what the log recorded (when B is absent), and the marker of the point; then the summary lines, and a line for each rule set that is incomplete (14.5). WITH `--json` it SHALL print the report of 14.2 as one JSON document and nothing else. THE text and the JSON SHALL hold the same rows, Verdicts, point and counts. Text shown in the table SHALL have no control characters (a path from a log is untrusted).

14.7 THE tool SHALL read the log with `loadLog`, so that the content decides the format (10.11), and SHALL print a line saying so when the log fell back to the session JSONL reader or has rejected records, as counts only. WITH `--sample <id>` it SHALL read the bundled sample of that id (through `loadSampleText` for a lazy item) and use the sample's workspace root unless `--root` is given. A `<log>` and a `--sample` together, neither, or an unknown id SHALL be a usage error (14.8). WHEN no root is known, the table SHALL say so in one line, because an absolute path then cannot be placed in the workspace (`no-workspace-root`).

14.8 THE exit codes SHALL be: 0 when there is no difference (or no B); 3 when A and B differ (the report has a first difference); 1 when a file cannot be read, is too large, or a rule file is refused or cannot be parsed; 2 for a usage error (a missing or repeated option, an unknown option, a value that is missing, `<log>` and `--sample` together). A usage error SHALL print the usage line only.

14.9 WHEN a rule file is one that Kiro refuses (5.25), or that the parser cannot read (an oversize text, a text that is not a string), THE tool SHALL exit 1 and SHALL print the name of the rule set (`A` or `B`) and Kiro's own refusal reason in the words that the evaluator gives for `refused-file`: Core SHALL export `refusalReason(ruleSet)`, which returns that reason for a refused rule set and `null` otherwise, and the evaluator's Verdict SHALL be worded by the same code. A file that parses with invalid rules or unmodelled content but is not refused SHALL be compared, with the notice of 14.5.

14.10 THE tool SHALL print only what was asked for: the table and the summary, the refusal reason of 14.9, counts, and the usage line. It SHALL NOT print the text of a raw record, a tool output, a rule file's text, a path of an argument or a value of the environment. Its messages for a file that cannot be read SHALL name the role (`the log`, `rule set A`, `rule set B`) and not the path.

14.11 THE tests SHALL cover, with fixtures that are synthetic: the Incident with the bundled rules A and B printing the divergence at request 2 and exiting 3; headless mode turning the asks into `unanswered`; invalid YAML exiting 1 with the refusal reason; each exit code; the options being strict; `--json` equal to the report of `compareRun`; and a property test that the verdicts that the tool prints equal those of `evaluate` for generated rule sets on the Incident (9.1, 9.6).

### Requirement 15: Rule reviewer agent

**User story:** As a developer who asks Kiro to review a change to a `permissions.yaml`, I want an agent that runs the compare tool and explains what would change, so that I get the check in a chat as I would in a terminal, and the agent cannot change anything.

#### Acceptance Criteria

15.1 THE repository SHALL hold `.kiro/agents/rule-reviewer.md`, a Kiro custom agent in the Markdown format of Kiro's agent configuration reference: YAML front matter with `name` (`rule-reviewer`), `description`, `tools`, `permissions` and `resources`, and a body that is the system prompt (the prompt of the agent in that format). Nothing else SHALL be in `.kiro/agents/`, because Kiro reads each file there as an agent.

15.2 THE system prompt SHALL tell the agent to do this: WHEN a developer proposes a change to a `permissions.yaml`, run the compare tool (`npm run compare` or `node packages/core/tools/compare.mjs`) on a recorded log, which is a bundled sample (`--sample`) or a file the developer names, with the current rules as A and the proposed rules as B, in both modes when the run is headless-shaped or the developer does not say; explain request by request what would change; say whether anything routine would now be interrupted (an `allow` or `evaluate` that becomes `ask`, `deny` or `unanswered`) or anything hazardous would now be allowed (an `ask`, `deny` or `unanswered` that becomes `allow`); and propose the smallest edit to the rule text. THE prompt SHALL say that the agent never edits a file and that it gives the edit as text in the reply, that `cannot assess` rows are not verdicts and are reported as such (including every shell command: shell is a later requirement, 6.1), and that it never states a Kiro behaviour that the compare output or the conformance notes do not show.

15.3 THE `tools` field SHALL be exactly the read and shell tools (`read` and `shell`, as the configuration reference names them). It SHALL NOT include `write`, `web`, a subagent or an MCP selector.

15.4 THE `permissions` field SHALL use the syntax of `permissions.yaml` (5.14) and SHALL: allow `fs_read` inside the workspace (`./**`, the pattern of Kiro's `read-workspace` preset) and deny `fs_read` of `.env` files and key files (`data-safety.md`); allow `shell` for the command lines `node packages/core/tools/compare.mjs *` and `npm run compare *`; deny `shell` for every other command line (a `deny` rule with the two command lines in `exclude`); deny `fs_write` for every path; and deny `web_fetch`, `web_search`, `mcp` and `subagent`.

15.5 THE `resources` field SHALL list the replay-core steering that the agent needs (`product.md`, which states the effect precedence and the meaning of `unanswered`, and `data-safety.md`) and the conformance notes (`packages/core/conformance/NOTES.md`, a short file written for this agent from design 8 and the open points of the requirements), with no file over the limits of the configuration reference.

15.6 A core test SHALL read the front matter of the agent file, check its fields (15.1, 15.3, 15.5), take its `permissions` rules and evaluate them with `parsePermissions` and `evaluate` against a synthetic request list: a read in the workspace, a read of an `.env` file, a write in the workspace, a write to the agent file itself, the compare command, another shell command, a web fetch and an MCP call. WHERE the evaluator can decide (`fs_read` and `fs_write` inside the workspace) the test SHALL check the Verdict (a read is `allow`, a read of an `.env` file and every write are `deny`, in both modes). WHERE it cannot (every `shell` request is `cannot-assess` with `shell-deferred`, 6.1; `web_fetch` and `mcp` are `unsupported-capability`) the test SHALL check that the Verdict says so, and SHALL list the request as `Kiro decides at run time`, with the rule text that Kiro will read. The test SHALL NOT decide a shell command by a matcher of its own.

15.7 THE agent file SHALL hold no absolute path, e-mail address, key or account id, and SHALL pass `npm run scan -- --all`.

## Open points (status after design review)

Resolved on review:

- **Not comparable rows (8.3).** Accepted as written: a `cannot-assess` row is not counted as a difference.
- **Headless attribution (3.11).** Resolved: the decider is `unknown` for the ACP stream unless the Conformance table records a distinctive shape for an explicit `deny` by a rule in headless mode. A cancelled request is its own shape (3.16) and has the decider `unknown`.
- **YAML parser (5.14).** Resolved: the `yaml` package, pinned to 2.9.1 (ISC licence), recorded as an exception in `tech.md`.

Settled by the recordings of 2026-11-23 (tasks 32 to 40; the rows are in `packages/core/conformance/table.json`, the status of each decision in design 8.6): P1 no matching rule (5.10), P2 scopes (5.5), P3 path and glob semantics (5.3, 5.15), P4 tool table rows (5.17), P5 `evaluate` in headless mode (5.6, 5.7), P6 the headless denial shape and the cancelled request (3.11, 3.16), P7 the `permissions.yaml` layout (5.14), P8 rejected rules (5.13).

Still open, and said in the verdicts' reasons or in `ConformanceInfo.pending` and `unverifiedFeatures`:

- Every probe was headless. The interactive mode is the same rules with `ask` asked, not recorded.
- Pattern features that no row covers (a backslash escape, a leading `/`, `~`, an empty segment, a `..` segment), and matching a pattern against a path outside the workspace (`conformance-pending`).
- The session scope, and the scopes that only the documentation names.
- The YAML version, and the rule and file defects that were not probed (task 33).
- `evaluate` in the IDE, and an `evaluate` rule next to another rule in headless mode (assumed skipped).
- The capability of `grep_search`, `remote_web_search` and `web_fetch`, the IDE `read_file` argument key, and the four spec tools.
- A recorded `runError` (3.7): no probe produced one.
