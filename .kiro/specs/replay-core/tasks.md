# Tasks: replay-core

Numbers like 4.8 are requirement criteria in `requirements.md`. Sections like "design 5.5" are in `design.md`. Property names like P-4 are the properties in design 11.2.

## Rules that apply to every task

1. **Gate.** When a task is finished, `npm test` and `npm run scan -- --all` both pass from the repository root. A task that cannot meet this is not finished.
2. **Tests end every task.** Each task lists its tests. Where `testing.md` requires a property-based test for a core invariant, the task lists it and the test is written in the same task, not later.
3. **Citations.** Test titles start with the requirement ids they check, in brackets, for example `[4.8] replaying twice gives equal state`. Property tests also start with their id: `P-1 [4.7, 4.8, 9.2] ...`. Task 31 checks this.
4. **Synthetic data only.** Fixtures are hand-written and listed in `packages/core/fixtures/manifest.json` (task 7 creates it). No file from outside the repository is read or copied. Real sessions enter only through the sanitizer, run by the maintainer (task 28).
5. **No forbidden literals in tests.** Tests that need a secret-shaped or path-shaped sample build it at run time from fragments, so `npm run scan -- --all` stays clean.
6. **Public entry.** A task adds an export to `packages/core/src/index.ts` only when it says so. Anything else stays private (structure.md).
7. **Purity.** The purity guard from task 1 stays green. `src/` has no clock, randomness, I/O, `localeCompare` or Node-only API.
8. **Shrunk counterexamples.** When a property fails, the shrunk input is added as a fixed test in `packages/core/test/regressions/` in the same task (9.11).
9. **No commits.** The maintainer reviews and commits. One task is a natural commit unit; cite its requirement numbers in the message.
10. **Tasks filled from the table.** Part I turns profile fields into cited values. A task of Part I starts only from rows of `conformance/table.json`; do not fill its values from memory or from the sample files. The probes of 2026-11-23 unblocked them, except for the parts that each task names as open.

## Order at a glance

Tasks 29a to 29c were added after the first approval (the Autopsy spec needs `lineAt`, `detectFormat` and `DeciderBasis` from core). They use letters so that no existing task number changes.

| Part | Tasks | Result |
|---|---|---|
| A. Setup | 1, 2 | core workspace, scan covers `/Volumes/<name>/` and JSON-escaped Windows paths |
| B. Contract | 3, 4, 5 | event types, validator, test support |
| C. Adapters | 6 to 11 | `parseSessionJsonl`, `parseAcpStream` |
| D. Reducer | 12 to 15 | timeline, trail, determinism, chunk merging |
| E. Permissions | 16 to 22 | rule identity, glob engine, YAML parser, evaluator on a synthetic profile, tool table, conformance harness |
| F. Divergence | 23 | `diverge` |
| G. Sanitizer | 24 to 28 | `sanitize` and the maintainer CLI |
| H. Close-out | 29, 29a to 29c, 30, 31 | end-to-end, public entry, traceability |
| I. Filled from the table | 32 to 40 | P1 to P8 and the final switch-over |
| K. Skeleton extension | 44, 45 | shared adapter contract, approval-log adapter (task 45 runs in the IDE) |
| P. Compare tool and agent | 50, 51, 52 | `compareRun` in core, `tools/compare.mjs` and `npm run compare`, the `rule-reviewer` agent and its dogfood test |

Until Part I is done, the public `evaluate` and `diverge` return `cannot-assess` with `conformance-pending` for `fs_read` and `fs_write`. That is intended (design 7.4 step 5, 8.3). Their logic is fully tested earlier on a synthetic profile that is labelled as not Kiro's.

## Part A. Setup

- [x] 1. Scaffold the `packages/core` workspace
  - Create `packages/core` with `package.json` (name `@spectertrace/core`, `"type": "module"`, `exports` pointing at `dist`, scripts `build` = `tsc -p tsconfig.json`, `test` = `npm run build && tsc -p tsconfig.test.json --noEmit && vitest run`), `tsconfig.json` (strict, `lib: ["ES2022"]`, `types: []`, `moduleResolution: NodeNext`), `tsconfig.test.json` (adds Node types), `vitest.config.ts`.
  - Install dev dependencies in the workspace: `typescript`, `vitest`, `fast-check`, `@types/node`. Core has no runtime dependency yet.
  - Add `src/index.ts` (empty export) and the folder layout from design 3.1 only where files exist (no empty placeholder folders except `test/regressions/`).
  - Add a vitest setup file: fast-check default 100 runs, `FC_RUNS` env override, seed printed on failure.
  - Add the purity guard test (design 11.4) and a boundary test that checks `packages/core` imports nothing from `apps/`.
  - This task also fixes today's failure: root `npm test` reports "No workspaces found".
  - _Requirements: 10.2, 10.3, 10.4, 9.11 (regressions folder), 9.12_
  - Tests: public entry imports; a trivial fast-check property runs with the configured seed; purity guard passes on `src/` and fails on a temporary string fixture that contains `Date.now` (tested on a string, not on a file in `src/`); boundary test passes. Gate: root `npm test`, `npm run build` and the scan are green.

- [x] 2. Make the scan catch `/Volumes/<name>/` paths and JSON-escaped Windows home paths
  - In `scripts/scan.mjs` add rule `mounted-volume-path` (absolute path under `/Volumes/<name>/`) and widen `home-path-windows` to accept one or two backslashes per separator. Keep the placeholder exemption for names that start with `<`, `$`, `{` or `*`. Keep output as file, line and rule name only.
  - Add `scripts/scan.test.mjs` using `node:test` (built into Node 22 and later, so the script stays dependency-free). Each test writes a temporary file built from fragments and runs `node scripts/scan.mjs <file>`.
  - Change the root `test` script to `npm run test --workspaces --if-present && node --test scripts/*.test.mjs`. Check that the glob works in the npm shell.
  - Add `/Volumes/<name>/` to the "Never commit" list in `.kiro/steering/data-safety.md`.
  - Before changing the rules, confirm no tracked or untracked file in the repository matches them (checked once already: none do). After the change, `npm run scan -- --all` must stay clean.
  - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5_
  - Tests (fixed cases): `[11.1]` a mounted-volume path is flagged; `[11.2]` an escaped-backslash Windows path is flagged, and the single-backslash form still is; `[11.3]` `/Volumes/<name>/`, `C:\Users\$USER\` and `/Volumes/*/` are not flagged; `[11.4]` one case per existing rule (macOS home, Linux home, email, noreply email allowed, AWS key id, GitHub token, `sk-` key, private key block, high-entropy secret, account id); the printed output never contains the sample value; `--all` on the repository exits 0.

## Part B. Log contract

- [x] 3. Contract types and strict timestamps
  - Add `contract/json.ts` (`JsonValue`, `JsonObject`), `source.ts` (`SourcePointer`), `time.ts` (`Time`, `parseIsoTimestamp`) and `event.ts` (`Event` and its kind-specific data types, design 4.1). Export the types from `index.ts`.
  - `parseIsoTimestamp` accepts only `YYYY-MM-DDTHH:MM:SS[.fraction]Z`, checks ranges with `Date.UTC`, and never uses `Date.parse`. Anything else is `{ known: false }`.
  - _Requirements: 1.1, 1.2, 1.3, 1.5, 1.6, 1.10_
  - Tests: unit tests for valid timestamps, leap day, month 13, hour 24, missing `Z`, offsets, fractions of 1 to 9 digits, empty string. `[1.5]` property: for any string, `parseIsoTimestamp` does not throw and returns `known: false` unless the string matches the strict shape. Property: for generated valid timestamps, `epochMs` equals an independent computation from the generated parts. Type tests (`expectTypeOf`) for the actor and kind sets.

- [x] 4. Log contract validator
  - Add `contract/validate.ts` with `validateEvents(events: readonly unknown[]): Violation[]` as in design 4.4: shape, enum sets, `order` unique and increasing, source positions, finite times, link targets of the right kind, JSON purity, depth cap 64 with an iterative walk. Export `validateEvents` and `Violation`.
  - _Requirements: 1.2, 1.3, 1.4, 1.7, 1.9, 1.10, 9.4_
  - Tests: one unit test per violation code with the order and field name checked. `[1.9]` property: `validateEvents` never throws for any input from `fc.anything()` (including arrays of arbitrary values) and always returns an array. A cyclic object and a 10000-level nested object return violations and do not hang. `unknown` actor accepted for `unrecognized` events only (1.2).

- [x] 5. Test support: freezing, JSON arbitraries, event builders and event arbitraries
  - Add `test/support/deepFreeze.ts`, `builders.ts` (event builders that assign `order` and `source` and link permission pairs), `arbitraries.ts` (`arbJson`, `arbJsonObject` with keys such as `__proto__` and `constructor`, `arbEvent`, `arbEventLog`, `arbAction` including `NaN`, `Infinity`, negative, huge and non-existent orders). Private to tests.
  - _Requirements: 1.4, 1.7, 1.10, 9.2, 9.3 (generators for later tasks)_
  - Tests: `[1.4, 1.7]` property: every `arbEventLog` passes `validateEvents`. `[1.10]` property: `JSON.parse(JSON.stringify(e))` deep-equals `e` for every generated event (P-11 at the type level). `deepFreeze` makes mutation throw in strict mode. Builders produce one event of every kind.

## Part C. Adapters

- [x] 6. Shared line reader
  - Add `adapters/lines.ts`: BOM removal, `\n` and `\r\n` handling, physical line numbering (blank lines count), classification into blank, too long (over 4 MiB), invalid JSON, truncated final line, not an object, too deep (iterative check), diagnostic (bracketed log level, ACP option), or a parsed object. Result types `Rejected`, `Warning`, `recordsRead`. Export the result types only.
  - _Requirements: 2.8, 2.9, 2.11, 3.9, 3.12, 3.14_
  - Tests: unit tests for each class, final line with and without newline, CRLF, BOM, whitespace-only line, a line of 100000 `[`, lone surrogates, NUL. `[2.8, 3.9]` property P-4 (reader level): for any text, every physical line is classified exactly once, so `parsed + rejected === recordsRead`, and positions are strictly increasing. `[2.9, 3.12]` property: no input makes the reader throw.

- [x] 7. Session JSONL: front end and record mapping (no linking yet)
  - Add `adapters/normalize.ts` and `map.ts` (`NormalizedRecord`, the mapping table keyed by record type) and `adapters/session-jsonl.ts` with an internal `mapSessionLines`. Map `user`, `assistant` (channel from `operationType`), `tool_call`, `tool_result`, `usage_summary`, `turn_start`, `turn_end`, `session_start`, `session_metadata`. Map `pending_interaction` and `interaction_resolved` to unlinked request and outcome events. Everything else (`session_event`, `sub_agent_*`, `agent_note`, unknown) becomes `unrecognized` with the raw record kept. Strict `payload.type` envelope check. Source pointers use the caller's label and the 1-based line number.
  - Create `fixtures/manifest.json` (each file: kind `synthetic` or `sanitized`, one-line description) and `fixtures/synthetic/session-basic.jsonl`, written by hand with invented values and the field names catalogued in design 2.1.
  - _Requirements: 1.4, 1.5, 1.6, 1.7, 2.1, 2.2, 2.7, 2.10, 2.12_
  - Tests: golden mapping test per record type. `[2.7]` an unknown type keeps its raw record and pointer. `[2.10]` pointers are 1-based lines with the given label. `[1.5]` a record without a timestamp has `time.known = false`. P-3 for the session adapter: for any generated text (`arbSessionText`, with corrupted, truncated and blank lines), no throw and `validateEvents` is empty. P-4: events plus rejected equals `recordsRead`, with disjoint positions. P-11: round trip of every event. A manifest test checks every fixture file is listed.

- [x] 8. Session JSONL: linking, decider and `parseSessionJsonl`
  - Add `adapters/link.ts` (pure post-pass, design 5.5): request to tool call by `toolCallId`, then by `modelToolUseId`, in either file order; no link and no warning for user questions, turn approvals and other interactions; outcome to request by `askId`, then `(toolCallId, consentRound)`, then `toolCallId`, one outcome per request; unresolved requests marked; unmatched outcomes warned; decision and option kind from the paired request's options; decider `user` with basis `ide-option-selected` for a selected option or an answered question, otherwise `unknown`.
  - Wire `parseSessionJsonl(text, label)` and export it, with `ParseResult`, `Rejected` and `Warning`. Add `fixtures/synthetic/session-approvals.jsonl` covering: request before its tool call, request after it, a `run_command_`-prefixed id linked by `modelToolUseId`, an unresolved request, an unmatched outcome, a user question, a turn approval, an always-accept option.
  - _Requirements: 1.8, 1.11, 2.3, 2.4, 2.5, 2.6, 2.13, 2.14_
  - Tests: golden link cases from the fixture, including the warnings and their source pointers. P-3 on `arbApprovalSession` (generated pairs in shuffled order): validator empty. Property: linking is independent of whether the request comes before or after the tool call. Property: `link` does not mutate its input (frozen), keeps event count and order, is idempotent (`link(link(x))` equals `link(x)`), and pairs each request with at most one outcome and the reverse. `[1.11]` property: decider is never `user` or `policy` unless the basis code is set.

- [x] 9. ACP stream: run envelope, status and unsupported schema
  - Add `adapters/acp-stream.ts` front end for `runStarted`, `runFinished`, `runError` and unknown top-level types; the run status (`finished`, `error`, `incomplete`); the unsupported-schema path that rejects the run's updates and names the schema found; diagnostic lines rejected with class `diagnostic`. Stream-index pointers (0-based). `sessionUpdate` records are accepted here but mapped in task 10 (until then they become `unrecognized`).
  - The real shape of `runError` has not been observed. The adapter takes an error message only from documented keys and keeps the whole record in `raw`. The fixture for it is marked as an assumed shape in the manifest. Task 39 revisits it.
  - Add `fixtures/synthetic/acp-run-finished.jsonl`, `acp-run-error.jsonl`, `acp-incomplete.jsonl`, `acp-other-schema.jsonl`, `acp-diagnostics.jsonl`.
  - _Requirements: 3.1, 3.2, 3.3, 3.6, 3.7, 3.8, 3.9, 3.10, 3.12, 3.14_
  - Tests: one golden test per fixture (status, boundary events, rejection list, `unsupportedSchema.found`). `[3.8]` property: truncating a finished stream at any line gives `incomplete` or `finished`, never throws, and keeps all earlier events. P-3 and P-4 for the ACP adapter over `arbAcpText`.

- [x] 10. ACP stream: `sessionUpdate` mapping
  - Map `agent_message_chunk` and `agent_thought_chunk` to partial `message` events; `tool_call` and in-progress `tool_call_update` to `tool_call` (start or progress; the title becomes the tool name with source `acp-title`; `rawInput` becomes the arguments); `completed` and `failed` updates to `tool_result`; `session_info_update` re-labelled by `_meta.kiro.kind` into the shared mapper (permission request, outcome, hook run, turn start and end, usage kinds); everything else `unrecognized` with `recordType` such as `session_info_update/focus_update`. Add `fixtures/synthetic/acp-tools.jsonl` (chunks, a tool call with partial then full `rawInput`, a failed call) and `acp-approvals.jsonl` (a request, an outcome, a hook run).
  - _Requirements: 1.6, 3.4, 3.5, 3.13, 3.15_
  - Tests: golden mapping per update type. `[3.13]` differential test: one logical approval written in the IDE shape and in the ACP `session_info_update` shape gives equal event data (apart from pointer and origin). `[3.5]` an unknown update type is `unrecognized` with its record. `[3.15]` the title is the tool name and `nameSource` is `acp-title`. P-3, P-4 and P-11 over `arbAcpText` now including all update types.

- [x] 11. ACP stream: linking, decider and `parseAcpStream`
  - Run the shared `link` pass on ACP events. Set every outcome's decider to `unknown` with basis `acp-no-decider-field`. Export `parseAcpStream(text, label)` with `AcpParseResult`.
  - _Requirements: 1.8, 1.11, 3.1, 3.11_
  - Tests: golden link test on `acp-approvals.jsonl`. `[3.11]` property: for any generated stream, no outcome has decider `policy` or `user`. P-3, P-4 and P-11 re-run over the complete adapter. `[3.1]` run status test for each fixture through the public function.

## Part D. Reducer

- [x] 12. Timeline state, cursor and selection
  - Add `reducer/timeline.ts`: `createTimeline`, `reduceTimeline` with `moveCursor`, `step` and `select` (design 6.1). Clamp with `Math.trunc`; `NaN` returns the same state object; selecting a missing order returns the same state object; moving the cursor never changes the selection. `createTimeline` throws a `TypeError` naming the first violation if the events are invalid. Export `createTimeline`, `reduceTimeline` and the state and action types.
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.6, 4.7_
  - Tests: unit tests for the initial state (cursor 0, or -1 when empty), clamping at both ends, `NaN`, `Infinity`, non-integer, select existing and missing, invalid events rejected. `[4.1]` property: for any log and any action list, the cursor is always within range and inputs (deep-frozen) are not mutated. `[4.6]` property: selecting a missing order returns the identical state object.

- [x] 13. Decision trail
  - Add `reducer/trail.ts`: `trailAll` computed once at creation, `trailAt` per cursor (design 6.2). Each entry holds the request, the outcome (null while pending at the cursor), the gated tool call, the decision (or `pending`) and the decider. Outcomes without a request get their own entry.
  - _Requirements: 4.2, 4.5_
  - Tests: trail at every cursor of `session-approvals` and `acp-approvals` fixtures against hand-written expected trails (including a request that is still pending at the cursor). `[4.5]` property: for any valid log and any cursor, the trail contains exactly the requests (and outcomes) with order at or below the cursor, in order. Property: as the cursor moves forward, entries only get added or change from `pending` to resolved, never removed.

- [x] 14. Determinism and composition properties
  - Add the cross-cutting reducer properties on top of tasks 12 and 13. No new source code is expected; a failure here is a bug in tasks 12 or 13 and is fixed there.
  - _Requirements: 4.7, 4.8, 4.9, 9.2, 9.3_
  - Tests: `P-1 [4.7, 4.8, 9.2]` for any log and action sequence, two runs give deeply equal states, on deep-frozen inputs. `P-2 [4.9, 9.3]` a sequence of `moveCursor` and `step` actions ends in the same state as one `moveCursor` to its final cursor (selection set outside the sequence). Property: state equality survives `JSON.parse(JSON.stringify(state))`.

- [x] 15. Chunk merging for display
  - Add `turnId: string | null` to `MessageData` (the contract, the validator, the mapper: the session file's `assistant` record and the ACP chunk both carry one), so that "same turn" in 4.10 is data and not a guess from adjacency. Add `reducer/chunks.ts` with `coalesceChunks(events): DisplayItem[]` (design 6.4): **one item for every Event, in order**. Consecutive partial `message` events with the same channel and turn merge into one `chunks` item that lists the orders it merged and joins their text. A partial message with no neighbour is a `chunks` item of one. Every other Event, including a message that is not partial, is a single-Event `event` item. Export `coalesceChunks` and `DisplayItem`.
  - _Requirements: 4.10, 4.11, 10.1, 10.7_
  - Tests: unit tests on `acp-tools.jsonl` (many chunks become few items, and every other Event has its own item). `[4.10, 4.11]` property: the events are unchanged (deep-frozen input); every Event is in exactly one item, in order, so the `eventOrders` of all items concatenated equal the orders of the log; the text of a `chunks` item equals its chunks' texts joined; a chunk with another channel or turn is never merged; a non-message Event and a non-partial message are never merged; no two neighbouring `chunks` items could have been merged (the result is maximal). Contract tests for the new `turnId` (validator, mapper, round trip).

## Part E. Permissions (everything that does not need the Conformance table)

- [x] 16. Rule types, canonical identity and rule-set equality
  - Add `permissions/rules.ts`: `Effect`, `Mode`, `Rule` (with `match: readonly string[] | null`, null meaning the field is absent), `InvalidRule`, `UnmodelledItem`, `RuleSet` (rules, invalid, unmodelled), `RuleRef`, and `ruleKey` (`JSON.stringify([scope, capability, match, exclude, effect])` with `match` null or sorted and de-duplicated, `exclude` sorted and de-duplicated, `position` excluded; design 7.3), `ruleRef`, and `sameRuleSet` (sorted, de-duplicated keys of the valid rules only). Export the types, `ruleKey` and `sameRuleSet` (requirement 10.9: Wards compares rules by key).
  - Add `test/support/arbitraries-rules.ts` with `arbRule`, `arbRuleSet` and `permute` (more generators arrive with the tasks that need them).
  - _Requirements: 5.1, 5.9, 8.6, 10.9_
  - Tests: unit tests for key stability, and for `null` versus `[]` giving different keys. Property: `ruleKey` does not change when `match` or `exclude` are reordered or repeated, or when `position` changes, and does change when the effect, capability, scope, a pattern, or the presence of `match` changes. Property: `sameRuleSet` is reflexive, symmetric, unaffected by permutation and by duplicates, and ignores invalid rules and unmodelled content. The key is plain data and survives a serialize and parse round trip.

- [x] 17. Glob matcher engine
  - Add `permissions/glob.ts` (design 7.5): an options-driven matcher over path segments (no regular expression is built from a pattern), with brace expansion limited to 128 alternatives, globstar segments tracked as reachable positions, a two-pointer matcher inside a segment, a `parseGlob` validity check (empty pattern, unclosed class, reversed range, trailing backslash when escapes are on, too many alternatives, over-long pattern), and a step budget that returns `budget-exceeded` instead of hanging. The dialect options (`caseSensitive`, `dot`, `braces`, `classes`, `question`, `escapes`, `implicitChildren`, `trailingSlash`) are fields of one options object. Also add `patternFeatures(pattern)` (design 7.7), used later by the shape lookup. The engine makes no claim about Kiro: the real options come from the Conformance table (task 34).
  - _Requirements: 5.2, 5.3, 5.13, 5.16, 5.22_
  - Tests: unit tests under explicit, named test options (labelled "engine semantics, not Kiro") for each option and each pattern kind. `[5.3]` property: a literal pattern (no wildcard characters) matches exactly itself. Differential property: on small alphabets, the matcher agrees with an independent oracle written in the test (a naive recursive matcher with regular expressions for single segments) for patterns of literals, `*`, `?`, `[ab]` and whole-segment `**`. Property: for any hostile pattern and path (for example many `*` and `a` characters), the matcher returns within the budget and returns the same result when called again. Property: `parseGlob` and `patternFeatures` never throw, and `patternFeatures` is `['literal']` exactly when the pattern has no feature.

- [x] 18. `permissions.yaml` parser with the pinned `yaml` dependency
  - Run `npm install -w packages/core --save-exact yaml@2.9.1`. Confirm the licence in `node_modules/yaml/package.json` is ISC and record the built bundle size in the task notes (the commit message). Add `permissions/parse.ts` (design 7.2): `parsePermissions(text, scope)` returning `{ ruleSet, errors }`. Use YAML 1.2 core schema, unique keys, no merge keys, one document, a 2 MiB size cap, one leading byte order mark removed; report every alias, anchor and explicit tag as an error. Read the observed layout: a top-level mapping with a `rules:` list. Report `policies`, `workspaceTrusted`, any other top-level key, and a rule for a capability that is documented but not modelled (including `all`, `builtin`, `filesystem`) as unmodelled content with line and reason (5.19); a capability that is on no list makes the rule invalid. Validate `capability`, `match` (absent is `null`; a single string, null, an empty list or a non-string item is invalid), `exclude`, `effect`, and unknown keys in a rule; unparseable globs are invalid (task 17). A malformed document gives errors and no rules. Errors carry line numbers. Never throws. Use `yaml` only in this file. Export `parsePermissions` and the types. Task 32 later settles what is still open about the layout; the observed layout is not waiting for it. Notes: the built bundle size is recorded in design 7.2 (132915 bytes minified, 41384 gzipped, of which `yaml` is about 106 KB and 32 KB gzipped).
  - _Requirements: 5.13, 5.14, 5.19, Δ8 (tech.md)_
  - Tests: the three recorded rule files (a copy of their text in a synthetic fixture); each invalid-rule case with its line number (unknown effect, unknown capability, missing capability, empty `match`, single-string `match`, bad glob, wrong type, unknown key in a rule); each kind of unmodelled content with its line and reason; `match` absent versus `[]`; YAML syntax error; duplicate key; alias, anchor and tag rejected; an unquoted `*.md`; a top-level list; a small alias-expansion bomb returns an error quickly; oversize input rejected. A guard test fails if `packages/core/package.json` does not list `"yaml": "2.9.1"` exactly, and if any `src/` file other than `permissions/parse.ts` imports `yaml`. `[5.14]` property: for any text, `parsePermissions` does not throw, every returned rule is valid, and every error, invalid rule and unmodelled item has a line of at least 1. `P-13 [5.19]` property: every top-level key and every item of `rules` of a generated document is accounted for exactly once.

- [x] 19. Verdict types, conformance profile, public profile information and the cannot-assess paths
  - Add `permissions/profile.ts` (design 8.1): `ConformanceProfile` with one field per open decision, each `PENDING` or `{ value, rows, versions }`, the plain list `capabilities` (`fs_read`, `fs_write`) and `checkedShapes`; the default profile has every decision field `PENDING` and no checked shape. Add `permissions/shape.ts`: `RuleShape`, `shapeOf`, `lookupCheckedShape` and `conformanceInfo` (design 7.7). Add `permissions/evaluate.ts` (design 7.1, 7.4) with `evaluateWith(profile, ruleSet, request, mode)` and the public `evaluate` (which uses the default profile). Types: `VerdictEffect` (an Effect, or `unanswered`), `Request` (every field present; `workspaceRoot`), `Verdict` (`ruleEffect`, `invalidRulesPresent`, `unmodelledPresent`), `CannotAssessCode`. Implement steps 0 to 4 of design 7.4: a hostile request or mode, shell deferred, unsupported capability named, missing and unreadable path, a pending field that the evaluation needs named with its decision, both flags on every verdict. The steps from effect resolution on arrive in task 20; until then a complete profile (which only tests have) gets `conformance-pending` with a reason that says so, and task 20 replaces that. Add a test-only `SYNTHETIC_TEST_PROFILE` in `test/support/` that is clearly labelled as not Kiro's behaviour. Export `evaluate`, `lookupCheckedShape`, `conformanceInfo` and the types.
  - _Requirements: 5.1, 5.2, 5.10, 5.11, 5.12, 5.13, 5.16, 5.18, 5.20, 5.21, 5.22, 6.1, 10.9_
  - Tests: `[6.1]` every `shell` request is `cannot-assess` with code `shell-deferred` and a reason that cites Requirement 6. `[5.11]` an unmodelled capability is named in the reason. `[5.12]` no path and unreadable path. `[5.13, 5.20]` both flags are true whenever the rule set has invalid rules or unmodelled content, on `cannot-assess` verdicts too. `[5.10]` with the default profile, `fs_read` and `fs_write` give `conformance-pending` and never an effect, and the reason names the decision. `[5.21]` the default `conformanceInfo` has no versions, no checked shapes and all eight decisions pending. `[5.22]` `lookupCheckedShape`: exact shape equality against a listed shape (a test profile), a capability that is not modelled, a value that is not a rule, the same answer for rules that differ only in scope, line or order of patterns; `shapeOf` for every feature. `P-14 [5.22]` property: the lookup depends on the shape only and never throws. Property: `evaluate` and `evaluateWith` never throw for any generated request-like object (`fc.anything()` included) and always return a well-formed Verdict.

- [x] 20. Effect resolution: precedence, scope label, `evaluate` and headless `unanswered`
  - Add `permissions/path.ts`: path normalisation under a policy object (rewriting an absolute path under the workspace root to a relative one, `./`, `..`, `//`, a trailing slash, `~` as an option) that also says whether the path is inside the workspace, and `no-workspace-root` when an absolute path has no root to compare with. In `evaluateWith`, add steps 5 to 10 of design 7.4: rule applicability (capability equal, `match` null or a glob matches, no `exclude` glob matches, a match over budget is `glob-budget`), the no-match default by capability and by inside or outside the workspace, the precedence deny, ask, allow, evaluate, the deciding rule chosen by smallest canonical key (so the choice does not depend on file order), `alsoMatched`, scope kept as a label, the `evaluate` reason "Kiro decides at run time" (not simulated; headless follows `headlessEvaluate`), and the headless conversion of a winning `ask` to the Verdict effect `unanswered` with `ruleEffect: 'ask'` and the reason of 5.7. All of this runs on the synthetic test profile; the public default profile stays pending.
  - _Requirements: 5.1, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 5.18, 9.6, 9.7, 9.8_
  - Tests: a table-driven unit test for every pair of effects (the most restrictive wins). `[5.5]` scope appears in the deciding rule's reference and does not change the effect. `[5.6]` `evaluate` is returned with the fixed reason. `[5.7]` a headless `ask` (from a rule and from the default) is `unanswered`, the reason says the call does not run because nobody could answer and that it is neither a rule's `deny` nor a rejection, and `deny` stays `deny`. Path policy: each normalisation, inside versus outside, no root. Properties: `P-5 [5.9, 9.6]` permuting rules (also within a scope) gives the same effect, `decidedBy.key` and `alsoMatched` keys. `P-6 [5.7, 5.8, 9.7]` headless never returns `ask`, and its Verdict effect equals the interactive one with `ask` replaced by `unanswered`. `P-7 [5.3, 9.8]` adding an `exclude` glob to a rule never makes it apply to more requests. `P-12 [5.4]` when a rule already decided, adding a rule never lowers the restrictiveness of the result in the order `evaluate`, `allow`, `ask`, `deny` (`unanswered` counts as `ask`).

- [x] 21. Tool table and request extraction
  - Add `workspaceRoot: string | null` to `PermissionTrigger` (the contract, the validator, the mapper reading `consent.workspaceRoot`, the builders and generators). Add `permissions/tools.ts` (`ToolRow` with a nullable `argument`; the table is `profile.tools`, `PENDING` until task 38) and `permissions/requests.ts` with `workspaceRootOf(events)` (the one value that every non-null trigger root agrees on, otherwise null) and `extractRequests(events, tools, options?)` (design 7.6): group tool-call events by `toolCallId` (events with no id are their own groups), take the tool name from the first event of the group that has one (an ACP progress record has none) and the arguments from the last event with non-empty arguments, look up `(nameSource, toolName)`, read the path or command argument, and return a `RequestRow` with a `Request` or a `cannot-assess` result. A pending table gives `conformance-pending`; a name missing from a given table gives `unknown-tool` with the name in the reason. Private to core; used by `diverge`.
  - _Requirements: 5.17, 5.18, 8.1, 8.5, 8.8_
  - Tests: `[5.17]` an unknown tool name is `cannot-assess` and the reason contains the tool name; a pending table is `conformance-pending`, not `unknown-tool`. `[8.5]` a tool call whose arguments lack the path key, a row with no argument key. An ACP call whose first record has partial arguments and a later record the full ones uses the later one, and takes the name from the start record. `[5.18]` the workspace root: one agreed value, several different values (null), none (null), and the override. `[8.8]` extraction ignores permission outcomes (same rows with outcome events removed). Property: for any generated log, extraction does not throw and yields exactly one row per tool-call group, in order of first appearance. The contract change is covered by the validator tests (a trigger with a root, without, with a wrong type) and the round trip. Tests use a synthetic test table, not Kiro's.

- [x] 22. Conformance table scaffolding and replay harness
  - **Done early (commit "task 22 scaffolding"):** `conformance/table.json` holds the 36 rows of the 2026-11-23 recording and the list of unverified tools; `test/support/conformance.ts` has the row types of design 8.2, `validateTable` and `cite`; `test/conformance.test.ts` checks the committed rows and 40 malformed variants. **Done in the closing commit:** `test/support/replay.ts` (the replay harness and the profile-citation check, design 8.1, 7.7) and `test/replay.test.ts`. The evidence files are not in the repository: they enter through the sanitizer and the scan with the rows of tasks 32 to 39 (the rows name them and say they are not here yet).
  - Add `conformance/table.json` (empty array), the row types of design 8.2, a validator for `table.json`, a replay harness (for each `EffectRow`, `PathRow` and `CapMapRow`, run the evaluator or tool table and compare with `observed`), and the profile-citation check (design 8.1: every non-`PENDING` profile field cites existing row ids, and its versions are the rows' versions; design 7.7: every checked shape is the shape of a rule in a row it cites). Add a `cite('CT-AREA-NNN')` helper for test names.
  - _Requirements: 5.15, 5.17, 5.22_
  - Tests: the validator accepts a valid synthetic row set and rejects each kind of malformed row (duplicate id, unknown area, missing evidence for a `session-consent` row, a path that fails the scan). A harness self-test with a deliberately wrong profile reports the mismatched row id. The replay and citation checks pass on the empty table and the all-`PENDING` profile. `table.json` passes `npm run scan -- --all`.

## Part F. Divergence

- [x] 23. `diverge`
  - Add `diverge/diverge.ts`: rows from `extractRequests` in tool-call order, both verdicts per row, `comparable`, `differs` (Verdict effects differ; `deny` and `unanswered` differ), `firstDifference`, `differingCount`, `notComparableCount`, and `notComparableReason`. `cannot-assess` on either side makes the row not comparable and not a difference. Internal `divergeWith(profile, …)` for tests; public `diverge` uses the default profile and takes an optional `workspaceRoot` override (design 10). Export `diverge`, `DivergenceResult`, `DivergenceRow`.
  - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 9.10_
  - Tests: golden test on `session-approvals` with two synthetic rule sets under the synthetic profile (first difference, counts, not-comparable rows listed separately). With the public function and default profile, every `fs_*` row is not comparable with `conformance-pending`. `P-10 [8.6, 8.7, 9.10]` swapping the rule sets gives the same `firstDifference` and counts, and equal rule sets (also reordered or with duplicates) give no difference. Property: `firstDifference` is the smallest row index with `differs`. Property: removing recorded `permission_outcome` events does not change the rows (8.8).

## Part G. Sanitizer

- [x] 24. Sanitizer: placeholder allocator and secret-shaped categories
  - Add `sanitize/patterns.ts` and the placeholder allocator: per category, the n-th distinct original value gets the n-th placeholder (`<REDACTED_GH_TOKEN_1>` and so on, design 9.2). Patterns for GitHub tokens, `sk-` keys, AWS access key ids, emails (GitHub noreply addresses left alone), AWS account ids and high-entropy values after `key`, `token` or `secret`. Plain-text replacement only in this task; paths and JSON come next. Bounded quantifiers, no nested repetition. Private.
  - _Requirements: 7.2, 7.3, 7.6_
  - Tests: one fixed case per category and per boundary (entropy just under and over, 31 versus 32 characters). `[7.3]` equal values get equal placeholders and different values get different ones. `[7.6]` every placeholder the allocator can produce matches none of the patterns (loop over all categories and several n). Samples are built at run time from fragments.

- [x] 25. Sanitizer: path categories
  - Add the path replacement: macOS and Linux home paths (user folder replaced, rest kept), Windows home paths with single or JSON-escaped backslashes, workspace roots learned from `workspaceRoot` keys and from `options.knownRoots` (placeholder `/workspace/project`, then `/workspace/project-2`), and other absolute paths under `/Volumes/<name>/` (placeholder `<EXTERNAL_PATH_n>`). Longest root first.
  - _Requirements: 7.2, 7.3, 7.6, 7.11_
  - Tests: one fixed case for each path shape, including each Windows form and a root nested inside another. `[7.6]` path placeholders match none of the scan rules (run each placeholder through the scan's patterns by spawning the script on a temporary file). Property: replacing is stable, so the same root always gets the same placeholder in one run.

- [x] 26. Sanitizer: JSON-aware line processing, report and `sanitize`
  - Add `sanitize/sanitize.ts`: per line, if the line is a JSON object, walk keys and string values iteratively and re-serialize only when something changed; otherwise treat the line as text (7.9); multi-line private key blocks replaced line by line so line count is unchanged; the report holds counts only (per category, distinct values, lines changed, lines total). Export `sanitize`, `SanitizeReport`, `SanitizeOptions`.
  - _Requirements: 7.1, 7.4, 7.5, 7.7, 7.8, 7.9_
  - Tests: golden test on a synthetic session and a synthetic ACP stream with secrets and paths in values and in keys. `[7.7]` every line that was JSON is still JSON and the line count is equal. `[7.9]` a non-JSON line is sanitized as text. `[7.8]` the report serialized to a string contains no part of any original value (checked for every replaced value of the golden test). `[7.5]` sanitizing the output again changes nothing.

- [x] 27. Sanitizer properties
  - Add `arbitraries-secrets.ts` (every forbidden shape assembled from fragments at run time and embedded in JSON values, JSON keys, plain lines and multi-line key blocks) and the properties. No new source code is expected; failures are fixed in tasks 24 to 26.
  - _Requirements: 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 9.9, 9.12_
  - Tests: `P-8 [7.3 to 7.8, 9.9]` sanitizing is deterministic and idempotent, keeps line count, keeps JSON lines valid, leaves no pattern from design 9.2 in the output, gives equal values equal placeholders, and the report contains no substring (4 or more characters) of any replaced value. `P-9 [7.2, 7.6, 9.9, 9.12]` the sanitized output of a text with secrets in every position passes `node scripts/scan.mjs` (a temporary file; one process spawn per run over a combined text).

- [x] 28. Maintainer CLI for sanitizing a real session, and the fixture rules
  - Add `packages/core/tools/sanitize-file.mjs`: reads one input path given on the command line, writes the sanitized text to a second path given on the command line, refuses to overwrite an existing output file, prints only the report counts, never defaults to any path in a home directory, and imports `dist` (so the `test` script's build step is needed; it is already part of it). It does I/O, so it lives outside `src/` and is not exported. Add `fixtures/README.md` stating that sanitizing is a safety net, that the maintainer reviews the sanitized output before it is added, how to add a file to `fixtures/sanitized/`, and which manifest fields to fill (tool version, report counts, reviewer note). Update `data-safety.md` to point to it. The agent does not run this tool on real files.
  - _Requirements: 7.1, 7.8, 7.10_
  - Tests: run the CLI on a synthetic input built from fragments; the output file passes the scan; the printed output contains counts only and no value; a second run onto the same output path fails and leaves the file unchanged; a missing argument prints usage and exits non-zero. A manifest test requires `sanitized` entries to carry a report and a reviewer note (no such entries exist yet, so the test uses a synthetic manifest for the check).

## Part H. Close-out

- [x] 29. End-to-end test and fixture hygiene
  - Add an integration test that, for every fixture in the manifest, parses it, validates the events, creates a timeline and scrubs through every cursor, and runs `diverge` on the session fixtures with two synthetic rule sets, in both modes (the profile is complete since task 40, so every row is a verdict or a named `cannot-assess` reason, and none is `conformance-pending`). A fixture test runs the scan on `packages/core/fixtures` and `conformance/`.
  - _Requirements: 1.9, 2.1, 3.1, 4.5, 8.1, 9.12_
  - Tests: the integration test above. Property: for any fixture and any prefix of its lines, the whole chain (adapter, validator, timeline) does not throw. Manifest completeness (every file listed, every listed file exists, kind is `synthetic` or `sanitized`).

- [x] 29a. `lineAt`: the exact source line for a source pointer
  - Make the line splitting of `readLines` one function, `splitLines`, in `adapters/lines.ts`, used by `readLines` and by the new `adapters/source.ts`. Add `lineAt(text, pointer)` (design 5.6). Export `lineAt`.
  - _Requirements: 10.5, 2.10, 3.10_
  - Tests: unit tests for a leading byte order mark, CRLF, a final line with and without a newline, blank lines (which count), position 0 and 1 for each unit (0 is no line for `line`), out-of-range and non-integer positions, `NaN`, a pointer that is not an object, a missing field. `[10.5]` property against the adapters' own `raw`: for any generated session text and ACP text, for every Event `JSON.parse(lineAt(text, e.source))` equals `e.raw` (negative zero read as 0), and for every rejected record `excerptOf(lineAt(text, r.source))` equals its excerpt. `[10.5]` property: `lineAt` never throws for any text and any value as the pointer (`fc.anything()`), and equals the `readLines` line at every position of any text. The existing line-reader tests still pass unchanged.

- [x] 29b. `detectFormat`: session JSONL, ACP stream or unknown (built in task 42)
  - Add `detectFormat(text)` to `adapters/source.ts` (design 5.6). Export `detectFormat` and the `Format` type.
  - _Requirements: 10.6_
  - Tests: one unit test for each of the fixtures in `fixtures/synthetic/` (every session file gives `session-jsonl`, every ACP file `acp-stream`, including a stream that starts with diagnostic lines and one that is cut after its first line), empty text, whitespace, a text with no JSON object, a record of both shapes, a record of neither, a session record whose payload type is `runStarted`, more than 20 records where the shape changes after the twentieth. `[10.6]` property: for generated records of both formats (session envelopes with an object payload that has a string type; ACP records of the four run and update types), the format is detected, whatever else is on the lines around them (blank lines, bracketed log lines, junk that does not parse) and whatever the line ending and byte order mark are. `[10.6]` property: `detectFormat` never throws for any text and is the same when the text is read twice.

- [x] 29c. `DeciderBasis` as a union type
  - Define `DeciderBasis` in `contract/event.ts` as the union of the codes the mappers produce (`ide-option-selected`, `no-selection-recorded`, `acp-no-decider-field`; design 4.1), use it as the type of `deciderBasis`, make the validator accept only those values, and export the type. The code for the headless cancellation is added in task 39 together with the rule that produces it.
  - _Requirements: 10.8, 1.8, 1.11_
  - Tests: type tests that `DeciderBasis` is exactly the union and that `PermissionOutcomeData['deciderBasis']` is it; the validator reports each value outside the union (`bad-type` at `data.deciderBasis`); `[1.11]` property: every outcome that any adapter produces from generated text has a basis in the union and the validator accepts it; a compile-only check that the mappers' codes are all in the union.

- [x] 30. Public entry and package boundary
  - Make `index.ts` export exactly the surface in design 3.2 (including `coalesceChunks`, `DisplayItem`, `lineAt`, `detectFormat`, `Format`, `DeciderBasis`, `ruleKey`, `sameRuleSet`, `conformanceInfo` and `lookupCheckedShape`), and nothing else. Check `dist` for Node-only APIs.
  - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9_
  - Tests: `[10.1]` the set of runtime exports equals the expected list, and a compile-only test file imports every exported type. `[10.2]` no file in `packages/core` imports from `apps/`. `[10.3]` root `npm test` and `npm run build` run the core scripts. `[10.4]` `dist/` contains no `node:` imports, `process.`, `Buffer`, `require(` or `fs` use, and the purity guard is green.

- [x] 31. Traceability and test hygiene checks
  - Add a meta test that reads the test files and checks the citation rules.
  - _Requirements: 9.1, 9.11, 9.12_
  - Tests: every test whose title starts with `P-` cites at least one requirement id and the ten properties P-1 to P-10 plus P-11 and P-12 all exist (`[9.1]`); every file in `test/regressions/` has a header naming the property and the original seed (`[9.11]`); no test reads `~/.kiro`, the home directory or the network (searches for `homedir`, `.kiro/sessions`, `fetch(`, `http://`, `https://` in `test/`), and `npm run scan -- --all` exits 0 (`[9.12]`).

## Part I. Filled from the Conformance table

Each task turns a `PENDING` profile field into a cited value, so that the replay harness (task 22) covers its rows. A replay mismatch is reported as a finding about Kiro's behaviour or my reading of it; the row is never edited to fit the code. The probes of 2026-11-23 (design 8.6.1, 8.6.2) added 68 rows and unblocked these tasks, except for the parts that say they stay open. Every probe was headless: where a task claims something for the interactive mode, it says so.

- [x] 32. P7: `permissions.yaml` layout and YAML version
  - **Unblocked by:** CT-FILE-001 (scalar `match`), 002 (empty `match`), 008 (bare list), 010 (unknown top-level key), 011 and 012 (anchors and aliases), 013 (unquoted `*`), 014 and 015 (`policies:`).
  - Change only the top-level reading and the YAML options in `permissions/parse.ts`. A top level that is not a mapping is an error that says Kiro refuses the file (`ParseError.kiroRefuses`, new). An unknown top-level key stays unmodelled content. Anchors and aliases are accepted (Kiro accepts them), bounded: more than 100 aliases is an error; tags stay refused (not probed). `match: []` is a valid rule that applies to every path, like an absent `match` (the key of the rule keeps the two apart). `profile.layout` is filled. Replace the FILE stub of the replay harness for the rows above. Update `tech.md` (aliases are no longer off).
  - **Stays open:** the YAML version (the rows do not record it).
  - _Requirements: 5.14_
  - Tests: one parser test per row, named with the row id; the replay harness covers the FILE rows; `[5.14]` the never-throws property still passes; an alias bomb is refused quickly.

- [x] 33. P8: rejected rules and rule files
  - **Unblocked by:** CT-FILE-001, 003, 005, 007, 008, 009, 013 (the file is refused and every call is denied), 004 and 006 (an unknown capability and an unclosed class do not refuse it).
  - A defect that Kiro refuses the file for (a scalar `match`, an unknown effect, a missing capability, an unknown key in a rule) is now an error of the whole file, with `kiroRefuses`, and gives no rules, as a syntax error does. An unknown capability and an unparseable pattern stay invalid rules: not evaluated, the verdicts say an invalid rule is present. Defects that no row covers stay invalid rules too. `profile.invalidRules` is filled. Requirement 5.13 is amended first (the text of the task is the change).
  - **Stays open:** the defects that were not probed (a missing effect, a pattern that is not text, `exclude` or `rules` that are not lists, duplicate keys).
  - _Requirements: 5.13_
  - Tests: one test per row; `[5.13]` property: invalid rules are never used for a verdict, and a refused file has no rules.

- [x] 34. P3: glob dialect and path normalisation
  - **Unblocked by:** CT-GLOB-001 to 026, CT-PATH-001 to 010.
  - Add the glob option `unanchored` (a pattern with no slash matches at any depth), fill `profile.glob` (case-insensitive, dotfiles matched, braces, classes, `?`, implicit children, trailing slash as children) and `profile.path` (relative to the root, `./`, `..` and `//` resolved, a path above the root named absolute, `~` as given and outside). What no row covers is not guessed: a pattern that uses a backslash escape, `~`, a leading `/` or an empty segment, a request path that ends in a slash, and any rule that could apply to a path outside the workspace give `conformance-pending` naming it. Requests for `fs_*` stop returning `conformance-pending` for the rest. `ConformanceInfo` lists the unverified pattern features.
  - **Stays open:** the list in 8.6.2 (P3), with the probes that would settle it.
  - _Requirements: 5.2, 5.3, 5.12, 5.15_
  - Tests: one test per row, named `CT-GLOB-…` or `CT-PATH-…`; the replay harness covers them; each unrecorded case gives `conformance-pending`; P-5, P-6 and P-7 re-run.

- [x] 35. P1: no matching rule
  - **Unblocked by:** CT-NOMATCH-001 to 006.
  - Fill `profile.noMatch`: `fs_read` allows inside and asks outside, `fs_write` asks inside and outside. The same value serves both modes (nothing in the rows depends on the mode: the headless result of an ask is the cancellation).
  - _Requirements: 5.10_
  - Tests: one test per row; `[5.10]` the reason says "no matching rule"; P-6 re-runs.

- [x] 36. P2: scopes
  - **Unblocked by:** CT-SCOPE-001, 002, CT-PRECEDENCE-001 to 003.
  - Fill `profile.scopes` (rows only: the value stays `null`, because scope is a label). No scope overrides another in the pairs that the rows show, so 5.4 and 5.5 stand as written and the resolution step of 7.4 does not change.
  - **Stays open:** the session scope and the scopes that only the documentation names.
  - _Requirements: 5.4, 5.5_
  - Tests: one test per row; P-5 re-runs with the scope names `user` and `workspace`; the scope-label unit test uses them.

- [x] 37. P5: `evaluate` in headless mode
  - **Unblocked by:** CT-HEADLESS-008.
  - `profile.headlessEvaluate` gets a third value, `skipped`: in a headless run an `evaluate` rule is not active and does not apply. The profile says `skipped`. In the interactive mode `evaluate` is returned as before (not probed). Requirements 5.6, 9.7 and property P-6 are reworded (headless equals interactive for the same rules without their `evaluate` rules, with `ask` replaced by `unanswered`).
  - **Stays open:** `evaluate` in the IDE.
  - _Requirements: 5.6, 5.7, 9.7_
  - Tests: one test per row; `[5.7, 5.8]` P-6 re-runs in its new wording; a skipped rule is not in `alsoMatched` and the reason says that it was skipped.

- [x] 38. P4: tool table rows
  - **Unblocked by:** CT-CAPMAP-001 to 018.
  - Fill `profile.tools` from the capability rows: every row is a table row (the vendor-document rows too, marked by their row id). When two rows name the same tool, they must agree on the capability, and the argument key is the one that a row gives. A tool whose capability is not modelled gives a request with no path (the evaluator says `unsupported-capability` or `shell-deferred`) instead of `missing-argument`. The tools of `unverified` are still `unknown-tool`.
  - **Stays open:** the capability of `grep_search`, `remote_web_search` and `web_fetch`, the IDE `read_file` argument key, and the four spec tools (the IDE probe PR-19).
  - _Requirements: 5.17_
  - Tests: one test per row; `[5.17]` a tool name that is not in the table is still `cannot-assess` with the name in the reason; `diverge` golden test re-run with real rows.

- [x] 39. P6: the cancelled outcome and the headless denial
  - **Unblocked by:** CT-HEADLESS-001 to 008, CT-NOMATCH-002 to 006 (the cancelled request), CT-PRECEDENCE-003, CT-SCOPE-002 (the explicit deny).
  - Map a cancelled request (an `interaction_resolved` with outcome `cancelled` and no option) to the decision `cancelled` (a new value of `PermissionOutcomeData.decision`, in the contract and the validator), the decider `unknown` and the new `DeciderBasis` code `acp-cancelled-no-responder`; never `policy` or `user` (3.16). The explicit deny has a shape of its own, but it has no permission events at all (a failed tool call with the rule named in its message), so no outcome exists whose decider could be `policy`: the adapter adds nothing, and 3.11 says why.
  - **Stays blocked:** the recorded `runError`: no probe produced one, so the fixture of task 9 stays the assumed shape (it says so).
  - _Requirements: 3.7, 3.11, 3.16_
  - Tests: one test per row; `[3.11]` the decider is `policy` for no outcome that an adapter produces. `[3.16]` a cancelled outcome has the decision `cancelled`, the decider `unknown` and the new basis code, in the adapter and in the trail (task 13's tests), and the validator accepts only the codes of the union.

- [x] 40. Switch-over: the public evaluator and `diverge` use the real profile
  - **Unblocked by:** tasks 32 to 39, for what the rows settle.
  - Fill `checkedShapes` from the rows (each entry with its versions and rows, design 7.7), so that `conformanceInfo` and `lookupCheckedShape` answer from recorded behaviour: a shape is listed when a rule of that exact shape applied in a row and the request echoed it or its effect was observed, in the CLI, headless. No `fs_read` shape is listed (no row shows an `fs_read` rule applying), and `evaluate` and an empty `match` are not (headless only; one row). Make `DEFAULT_PROFILE` the real profile; what the rows do not settle gives `conformance-pending` (task 34 lists it). Re-run the golden `diverge` test with real rows, and check the Incident (rule A against rule B: the README edit is the first difference; headless turns the `.gitignore` rows of B into `unanswered`). Update the open-points section of `requirements.md` and the pending markers in `design.md`.
  - **Stays open, and is said in the verdicts' reasons or in `ConformanceInfo.pending`:** the interactive mode (every probe was headless), the unverified pattern features, matching against paths outside the workspace, the session scope.
  - _Requirements: 5.1 to 5.17, 8.1 to 8.8, 9.6, 9.7, 9.8, 9.10_
  - Tests: the replay harness passes on every row; the profile-citation check passes and every checked shape is the shape of a rule in a row it cites; P-5 to P-7, P-10 and P-12 pass with the real profile at `FC_RUNS=1000`; the Incident test; the end-to-end test (task 29) is not built yet, and gets the real effects when it is.

## Part J. Added after the review of tasks 16 to 21

- [x] 41. `formatRules` and the Node engines range
  - Add `formatRules(rules)` to `permissions/parse.ts` (design 7.2, 5.23) and export it. Change the root `engines` to `^22.12.0 || >=24.0.0` and the steering line in `tech.md`: the floor is vitest 5's own, and a search of `src/` and `scripts/` found no API newer than Node 22.
  - _Requirements: 5.23, 10.9_
  - Tests: fixed outputs (one rule with and without `match` and `exclude`, an empty list, patterns that need quotes: `**`, `*.md`, `true`, `null`, `123`, `#x`, `a: b`, leading space, non-ASCII), the output holds no anchor, alias, tag or comment, a shared pattern list does not become an anchor. `P-15 [5.23]` property: for generated valid rules, parsing the formatted text gives no errors, no invalid rules, no unmodelled content and the same sorted keys; formatting is deterministic; formatting what was parsed from formatted text gives the same text. The package test lists the new export.

- [x] 42. `detectFormat` and `loadLog`
  - Make the line splitting of `readLines` one function, `splitLines`, in `adapters/lines.ts` (the first half of task 29a; `lineAt` stays in 29a). Add `adapters/source.ts` with `detectFormat` and `Format` (the task 29b, built here because `loadLog` needs it) and `adapters/load.ts` with `loadLog` and the types `LoadedLog` and `LoadFormat` (design 5.6, 5.7). Export `detectFormat`, `Format`, `loadLog`, `LoadedLog`, `LoadFormat`.
  - _Requirements: 10.6, 10.10, 10.11_
  - Tests: those of task 29b, and for `loadLog`: every synthetic fixture loads with its detected format and no fallback, and equals the adapter called directly; a choice that differs from the content is used and is not a fallback; text of neither shape (empty, whitespace, plain prose, an unknown JSON shape, records of both shapes) is read as session JSONL with `fellBack`; a choice of `'unknown'`, `undefined`, `null`, a number or another string means detect; `runStatus` and `unsupportedSchema` are the adapter's for ACP and `null` for a session file; a text or label that is not a string does not throw. `[10.11]` property: for any text and any choice, the result equals the chosen adapter's result and never throws (`fc.anything()` for every argument).

- [x] 43. Bundled samples and the Incident
  - Add `samples/incident.ts` (the stream, built from plain objects; design 5.8) and `samples/index.ts` (`bundledSamples`, `BundledSample`, `SampleMoment`; frozen). Export `bundledSamples` and the two types. Update `product.md` and `structure.md` only if they name the sample (they do not today).
  - _Requirements: 10.12, 10.13_
  - Tests: every sample has the listed fields with the right types, unique ids, an allowed label, and is deeply frozen; its text is detected as its format, loads with no fallback, no rejected record and no warning, passes `validateEvents`, builds a timeline that scrubs through every cursor, and ends with a finished run (ACP). The moment names a `tool_call` Event whose Source pointer equals the manifest's. The Incident: five calls in the order of design 5.8, each with a result linked to it that has `success: true`; no `permission_request`, no `permission_outcome`, no consent block (`workspaceRootOf` is `null`); every path is under `workspaceRoot`; the moment's call appends `/.kiro/` to `.gitignore`. The ACP mapping sets `success: true` for a completed call and `false` for a failed one (on `acp-tools`). Under the synthetic profile and a synthetic tool table (rows CT-CAPMAP-001 to 003), rule A and rule B (fixtures `rules-a.yaml`, `rules-b.yaml`) first differ at call 2 in `interactive` and `headless` mode, and agree on calls 4 and 5. With the public `evaluate` every request is `conformance-pending`; the test says that task 40 changes it.

## Part K. Added after the first approval of the skeleton extension (Requirements 12 and 13)

The hook `.kiro/hooks/new-adapter-contract.json` exists (a v1 hook on `PostFileCreate`; the first version, a legacy `.kiro.hook` on file-edited, did not fire when the agent created a file). Task 44 must be done before task 45, because the hook asks the agent to use the shared adapter contract.

- [x] 44. The shared adapter contract and the hook file check
  - Build `test/support/adapterContract.ts` (design 5.9) from the checks that the session and ACP adapter tests already hold, and add `test/session-jsonl.contract.test.ts` and `test/acp-stream.contract.test.ts` that call it. Add a test that reads `.kiro/hooks/new-adapter-contract.json` and checks that it is a v1 file with one enabled hook on `PostFileCreate` whose matcher selects `packages/core/src/adapters/*.ts` and nothing else, is not a manual trigger, that the legacy `.kiro.hook` is gone, an agent action, and that its prompt names the shared contract file, `lineAt`, `validateEvents`, the manifest and `loadLog`. Existing tests stay as they are.
  - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5_
  - Tests: the contract on both adapters (valid fixtures, generated text, every line prefix); teeth: a stub adapter that emits an invalid Event, one that is not deterministic, one whose pointer is off by one, and one that throws each fail the contract (the contract is run against them with `expect` on the failure, not committed as failing tests). The hook file test above. `P-3`-style property: for generated text, the contract's checks hold for both adapters.

- [x] 45. Approval log adapter. **Run in the IDE so the hook fires.**
  - Do not start this task from the command line. Open the repository in Kiro IDE and ask the agent to implement it; creating `packages/core/src/adapters/approval-log.ts` fires `new-adapter-contract.json` (File Create), which must be seen to create the contract test, the fixture and the registration (12.3, 12.6). Write the adapter first and let the hook do its steps; do not write those three by hand beforehand. Record in the task notes whether the hook fired and what it did.
  - Implement design 5.10: `adapters/approval-log.ts` with `parseApprovalLog(text, label)`; `approval-log` in `ORIGINS`, `Format`, `LoadFormat`, `detectFormat` and `loadLog`; the two `DeciderBasis` codes; `approval-action` as a `ToolNameSource`; the two declared tool rows and their report in `ConformanceInfo`; the exports in design 3.2 and the public entry test. Add `fixtures/synthetic/approval-log.jsonl` (one item of each decision, an item with no decision, an interleaved pair; invented values only) and its manifest entry. Add a bundled sample for it and its test only if the hook's registration leaves that to this task.
  - _Requirements: 13.1 to 13.8, 12.1, 12.3, 12.6, 10.6, 10.11_
  - **Notes (task run in Kiro IDE).** The hook fired: right after `adapters/approval-log.ts` was created, a `PostFileCreate` instruction for `new-adapter-contract.json` was delivered to the agent. The hook is an agent action, so it only passes the prompt on; the agent then did the four steps: `test/approval-log.contract.test.ts` (with `arbApprovalLogText` added to `test/support/arbitraries-text.ts`), `fixtures/synthetic/approval-log.jsonl` with its manifest entry, the registration (`ORIGINS`, `Format`, `detectFormat`, `loadLog`, the `parseApprovalLog` export and the public entry tests), and the test and scan runs. The hook did not leave a bundled sample to this task, and none was added. Tests of the task are in `test/approval-log.test.ts`.
  - Tests: the shared adapter contract (from the hook); unit tests for each record type and field; `approve`, `reject`, `no_answer` and an undecided request; an unlinked `decided`; each rejection class; a timeline over the fixture whose trail pairs each request with its outcome and decider. `detectFormat` on the fixture, on a mix with ACP lines (`unknown`), and unchanged on every existing fixture. `loadLog` equals the adapter. Wards: `diverge` on the fixture with two rule sets in both modes gives a Verdict for `read` and `write` items and `unknown-tool` for another action, and the reason says the mapping is declared. `[13.5]` property: for any text the adapter does not throw, and its Events pass the validator. The end-to-end test (task 29) includes the new fixture through the manifest with no change.

## Part L. Added after Wards found two gaps (Requirements 5.25 and 5.26)

Task 45 stays reserved for the IDE. Task 46 does not touch the adapters folder.

- [x] 46. A refused file is a verdict; the size limit and its error code are public
  - Implement design 7.2 and 7.4 step 0b: `RuleSet.refusal` set by the parser from the first `kiroRefuses` error; the Verdict effect `refused-file`; `RECORDED_PROFILE.refusedFile` with the CT-FILE rows; `sameRuleSet` counts the refusal. Export `MAX_PERMISSIONS_TEXT`, `FileRefusal` and `ParseErrorCode` from the public entry; the oversize error has the code `text-too-large`.
  - _Requirements: 5.25, 5.26, 5.13, 5.14, 8.2_
  - Tests: a parse for each of the seven recorded defects gives `ruleSet.refusal` equal to the first refusing error; a parse error without `kiroRefuses` (a duplicate key, a text too large) gives none; `evaluate` on a refused set gives `refused-file` for `fs_read`, `fs_write` and `shell`, in both modes, with the line, message and CT-FILE rows in the reason; `diverge` between a refused set and an empty set differs on a read, and between two refused sets does not; `bad-request` is still returned for a bad request. Property: for any request and mode the refused verdict does not depend on the rules in the set, and headless equals interactive. Teeth: dropping the refusal check, or keeping only the written `deny`, fails a test. The public entry test lists the new exports; `MAX_PERMISSIONS_TEXT` equals the size at which the parser starts to refuse.

## Part M. Added after a task ran as a sub-agent in Kiro IDE 1.5.11 (Requirements 2.15 and 2.16)

- [x] 47. Contextual hook records
  - Implement design 5.3 (contextual hook records and sub-executions): a `ContextualHookInvoked` row in `SESSION_MAPPERS` that gives a `hook_run` Event with actor `hook` and the five fields, `hookId` reduced to the part after the last `/.kiro/hooks/`. `sub_agent_start` and `sub_agent_complete` stay `unrecognized` (decision in design 5.3). Add `fixtures/synthetic/session-hook.jsonl` (an `fs_write` tool call, then the hook line 101 ms later, invented ids, `/workspace/project` paths) with its manifest entry. Do not touch the sanitizer and add no real session file; a sanitized real sample is a later task after a person has read it.
  - _Requirements: 2.15, 2.16, 2.7, 2.9_
  - Tests: the hook line becomes a `hook_run` with actor `hook` and the five fields; `hookId` keeps no absolute path (marker present, absent, backslashes, an id with the marker twice); missing and wrong-typed fields give null for each field and never throw; the shared adapter contract on the new fixture; `detectFormat` says `session-jsonl` and `loadLog` equals the adapter; `sub_agent_start` and `sub_agent_complete` lines are `unrecognized` with their record type; the fixture passes the scan. `npm test` builds Autopsy and Wards.

## Part N. Added after the first real sample was sanitized (Requirement 7.12)

- [x] 48. Sanitizer: opaque signatures
  - Implement requirement 7.12 and design 9.1 step 5 and the 9.2 row: category `opaque-signature` in `CATEGORIES` with the fixed placeholder `<REDACTED_SIGNATURE>`, a field rule in `sanitize/sanitize.ts` for members named `reasoningSignature`. `tools/sanitize-file.mjs` prints the report as it is, so it needs no change. Add no real file to the repository.
  - _Requirements: 7.12, 7.3, 7.5, 7.6, 7.8, 9.9_
  - Tests: the member at top level and nested (in an array, in an ACP stream record) is replaced; the report counts it with distinct values; a second run changes nothing and counts nothing; a value with an email or a key inside counts only under `opaque-signature`; array and object values are replaced; a number value is kept; the placeholder is not matched by the scan; the other categories are unchanged on every existing fixture. Property: no output contains an input signature value, the run is idempotent, and the report holds no part of the value.

## Part O. Added after a person read the sanitized real sample (Requirements 10.12 to 10.17)

- [x] 49. The real sample: Kiro building the approval-log adapter
  - Implement requirements 10.14 to 10.17 and design 5.8 (the real sample, lazy loading): copy the approved file to `fixtures/sanitized/real-t45-approval-log.jsonl` without editing it, add its manifest entry (sanitizer version and report, reviewer note, `sha256`; `manifestProblems` checks `sha256` when present), generate `src/samples/real/real-t45-approval-log.ts`, add the item to `bundledSamples` with `lazy: true` and the moment of the `fs_write` at line 43, add `lazy` to the other item (`false`), export `loadSampleText`, and let the purity guard skip `src/samples/real/` with the shape test. Update the fixtures README.
  - _Requirements: 10.12, 10.14, 10.15, 10.16, 10.17, 7.10, 9.12_
  - **Notes.** The hook record is line 45, after the call's result at line 44, so it is the second Event after the moment. The manifest `distinctValues` are 0 because the review receipt kept counts only; the maintainer can replace them. The purity guard skips `src/samples/real/`.
  - Tests: the sha256 of the fixture file equals the manifest entry and the approved value, and the module text equals the file bytes; `loadSampleText` gives the text for both kinds of item, the same string on a second call, and rejects an unknown item; the sample loads with no rejected record and no warning, 132 records, passes the validator and scrubs every cursor; exactly one `hook_run`, with actor `hook`, whose Event is the second after the moment's `tool_call` and follows its `tool_result`; the moment's Source pointer matches the Event that `loadLog` returns; the description starts with the provenance words; no path in the text other than under the workspace root; `sanitize` on the text changes nothing; the repository scan passes on the fixture and the module; the public entry test lists `loadSampleText`. Existing sample tests run over every item through `loadSampleText`. `npm test` builds Autopsy and Wards once those workspaces exist; none exists at this task, and the report says so.

## Part P. Added for a third way to use the skeleton (Requirements 14 and 15)

Rule 9 says the maintainer commits. For this part the maintainer asked in the request for one commit for the spec and one for each task, so these are committed by the agent, locally, with the pre-commit scan on and nothing pushed. Wards is not on this branch: no task here touches `apps/`.

- [x] 50. The compare report in core
  - Implement design 16.1: `compare/words.ts` (`requestWords`, `verdictWords`), `compare/recorded.ts`, `compare/report.ts` (`compareRun` and the types), and `refusalReason` in `permissions/evaluate.ts` (the Verdict of a refused file is worded by the same builder). Export `compareRun`, `requestWords`, `verdictWords`, `refusalReason` and the types `CompareInput`, `CompareReport`, `CompareRow`, `CompareSummary`, `PointReason` from the public entry (design 3.2). No I/O, clock or randomness.
  - _Requirements: 14.2, 14.3, 14.4, 14.5, 14.9, 10.1, 8.8_
  - Tests: request words for each capability, a path inside the root, equal to the root, outside it, a Windows-style root, no root, a row with no request, a hostile path with control characters; verdict words; the point in interactive and headless mode (differ first, unanswered first, both on one row, a `cannot-assess` row never a point, none without B); counts and sentences against the strings of 14.5 for no difference, a difference, an unanswered point, no rows, and one rule set; the recorded view for accept, reject, answered, unknown decider, asked with no answer, no request with a successful, a failed and a missing result (fixtures `session-approvals.jsonl`, `approval-log.jsonl` and the Incident); `refusalReason` equals the reason in the `refused-file` Verdict and is `null` for a set that is not refused; the report is JSON-serialisable and deep-frozen inputs are unchanged. `P-16 [14.2, 9.6]` verdicts equal `evaluate`; `P-17 [14.5, 8.6]` swap symmetry; `P-19 [14.3, 14.6]` words have no control character. The public entry and package tests list the new exports.

- [x] 51. The compare tool
  - Implement design 16.2: `tools/compare.mjs`, the root script `compare` in `package.json` (`node packages/core/tools/compare.mjs`). Update `tech.md` (commands list) with `npm run compare`.
  - _Requirements: 14.1, 14.6, 14.7, 14.8, 14.9, 14.10, 14.11_
  - Tests (`test/compare-cli.test.ts`, spawned like `sanitize-cli.test.ts`, temporary files built at run time): the Incident with `rules-a.yaml` and `rules-b.yaml` and `--sample incident-gitignore` prints the point at request 2 and exits 3; the same through a file written from the sample's text and `--root`; `--headless` turns the asks into `unanswered` and the point stays at request 2; with only `--a` the table shows the recorded column and exits 0; A equal to B exits 0; invalid YAML (a bare list, an unquoted `*`) exits 1 and prints the refusal reason of the evaluator and no path; an unreadable log and an unreadable rule file exit 1 without the path; an oversize rule file exits 1; every usage error exits 2 and prints the usage line only (no `--a`, a repeated option, an unknown option, a missing value, `<log>` with `--sample`, neither, an unknown sample id); `--json` parses and equals `compareRun` on the same inputs; the output holds no control character for a log with an escape sequence in a path; a log with no root prints the notice; `fellBack` and rejected records print counts. `P-18 [14.11, 9.6]`: verdicts printed by the tool equal `evaluate` for generated rule sets on the five requests of the Incident, both modes (few runs, each spawns). The tool source holds no `fetch`, no `http`, no home folder (as for the sanitize tool).

- [x] 52. The rule reviewer agent
  - Implement design 16.4: `.kiro/agents/rule-reviewer.md`, `packages/core/conformance/NOTES.md` (under 4,000 characters), a line for `.kiro/agents/` in `structure.md`, and the dogfood test `test/rule-reviewer-agent.test.ts`.
  - _Requirements: 15.1 to 15.7_
  - Tests: the front matter has exactly the keys `name`, `description`, `tools`, `permissions`, `resources` (no `write`, `web`, subagent or MCP selector in `tools`, and no other file in `.kiro/agents/`); every `file://` resource exists and is under 50,000 characters, all together under 100,000; `parsePermissions` of the permissions block has no error, no invalid rule and only unmodelled content for the capabilities Core does not model; the synthetic request list of 15.6 evaluated in both modes: a read in the workspace `allow`, a read of an `.env` file `deny`, writes `deny` (the agent file too); shell requests `cannot-assess` `shell-deferred`, web and MCP `unsupported-capability`, each listed as `Kiro decides at run time` with the rule text; the declared shell lists (the allow `match` equals the deny `exclude`, and both are the two command lines of 15.4); teeth: the same checks fail on a copy of the rules with the `fs_write` deny removed, on one with `write` added to `tools`, and on one whose deny `exclude` differs from the allow `match`; the prompt names `npm run compare`, `--sample`, `--headless`, the two modes, "never edits" and the smallest edit; the file passes the scan.

## Part Q. Added after a review of Autopsy on the Incident (Requirements 2.17 and 2.18)

Committed by the agent, locally, one commit for this spec change and one for each task, as in Part P.

- [ ] 53. One tool call, one Event
  - Implement design 5.4a: `foldToolCalls` in `adapters/fold.ts`, called by `parseAcpStream` and `parseSessionJsonl` before `link`; `ToolCallUpdate` and `ToolCallData.updates` in the contract, the validator and the public entry types; the test builders and arbitraries produce `updates: []`. Update `design.md` section 2.2 and the Incident paragraph if a count changes. The Incident has five calls, so it loses five Events (one progress record each).
  - _Requirements: 2.17, 2.18, 2.7_
  - Tests: the Incident gives one `tool_call` Event for each of its five calls, with the arguments of the final `rawInput` (the moment's `newStr` holds `/.kiro/`), the `acp-title` name, status `in_progress`, and two `updates` (the `in_progress` record) with their pointers and records; `acp-tools.jsonl` folds a call with two progress records and keeps the call that has none as is; a `tool_result` is never folded; a record with a null `toolCallId` is never folded; a progress record with no start record hosts its group; empty `{}` arguments never replace non-empty ones; the status and name rules of 2.17; `updates` is `[]` for a one-record call; the Moment's pointer equals the pointer of the call Event that `loadLog` returns, and `momentEvent`'s lookup still finds it. `link` gates the one call. `diverge` on the Incident gives the same five requests and the same first difference as before (a test that holds the numbers), and the same for `compareRun`. The Session JSONL fixtures are unchanged (no duplicate id), and a synthetic session with two `tool_call` lines of one id folds. `P-20 [2.17, 2.18]` for any text, adapter output passes the validator, no two `tool_call` Events share a non-null id, every accepted `tool_call` record is the `source` of one Event or of one `updates` entry, the orders are 0..n-1, and pointers are strictly increasing. Reducing in one pass or in chunks, and twice, still gives equal states. The shared adapter contract runs on every fixture. The public entry test lists the new type. Wards and Autopsy tests still pass (Autopsy's samples tests that count Events are updated by the numbers).
