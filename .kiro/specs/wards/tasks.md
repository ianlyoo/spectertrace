# Implementation Plan: wards

## Overview

Wards is a static Preact app in `apps/wards` (TypeScript, Vite, Vitest, Testing Library, fast-check, one Playwright smoke test). Requirement numbers such as 5.4 refer to `requirements.md`. "Design: X" names a section of `design.md`. P-Wn names a correctness property of the design (section 10).

Each task ends with its tests as sub-tasks. `testing.md` requires property tests for the core invariants this spec touches, so test sub-tasks are not marked optional, and the properties P-W1 to P-W22 are all required. Permission Golf (task 27, Requirement 14) was optional and is now in scope. Test titles start with the requirement ids they check, for example `[6.9] unanswered is not worded as a denial`. Property tests start with their id, for example `P-W7 [5.3, 5.7, 7.4] ...`.

Markers used in task titles:

- **START NOW**: needs nothing from replay-core except exports that already exist (`parsePermissions`, `evaluate`, `createTimeline`, `conformanceInfo`, `lookupCheckedShape`, `ruleKey`, `sameRuleSet` and the Event and Verdict types), or nothing at all. Where a task uses a type of an export that does not exist yet, it takes the type from the assumed-types block of `src/core.ts` (task 4), which declares types only.
- **WAITS ON replay-core**: needs the named export. Do not start it, and do not write a local stand-in for the behaviour (1.4, 3.12, 11.5), until the export exists. The exports Wards waits for are `diverge` (replay-core task 23), `formatRules`, `loadLog`, and the sample export that carries the Incident asset (assumed name `bundledSamples`). Tasks marked **task 40** wait on replay-core task 40 as well, because until then every `fs_read` and `fs_write` verdict is `cannot-assess` with `conformance-pending` and a test on a verdict would pass without checking anything.
- **G4**: the task uses assumed Core names or shapes (design: Dependencies on core, open points 1 to 3). They are confined to `src/core.ts` and `src/load/start.ts`, and a mismatch is fixed there.

Rules for every task:

1. Finishing a task keeps root `npm test` and `npm run build` green. Wards resolves `@spectertrace/core` to `dist`, so run `npm run build -w packages/core` before running Wards tests alone.
2. Fixtures and tests use synthetic data only. Tests never read `~/.kiro` or the network. Secret-shaped or path-shaped samples are built at run time from fragments so the scan stays clean.
3. Only `src/core.ts` imports `@spectertrace/core`. Wards has no loader, detection, glob, YAML, precedence or shape-lookup logic of its own (1.4, 3.12, 9.1).
4. A failing property gets its shrunk counterexample added as a fixed file in `apps/wards/test/regressions/` (13.8).
5. Tests on a verdict, a divergence point or an Incident row run Core's real `parsePermissions` and `diverge`. `evaluate`, `diverge` and `parsePermissions` are never mocked in them (13.1).
6. Core exports no generators, so Wards writes its own in `test/support/` (task 3.2).
7. No commits. The maintainer reviews and commits.

## Status of Core (updated after the merge of main)

`bundledSamples`, `loadLog`, `formatRules` and `diverge` now exist in Core's public entry, so tasks that waited only on them can start. The Incident has five calls (`tool-0001` to `tool-0005`): the README edit is `tool-0002` and the shared moment is `tool-0004`. Rule 7 above is superseded: the maintainer asked for one commit per task. The assumed-types block of `src/core.ts` holds only names that Core has still not shipped.

## Tasks

- [x] 1. Scaffold the `apps/wards` workspace (START NOW)
  - [x] 1.1 Create the workspace files
    - Check that the root `package.json` `workspaces` list includes `apps/*` after `packages/*`. Create `apps/wards/package.json` (name `@spectertrace/wards`, `"type": "module"`, `dependencies` exactly `@spectertrace/core` and `preact`, scripts `build` = `tsc --noEmit && vite build`, `test` = `vitest run`, `e2e:smoke` = `npm run build && playwright test`).
    - Create `vite.config.ts` (`base: './'`, JSX automatic with `preact`, target `es2022`, no sourcemap, `assetsInlineLimit: 0`), `vitest.config.ts` (jsdom, a setup file, `include` only `test/**/*.test.{ts,tsx}`), `tsconfig.json` (strict, ES2022 and DOM, `types: []`), `tsconfig.test.json` (Node types), `index.html` with a Content-Security-Policy meta tag that allows only same-origin scripts, styles and no connections, `.gitignore` (`dist/`, `test-results/`, `playwright-report/`), `src/main.tsx` and a minimal `src/app/App.tsx` that renders an empty main region.
    - Use the same exact versions as Autopsy for `preact`, `vite`, `typescript`, `vitest`, `jsdom`, `fast-check`, `@testing-library/preact`, `@testing-library/user-event`, `@types/node` and `@playwright/test` (read `apps/autopsy/package.json` on `spec/apps`, or the file once merged). Record them in the task notes. Do not run `npx playwright install`.
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.6_
    - _Design: Package layout, Static site, privacy and dependencies_
  - [x] 1.2 Write scaffold tests
    - `[12.2]` the config test reads `vite.config.ts` and requires `base: './'`; `[12.3]` `package.json` has `test`, `build` and `e2e:smoke`; `[12.6]` `dependencies` equal `@spectertrace/core` and `preact`, and `@playwright/test` is only in `devDependencies`; `[12.3]` the `test` script and the Vitest `include` do not match `e2e/`; render test: `<App/>` mounts under jsdom. Gate: root `npm test` and `npm run build` pass.
    - _Requirements: 12.2, 12.3, 12.6, 13.1_

- [x] 2. Steering entry and repository checks (START NOW)
  - [x] 2.1 Update `.kiro/steering/tech.md`
    - Read `tech.md` first. Add the `preact` and `@playwright/test` (dev only) entries for `apps/wards`, with the exact versions of 1.1 and the justification of the design. If Autopsy's entries are already there, extend them to name `apps/wards` instead of adding a second entry. Leave the rule on `packages/core` dependencies unchanged. The file must pass `npm run scan -- --all`.
    - _Requirements: 12.6_
  - [x] 2.2 Import-boundary checker and tests
    - Add `test/repo-checks/imports.test.ts` with `findImports(source)` and `checkImports(file, specifiers)`: `@spectertrace/core` only in `src/core.ts` and tests; no path containing `packages/core/src`; no path containing `apps/autopsy`; no path leaving `apps/wards`; only `preact`, `preact/hooks` and Core as bare specifiers in `src/`; `e2e/` imports only `@playwright/test` and `node:` modules; dynamic `import()` and `require` are checked too.
    - _Requirements: 11.3, 11.4, 12.6_
    - Tests: `[11.4]` defective snippets fail (deep Core path, `apps/autopsy`, an extra bare package, `core/src`, a dynamic import of Autopsy); valid snippets pass; the checker passes on the real tree.
  - [x] 2.3 Static source scanners and tests
    - Add `test/repo-checks/forbidden-apis.test.ts`: `fetch(`, `XMLHttpRequest`, `sendBeacon`, `WebSocket`, `EventSource`, `localStorage`, `sessionStorage`, `indexedDB`, `caches`, `document.cookie`, `serviceWorker`, `console.`, the HTML sinks (`dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, `new Function`, `srcdoc`); `navigator.clipboard` is allowed only in `src/ui/CopyButton.tsx`.
    - Add `test/repo-checks/no-engine.test.ts` (3.12): `package.json` dependencies are exactly Core and Preact; no YAML, glob, minimatch, picomatch or micromatch import in `src/`; no `new RegExp(` on a non-literal in `src/model/` or `src/rules/`; the words `precedence` and `most restrictive` only in comments.
    - Add `test/repo-checks/no-autopsy-shapes.test.ts` (11.2): no component, file or label in `src/` named scrubber, cursor, drawer, timeline, marker or trail.
    - Add `test/repo-checks/no-loader.test.ts` (1.4): `src/` does not call `parseSessionJsonl`, `parseAcpStream`, `detectFormat`, `lineAt` or `coalesceChunks`, and calls `loadLog` in `src/load/start.ts` only (it passes while that file is absent).
    - _Requirements: 1.4, 2.2, 2.3, 2.6, 3.12, 9.1, 11.2, 13.3, 13.11_
    - Tests: `[2.2, 2.3, 2.6, 3.12, 11.2, 1.4]` each scanner fails on a defective string and passes on the real `src/`.

- [x] 3. Test support (START NOW)
  - [x] 3.1 Runtime guards and jsdom setup
    - Add `test/support/guards.ts`: `installGuards()` replaces `fetch`, `XMLHttpRequest`, `navigator.sendBeacon`, `WebSocket`, `EventSource`, the `Storage.prototype` methods, `indexedDB`, `caches`, the `document.cookie` accessor and every `console` method with recorders that throw, and records calls. Add the layout stubs for jsdom (`clientWidth`, `ResizeObserver`, `scrollIntoView`, `matchMedia` absent on purpose), a `deepFreeze`, and a fake `navigator.clipboard` that can resolve or reject and records the text written.
    - _Requirements: 2.2, 2.3, 2.6, 2.7, 13.3_
    - Tests: `[13.3]` each guarded API records a call and throws when used; `deepFreeze` makes mutation throw; the fake clipboard records only what it is given.
  - [x] 3.2 Generators
    - Add `test/support/arb.ts`: `arbPathText` (short segments, dotfiles, `..`, spaces, non-ASCII, hostile text with angle brackets and quotes), `arbVerdict` (every `status`, every Verdict effect including `unanswered`, `ruleEffect`, `decidedBy` with or without a rule reference, reasons, both flags, every `CannotAssessCode`), `arbDivergenceRow` and `arbDivergenceResult` (consistent: `differs` only on comparable rows with different effects, `firstDifference` the smallest differing index, counts correct), `arbEventsFor(rows)` (tool-call Events, optional permission requests and outcomes with every decider and decision, optional tool results with `success` true, false and absent, a call with no id), `arbCandidateText` (valid, partial, invalid and unmodelled content, hostile strings), `arbRuleSet`. They build plain objects typed by Core's types (Core exports no builders); they implement no Kiro behaviour.
    - _Requirements: 13.6_
    - Tests: the generated `DivergenceResult` satisfies its own consistency rules; generated Events pass `validateEvents`; generators shrink (a smoke check).

- [x] 4. Core facade (START NOW for existing exports; G4 for the assumed ones)
  - [x] 4.1 Add `src/core.ts`
    - Re-export, as the only importer of `@spectertrace/core`, everything Wards uses that exists: `parsePermissions`, `evaluate` (Golf only), `createTimeline`, `conformanceInfo`, `lookupCheckedShape`, `ruleKey`, `sameRuleSet`, `validateEvents` (tests), and the types `Event`, `ToolResultEvent`, `PermissionRequestEvent`, `PermissionOutcomeEvent`, `Decider`, `Rule`, `RuleSet`, `InvalidRule`, `UnmodelledItem`, `ParseError`, `Verdict`, `VerdictEffect`, `Request`, `Mode`, `Effect`, `ConformanceInfo`, `ShapeLookup`, `SourcePointer`, `TrailEntry`.
    - Add a block labelled `ASSUMED: not in Core yet` that declares **types only** for `DivergenceRow`, `DivergenceResult` (design 2, from replay-core design 10), `LoadedLog` and `BundledSample` (design 2, G4), and leaves the runtime names `diverge`, `loadLog`, `formatRules` and `bundledSamples` undeclared as values. Each is added as a re-export in the task that first needs it, once Core exports it.
    - _Requirements: 3.12, 11.4_
    - _Design: Dependencies on core_
  - [x] 4.2 Type-level checks
    - Add `test/core.types.test.ts` (compile-time): each re-exported value has the signature the design uses (`parsePermissions(text, scope)` returns `ruleSet` and `errors`; the Verdict is a union of `effect` and `cannot-assess` with `unmodelledPresent` and `invalidRulesPresent`; `ShapeLookup` has the `checked` discriminant with `versions` and `rows`). Replace the assumed-types block by re-exports when Core exports them, and make the same test file check them.
    - _Requirements: 3.12_

- [x] 5. Small pure helpers (START NOW)
  - [x] 5.1 Size gate, root option and profile line
    - Add `src/load/gate.ts` (`MAX_FILE_BYTES = 25_000_000`, `checkSize`, MB text with one decimal), `src/model/root.ts` (`rootOption(text)`: `{}` for blank text, `{ workspaceRoot: trimmed }` otherwise, never `null`; `rootHint(rows)`: true exactly when some verdict is `cannot-assess` with the code `no-workspace-root`) and `src/model/profile.ts` (`profileLine(info)`: the two sentences of design 4.8, naming Core's pending-decision summaries verbatim).
    - _Requirements: 1.11, 1.14, 8.3_
    - _Design: Loading, The model_
  - [x] 5.2 Tests
    - `[1.11]` `checkSize` is `ok: false` exactly when the size is over the limit and the override is false, and the message holds both numbers; `[1.11]` the override loads.
    - P-W19 (helper half) `[1.14]` `rootOption` returns no `workspaceRoot` key for any blank text (spaces, tabs, newlines) and the trimmed text otherwise, and never `null`; `rootHint` is true exactly when a `no-workspace-root` verdict is present and returns a boolean, never a number.
    - `[8.3]` `profileLine` with empty `versions` says that no behaviour is recorded and how many decisions are pending; with versions it names them and lists the pending summaries.
    - _Requirements: 1.11, 1.14, 8.3_

- [x] 6. Candidates: parsing Rule text (START NOW; `formatRules` half in 21.1)
  - [x] 6.1 Add `src/rules/candidate.ts`
    - `parseCandidate(name, text, previous)` calls `parsePermissions(text, name)` and returns a `Candidate` (design 4.1): `ruleSet`, `errors`, `invalid`, `unmodelled`, `entries`, `empty`. Each entry has the rule, its line, and `copy` from `lookupCheckedShape` mapped to `{ checked: true, versions, rows }` or `{ checked: false, reason }`. A text over Core's size limit keeps `previous` and carries Core's error (3.13). No rule is read or judged by Wards. The display text of an entry is filled in 21.1.
    - _Requirements: 3.2, 3.4, 3.5, 3.6, 3.8, 3.9, 3.12, 3.13, 9.1_
    - _Design: Candidates, State_
  - [x] 6.2 Tests
    - P-W16 `[3.4, 3.5, 3.6, 3.9]` for any generated text, every error, invalid rule and unmodelled item that Core returned appears exactly once in the candidate's lists, each valid rule appears once in `entries`, and nothing is dropped.
    - P-W17 (button half) `[9.1, 9.2, 9.3, 9.8]` an entry's `copy.checked` equals `lookupCheckedShape(rule).checked` for every generated rule; invalid rules and unmodelled items have no entry.
    - Unit tests: `[3.8]` empty text gives `empty: true`; `[3.13]` a text over Core's limit keeps the previous candidate and shows Core's error; `[3.6]` the file `permissions-mixed.yaml` (copied from Core's synthetic fixtures into `test/fixtures/`) lists its `policies`, `workspaceTrusted`, unknown key and unmodelled capability items with lines.
    - _Requirements: 3.4, 3.5, 3.6, 3.8, 3.9, 3.13, 9.1, 9.8_

- [x] 7. Verdict words (START NOW)
  - [x] 7.1 Add `src/model/verdict.ts`
    - `cellOf(verdict, candidate)` as in design 4.2: `word`, `label`, `tone`, `ruleEffect`, `decidedBy` text ("A line 3", or "no rule matched: Kiro's built-in default"), `reason` (Core's, verbatim, preceded by the fixed sentence for `unanswered`), both flags. A total function over Core's `Verdict`; it never throws.
    - _Requirements: 4.4, 4.5, 4.6, 4.7, 4.8, 6.9, 8.4_
  - [x] 7.2 Tests
    - P-W12 `[4.4, 4.5, 4.6]` `cellOf` is defined for every generated verdict; the labels of `allow`, `ask`, `deny`, `evaluate`, `unanswered` and `cannot-assess` are pairwise different, and so are their glyph and border class names; `Cannot assess` always carries Core's reason; `evaluate` is labelled "Kiro decides at run time".
    - `[6.9]` a verdict with the effect `unanswered` has the label `unanswered`, holds the fixed sentence "The call does not run because nobody could answer the prompt." and `ruleEffect` `ask`, and none of its text contains `denied`, `blocked`, `rejected`; a rule's `deny` has the label `deny` and not that sentence.
    - `[8.4]` `conformance-pending` shows as Cannot assess with Core's reason, not a default; `[4.7]` the decided-by text names the candidate and the line.
    - _Requirements: 4.4 to 4.8, 6.9, 8.4_

- [x] 8. Request words and recorded decisions (START NOW)
  - [x] 8.1 Add `src/model/words.ts` and `src/model/recorded.ts`
    - `requestWords(row, event)` as in design 4.3: with a Request by capability; with none, from the tool name of the Event at `eventOrder` and Core's reason. Paths and commands are returned as plain strings.
    - `recordedOf(trailAll, events, row)` (design 4.3): the trail entry whose `gates` tool call has the row's `toolCallId` (or the row's `eventOrder` for a call with no id), the last if several; wording from the table of 4.3, including the three "no permission request in the log" forms read from the `success` flag of the row's `tool_result` Event. The Decider is copied from the entry. `hasRecorded(events, rows)` is true when the log holds a permission request or a tool result for some row. Nothing here takes a verdict as input.
    - _Requirements: 4.3, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6_
  - [x] 8.2 Tests
    - P-W10 `[6.2, 6.3, 6.4]` for every generated trail entry shape and for a call with no entry and a tool result that succeeded, failed or is missing, the text is the one in design 4.3; "by user" and "by policy" appear only when the entry's decider is `user` or `policy`; an `unknown` decider never yields a name; no text contains `allowed` or names a rule.
    - P-W13 (model half) `[4.3, 4.12]` for any path, tool name or command, `requestWords` returns it unchanged inside the words, as a string, and no function in `model/` returns markup.
    - Unit tests: `[6.2]` accepted by user, by policy, decider not shown; `[6.3]` rejected by user, an unresolved request and a cancelled request (`replay-core` 3.16) both read "recorded: asked, no answer in the log"; `[6.4]` a call with a successful result reads "the call ran"; `[4.3]` a row with no Request names the tool and the reason.
    - _Requirements: 4.3, 4.12, 6.2, 6.3, 6.4, 6.5_

- [x] 9. Divergence point, counts and strip (START NOW; takes plain rows)
  - [x] 9.1 Add `src/model/point.ts`, `summary.ts`, `strip.ts`
    - `pointOf(rows, firstDifference, mode)` (design 4.4); `countUpTo(rows, point)` receiving only `rows.slice(0, point.index + 1)`; `sentences(counted, point)` for the cases of design 4.5; `buildStrip(rows, point, capacity)` for design 4.6 (groups, the point as its own cell, the fixed label `outcome unknown from here` after the point and no other text there, accessible names "request K to L of N: label").
    - _Requirements: 4.9, 4.10, 5.1 to 5.7, 7.1 to 7.7, 7.10_
  - [x] 9.2 Tests
    - P-W8 `[7.2, 7.3, 4.10]` in interactive mode the point is `firstDifference`; in headless it is the smaller of that and the first row with an `unanswered` verdict on either side, with the reason of the smaller one (`differ` when both are the same row); there is at most one point; a `cannot-assess` row is never a point and never counted as `differs`.
    - P-W6 `[5.6, 13.7]` every number the summary holds equals a recount over the rows it names, and `n` equals `rows.length`.
    - P-W7 (function half) `[5.3, 5.7, 7.4]` changing any verdict, `differs`, `comparable` or reason of any row after the point leaves the counts, the sentence and every strip cell at or before the point unchanged, and the strip cells after it carry the fixed label only.
    - P-W14 `[7.1, 7.4, 7.10]` the strip cells cover every row exactly once, in order, for any capacity from 1 to N; the point is a cell of its own; with `capacity >= N` there is one cell per row.
    - P-W18 `[5.1 to 5.4]` every sentence contains "A vs B over" and the N of the table, never "Kiro defaults", and holds "first K of N" exactly when a point exists.
    - Unit tests: `[5.4]` no difference with M not comparable rows; `[4.15]` N = 0; `[7.3]` the headless sentence says the call does not run and never says the run stops; `[4.9]` reason counts cover the counted rows only.
    - _Requirements: 4.9, 4.10, 5.1 to 5.7, 7.1 to 7.7, 7.10, 13.7_

- [x] 10. The view (START NOW; takes plain rows and events)
  - [x] 10.1 Add `src/model/view.ts`
    - `buildView({ session, a, b, result, mode })` as in design 4.1: one `RowView` per `DivergenceRow` in order (cells from `cellOf`, words, recorded, `comparable`, `differs`, `isPoint`, `dimmed`), `hasRecorded`, `point`, `summary`, `strip`, and the flags per candidate. A pure function; it reuses an unchanged `RowView` object when its inputs are equal.
    - _Requirements: 4.1, 4.2, 4.14, 5.1 to 5.7, 6.5, 6.6, 7.2 to 7.5_
  - [x] 10.2 Tests
    - P-W4 (model half) `[4.1]` for any generated `DivergenceResult` the view has exactly one row per `DivergenceRow`, in order, including not comparable rows and rows with no request.
    - P-W5 `[3.2, 6.8, 6.12]` equal inputs give deeply equal views, on deep-frozen inputs that stay unchanged; turning Headless on and then off returns the first view.
    - P-W7 (view half) `[5.3, 5.7, 7.4]` rows after the point are all `dimmed`, no row at or before it is, and nothing in the summary or the strip depends on them.
    - P-W9 `[6.5, 6.6]` removing every `permission_outcome` and every `tool_result` from the events, or changing every recorded decision, leaves all A and B cells, the point, the strip and the summary unchanged; no `recorded` label equals a verdict label.
    - Unit tests: `[4.14]` no text of the view predicts what the agent would have done after a request; `[4.15]` an empty session gives zero rows and no point.
    - _Requirements: 3.2, 4.1, 4.14, 5.3, 5.6, 5.7, 6.5, 6.6, 6.8, 6.12, 7.4_

- [x] 11. App state (START NOW; samples typed from `BundledSample`)
  - [x] 11.1 Add `src/app/state.ts`
    - `AppState` and the pure `appReducer` of design 3.2: `sessionLoaded` (replaces the session, keeps both texts, sets the root text from the sample or to empty), `loadFailed`, `setText`, `setHeadless`, `setWorkspaceRoot`, `chooseSample` (the Incident sets both texts and the root; another sample sets only the session and root), `resetIncidentRules`, `dismissNotice`, `oversize` and `cancelOversize` (the gate, 1.11). A stale load token returns the same state object.
    - _Requirements: 1.8, 1.9, 1.10, 1.11, 1.14, 3.2, 3.11, 6.7, 6.8_
  - [x] 11.2 Tests
    - `[1.9, 1.10, 1.11]` failures, oversize and a stale token leave session, texts and the root field unchanged. `[1.8]` a new session leaves both texts. `[1.14]` a picked file empties the root field; a sample fills it from its manifest value. `[3.11]` only `chooseSample` for the Incident and `resetIncidentRules` replace text; `setText` never touches the session.
    - P-W5 (state half) `[3.2]` folding the same actions twice gives equal states, and `setHeadless` twice returns the first state.
    - _Requirements: 1.8, 1.9, 1.10, 1.11, 1.14, 3.11_

- [x] 12. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise. Confirm with the user whether `diverge`, `loadLog`, `formatRules` and the sample export have landed in Core and whether the assumed shapes of `core.ts` (G4) match.
  - Checkpoint result (no user available, so the questions were answered from the repository): `diverge`, `loadLog`, `formatRules` and `bundledSamples` are exported by Core, and the `ASSUMED` block of `src/core.ts` is empty because every name exists. The shapes match (`test/core.types.test.ts` checks them). Still open in Core: `conformanceInfo().pending` lists P1 to P8 and `checkedShapes` is 0, so tests on a verdict wait on task 40. Core does not export its size limit for a Rule text (`MAX_PERMISSIONS_TEXT`) or a code for the refusal, so `parseCandidate` recognises Core's wording. A text with an error that Kiro refuses (`kiroRefuses`) returns an empty rule set, so cells of that Candidate describe no rule: `CandidateFlags.refused` carries it to the page.

- [x] 13. Styles and static page shell (START NOW)
  - [x] 13.1 Tokens, layout CSS and shell
    - Add `src/styles/tokens.css` (colours, sizes, the list of text and background pairs) and `src/styles/app.css`: one grid with three regions in the order editors, results, strip (11.1); the narrow breakpoint at 720 px where the editors stack and the table rows become cards (the markup carries explicit `role="row"`, `cell`, `columnheader`, design 5); the strip `position: sticky; bottom: 0`; distinct glyph and border styles for each verdict tone (`deny` solid heavy square, `unanswered` dashed open circle); the dimmed style (dashed left rule, reduced emphasis, text kept above AA contrast); one `:focus-visible` rule; `min-width: 0` on grid children; `content-visibility: auto` and `contain-intrinsic-size` on rows; motion only under `prefers-reduced-motion: no-preference`. No remote font and no `url()` to another origin.
    - Extend `App.tsx` into the static shell: skip links, header with the fixed statement of 8.1 and a slot for the profile line, three region landmarks with headings, no table or strip until a session is loaded (1.13).
    - _Requirements: 8.1, 11.1, 11.6, 11.7, 11.8, 11.9, 11.10, 1.13_
    - _Design: Components and interaction_
  - [x] 13.2 Tests
    - `[11.1]` the three regions are in the order editors, results, strip in the DOM; `[11.2]` no landmark or label named scrubber, cursor or drawer (by role and name); `[11.10]` every pair in the token list meets WCAG 2.2 AA contrast (a function checked on the pairs); `[11.7, 11.8]` the stylesheet has the 720 px rule, the sticky strip and the card rules, and the markup carries the row roles (a CSS text check, as Autopsy's static CSS test); `[2.4]` no `http(s)://` or `//` URL and no `@import` of another origin in the CSS; `[1.13]` the empty state shows the three ways to load and no table.
    - _Requirements: 1.13, 2.4, 11.1, 11.2, 11.7, 11.8, 11.10_

- [x] 14. Loader components (START NOW; components take their data and handlers as props)
  - [x] 14.1 Add `Loader`, `Notice`, the root field and the drop target
    - `Loader.tsx`: file picker with a label, drop target with a visible drag state (a nesting counter for enter and leave), sample chooser that shows each sample's title and its Provenance label, the format selector (`Auto`, `Session JSONL`, `ACP stream`), the loaded-session line (label, format used, counts of rejected records, `unrecognized` Events and warnings, the `synthetic` label while a sample is open and none for a picked file, 1.7), the retry button of 1.6, a busy state that keeps the old table, the "Workspace root of the recorded run" field with its placeholder ("empty: use the root the log shows, if any") and the hint of `rootHint`. `Notice.tsx` (`role="alert"`): load error naming the file, ignored files, the size prompt with sizes, "Load anyway" and "Cancel".
    - _Requirements: 1.1, 1.2, 1.4, 1.6, 1.7, 1.9, 1.10, 1.11, 1.13, 1.14, 10.1, 11.9_
  - [x] 14.2 Tests
    - `[1.2]` a dropped file calls the same handler as the picker; `[1.9]` three dropped files call it with the first and show that two were ignored; `[1.10]` a read failure shows a notice naming the file; `[1.11]` the size prompt shows both numbers and Cancel keeps the session; `[1.6]` the retry button appears only when the session fell back; `[1.7]` counts are shown and are not links; `[10.1]` the `synthetic` label is shown for a sample and not for a picked file; `[1.14]` typing in the root field calls the handler with the text, and the hint shows without a number when the prop says so; `[11.9]` every control is reachable and operable with the keyboard, drop state on and off.
    - _Requirements: 1.2, 1.6, 1.7, 1.9, 1.10, 1.11, 1.14, 10.1, 11.9_

- [x] 15. Rule editor components (START NOW; copy wiring in 21.1)
  - [x] 15.1 Add `RuleEditor`, `RuleList`, `Frame` and the Headless toggle
    - `RuleEditor.tsx`: a labelled `<textarea>` (A or B, spellcheck off, monospace), parse errors and invalid rules each with its line as a button that selects that line of the textarea, the Unmodelled content list under "Cannot assess" with line and reason, the line "evaluated with: your rules, and Kiro's built-in defaults as recorded in the conformance profile", the empty-set label "no rules, Kiro's built-in defaults only" (3.8), and the note that verdicts do not cover unmodelled content (3.7). `RuleList.tsx`: one entry per valid rule with capability, match, exclude, effect and line, and either a `CopyButton` slot with "checked in v…" and the row ids in a disclosure, or "local simulation only" (the button itself is added in 21.1). The Headless toggle is a native checkbox with `role="switch"` and the label "Headless (non-interactive run)".
    - _Requirements: 3.1, 3.3 to 3.10, 6.7, 9.2, 9.3, 11.9_
  - [x] 15.2 Tests
    - `[3.1]` A and B are side by side in the wide layout class and stacked in the narrow one; `[3.4]` an error shows its line and the line button selects it; `[3.5]` an invalid rule is listed and the Candidate's cells are marked as made with an invalid rule present; `[3.6, 3.7]` unmodelled items listed under "Cannot assess", with the note; `[3.8]` the empty label; `[3.9]` each valid rule once; `[9.2, 9.3]` a checked entry shows its versions and row ids, any other entry shows "local simulation only" and no button; `[6.7]` the toggle is operable with Space, exposes its state, and is off by default; `[11.9]` keyboard reach.
    - P-W13 (DOM half) `[4.3, 4.12]` for any hostile rule text and rule list content, the rendered editor, errors and list contain it as text and add no element.
    - _Requirements: 3.1, 3.4 to 3.9, 4.3, 6.7, 9.2, 9.3, 11.9_

- [x] 16. Results table components (START NOW; takes a `View` as a prop)
  - [x] 16.1 Add `ResultsTable`, `ResultRow`, `VerdictCell`, `Summary`
    - A real `<table>` with column headers: Request, A, B, and "Recorded in the log" when `view.hasRecorded`; the request in plain words with the source pointer as small text; each verdict cell with the label, glyph, border class, and a "why" disclosure button (`aria-expanded`) that holds the deciding rule, the reason and the flags; a "differs" badge on differing rows; the point row's marker line; the single "outcome unknown from here" band at the point and the dimmed style after it, with cells still readable; the recorded cell in a style that differs from the verdict cells; `Summary` as `role="status"` with the sentences and the counted-rows line; the headless caption of 6.10 while the toggle is on; the card markup for the narrow layout (same cells, labelled). Rows are `tabindex="-1"` so the strip can focus them.
    - _Requirements: 4.1 to 4.15, 5.1 to 5.7, 6.1 to 6.12, 7.2, 7.4 to 7.6, 8.1, 8.3, 11.7, 11.9, 11.10_
  - [x] 16.2 Tests
    - `[4.2]` three or four columns by `hasRecorded`; `[4.6]` verdicts are told apart by text; `[4.7]` the disclosure reaches the deciding rule and reason by keyboard; `[4.11]` the differs badge; `[4.12]` the source pointer is text and no raw record is shown; `[5.1, 5.3, 5.4]` the summary sentences; `[6.5]` the recorded cell style class differs from every verdict class; `[6.9, 6.10]` with the toggle on there is no `ask` word in any verdict cell, `unanswered` shows with the plain reason and the caption has the replay-core 5.7 wording; `[6.12]` with it off no caption; `[7.4]` the dimmed rows show the one label and the summary has no count of them; `[7.5]` dimmed cells are readable text; `[7.6]` "no point where A and B differ"; `[4.15]` zero rows message; `[11.7]` the card markup carries the same cells and the same marker and dimming; `[11.9]` table keyboard reach; `[11.10]` the summary region announces changes.
    - _Requirements: 4.2, 4.6, 4.7, 4.11, 4.12, 4.15, 5.1, 5.3, 5.4, 6.5, 6.9, 6.10, 6.12, 7.4 to 7.6, 11.7, 11.9, 11.10_

- [x] 17. Divergence strip component (START NOW; takes `StripCell`s as a prop)
  - [x] 17.1 Add `Strip.tsx`
    - A row of buttons with a roving tabindex: Tab enters, Left and Right move focus between cells, Enter and Space call the handler that moves focus to that Result row and scrolls it into view. No selected state, no handle, no drag handling, no detail panel (7.8). The capacity comes from a `ResizeObserver` on the container, with the cell minimum width of 14 px, and from a `capacity` prop in tests. Each cell has an accessible name from the model. The point cell has a marker with the reason text.
    - _Requirements: 7.1, 7.2, 7.4, 7.8, 7.10, 11.9, 11.10_
  - [x] 17.2 Tests
    - `[7.8]` Enter on a cell calls the handler with the row index and changes nothing else; there is no draggable, no `aria-selected` and no pointer-move handling; `[7.10]` arrow keys move focus, the names include the position and the label, and a capacity below N groups the cells; `[7.2]` the point cell is marked with its reason; `[7.4]` the cells after the point show the fixed label only; `[11.9]` Tab order puts the strip last.
    - _Requirements: 7.2, 7.4, 7.8, 7.10, 11.9_

- [x] 18. Loading (WAITS ON replay-core: `loadLog`; the sample export for 18.3; G4)
  - [x] 18.1 Add `src/load/start.ts`
    - `startLoad(source, override, gate)` reads the text of a `File` (or takes the text of a sample), applies the size gate, and calls `loadLog(text, label, override ?? undefined)`. It returns a `LoadedSession` (events, label, format, `fellBack`, counts, `trailAll` from `createTimeline`). No detection, no adapter choice, no fallback of its own. Add `loadLog` to `core.ts`. Pick, drop and sample all use it.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.10, 1.11, 1.12_
  - [x] 18.2 Tests
    - P-W11 `[1.4, 1.12]` picking, dropping and choosing a sample with equal text and label give equal `LoadedSession` values; the format override reaches `loadLog` unchanged; the label is the file or sample name (`[1.5]`).
    - `[1.6]` text that matches neither format loads as Session JSONL with `fellBack`, the rejected count is shown and the retry offer appears; `[1.10]` `file.text()` rejecting names the file and leaves the previous session; `[1.11]` a lowered limit shows the prompt and "Load anyway" loads; truncated and garbage text never throws.
    - _Requirements: 1.4, 1.5, 1.6, 1.10, 1.11, 1.12_
  - [x] 18.3 Wire loading into `App.tsx`
    - Connect `Loader`, the notice, the state reducer and `startLoad` with a monotonic token; move focus to the session line after a load and to the notice after a failure; announce "Loaded NAME: N recorded requests". Add the sample export to `core.ts` and fill the chooser from it. Tests: `[1.3]` choosing a sample loads through the same function as a file; `[1.14]` choosing a sample with a manifest root fills the field.
    - _Requirements: 1.3, 1.8, 1.9, 1.14, 10.1_

- [x] 19. Results pipeline (WAITS ON replay-core: `diverge`)
  - [x] 19.1 Wire the model into `App.tsx`
    - Add `diverge` to `core.ts`. Debounce the texts and the root field by 150 ms (`useDebounced`); `parseCandidate` for A and B; `diverge({ a, b, events, mode, ...rootOption(root) })` memoized by session, rule sets, mode and root; `buildView`; render the table, the summary and the strip; the strip handler focuses the row; `profileLine(conformanceInfo())` in the header; an error boundary around the three regions that keeps the loader and both texts ("Wards could not compute this view"); the announcements of 11.10 for the summary, the mode and the point.
    - _Requirements: 3.2, 4.1, 6.8, 7.7, 8.1, 8.3, 11.10_
    - _Design: State, Data flow_
  - [x] 19.2 Integration tests with real Core
    - `[3.2]` editing a text recomputes the table after the debounce (fake timers); `[4.1]` one row per recorded request of a small synthetic ACP log; `[4.8]` shell calls show Cannot assess with Core's reason; `[3.6]` a pasted file with unmodelled content lists it and marks the cells; `[1.14]` a root typed in the field is passed to `diverge` (the rows with absolute paths stop saying `no-workspace-root`) and a blank field passes none; `[8.4]` until replay-core task 40 every `fs_*` row shows "Cannot assess" with the `conformance-pending` reason and no effect; `[6.8]` the toggle recomputes; error boundary shows the loader and keeps the texts when the model throws.
    - These tests do not assert an `allow`, `ask` or `deny` verdict. Assertions on a verdict are in 22.2 and 20.3, which wait on replay-core task 40.
    - _Requirements: 1.14, 3.2, 3.6, 4.1, 4.8, 6.8, 8.4_

- [x] 20. The Incident (WAITS ON replay-core: the sample export with the Incident asset; verdict assertions WAIT ON task 40)
  - [x] 20.1 Rule texts and checks
    - Add `fixtures/incident-a.yaml`, `fixtures/incident-b.yaml` (design 7.2: A has `capability: fs_write`, `effect: ask`, no `match`; B has `fs_write` allow `**` and `fs_write` ask `.gitignore`) and `fixtures/incident-rules.json` (`sampleId`, `rulesA`, `rulesB`, `readmeToolCallId`). Add `test/repo-checks/manifest.test.ts`: the sample id exists in the sample export; `readmeToolCallId` is the id of a tool call among that sample's events; the sample carries an allowed label (`synthetic`); `apps/wards` holds no file named like the Incident and no copy of its text (10.7); Golf fixtures, if present, have manifest entries with allowed labels (10.3). The rule files pass `npm run scan -- --all`.
    - _Requirements: 10.2, 10.3, 10.4, 10.7, 10.8_
    - Tests: `[10.3, 10.7]` each check fails on a defective temporary entry (a missing id, a wrong label, a copied Incident file) and passes on the real tree.
  - [x] 20.2 Chooser, caption and rule fill
    - Choosing the Incident loads it, fills both editors from the rule texts and the root field from Core's manifest entry, shows the `synthetic` label next to its name and on the main view while it is open, and shows the caption of design 7.1 (a trusted headless run, no prompt for the writes, what A and B would have done) with the moment from Core's entry as plain text (tool call id, source pointer, description) and a line naming the README row. "Reset to the incident's rules" restores the texts. Editing a text does not replace it.
    - _Requirements: 3.11, 10.1, 10.2, 10.4, 10.6_
  - [x] 20.3 Incident tests
    - Without task 40: `[10.1]` the label and the caption text; `[10.6]` the moment is shown as plain text and the README row is named separately; `[3.11]` the texts are filled once and not replaced after an edit; `[1.14]` the root field holds the manifest root and no `no-workspace-root` code appears; `[6.4]` the recorded column reads "no permission request in the log; the call ran" on the Incident's rows, or "…" without "the call ran" if Core does not give the tool results a `success` (design open point 3); `[10.7]` no copy of the Incident exists in `apps/wards`.
    - **WAITS ON task 40:** `[10.5]` with the Headless toggle off the README edit is the point (A `ask`, B `allow`); with it on the point is the same row, A shows `unanswered`, every `.gitignore` write under B shows `unanswered` and none shows `deny`, and the README row and the shared moment are different rows. The assertions read the table, the strip and the summary.
    - _Requirements: 1.14, 3.11, 6.4, 10.1, 10.5, 10.6, 10.7_

- [x] 21. Copy-out (WAITS ON replay-core: `formatRules`; checked shapes appear after task 40)
  - [x] 21.1 Add `formatRules` to `core.ts`, `CopyButton` and rule text
    - Fill each entry's display text from `formatRules([rule])`. `CopyButton.tsx` renders only for an entry whose `copy.checked` is true, with "checked in v1, v2" (strings as Core gives them, last two joined with "and") and the row ids in a disclosure; on click it writes `formatRules([rule])` with `navigator.clipboard.writeText`, confirms in text, and on failure shows the snippet in a readonly textarea with "copy failed: select and copy this text". A line above the snippet: "For your own ~/.kiro/settings/permissions.yaml". No download, no file name, no repository path.
    - _Requirements: 2.7, 9.1 to 9.9_
  - [x] 21.2 Tests
    - P-W17 (round trip half) `[9.6]` for any valid rule, `parsePermissions(formatRules([rule]), scope)` yields exactly one rule with an equal `ruleKey` once the scope is made equal.
    - `[9.2, 9.4]` a button exists only where `lookupCheckedShape` says checked (the test reads Core's answer for the rules it uses, so it follows the profile; with `conformanceInfo().checkedShapes` equal to 0 it asserts that no button and no "checked in" label exists); `[9.3, 9.8]` any other rule shows "local simulation only" and no button, invalid and unmodelled items have none; `[9.4]` clicking copies exactly the snippet and nothing else, and confirms; `[9.7]` a rejecting clipboard shows the textarea and the failure text; `[9.9]` the label and the button do not change when the verdicts change; `[2.7]` the clipboard is written only on a click.
    - _Requirements: 2.7, 9.1 to 9.9_

- [x] 22. Verdict-backed properties (WAITS ON replay-core: `diverge`, `formatRules`, and task 40)
  - [x] 22.1 Generators for rule texts
    - Add to `test/support/arb.ts`: `arbRuleSetOfEffects` (valid `fs_read` and `fs_write` rules with every effect, `match` absent or present, `exclude`), `tighten(rules, op)` for the operations of P-W1 (an effect moved toward `deny` among `allow`, `ask` and `deny`; an `exclude` added to an `allow` rule; a `match` glob removed from an `allow` rule that keeps one; an `ask` or `deny` rule added; `evaluate` rules are never touched), `toText(rules)` using `formatRules`, `permute`, and `arbRecordedLog` (tool-call Events of the three ACP file tools with paths from `arbPathText` and a consent block that names `/workspace/project`).
    - _Requirements: 13.6_
  - [x] 22.2 Properties through Core
    - Run each as a property over real `parsePermissions` and `diverge`, with the profile that task 40 fills. They fail the build if `conformanceInfo().pending` still lists P1 or P3 (so they cannot pass vacuously), with a message that says so.
    - P-W1 `[13.6]` tightening one rule never increases the number of rows whose verdict for that Candidate is `allow`, in both modes.
    - P-W2 `[13.6]` rewriting the text from the same rules in another order changes no verdict effect, no deciding rule key, no point and no count.
    - P-W3 `[13.6, 6.9]` with the toggle on no cell has the word `ask`, no row effect is `ask`, each row's effect equals its interactive effect with `ask` replaced by `unanswered`, `ruleEffect` is unchanged, and no `unanswered` cell uses the words denied, blocked or rejected.
    - P-W4 (Core half) `[13.6, 4.1]` for any rule texts (including unparseable ones) and both modes the table has exactly one row for each tool-call group of the log, in order, and the row count does not change with the texts or the mode.
    - P-W15 `[7.2, 7.3]` swapping A and B gives the same point index, the same `k` and `n`, and mirrored cells; equal rule texts under different candidate names give no point except an `unanswered` one in headless.
    - _Requirements: 4.1, 6.9, 7.2, 7.3, 13.6_

- [x] 23. Accessibility and layout tests (after 19)
  - [x] 23.1 Add the suite
    - Every button, input, select, switch and disclosure has a non-empty accessible name `[11.9]`; Tab order is loader, editors, toggle, table controls, strip `[11.9]`; the table exposes column headers and the card markup keeps the row and cell roles `[4.13, 11.7]`; the verdict, the difference, the point and the dimmed state are conveyed in text and not by colour alone `[11.10]`; the set of controls rendered in the wide and the narrow layout is equal (the class switch is rendered both ways) `[11.8]`; live regions announce the load, the summary and the point `[11.10]`; the absence of a scrubber, a cursor and a drawer by role and name `[11.2, 13.4]`.
    - _Requirements: 4.13, 11.2, 11.7, 11.8, 11.9, 11.10, 13.4, 13.5_

- [x] 24. No-network, no-storage and built-site checks (after 19)
  - [x] 24.1 Runtime guard test
    - With `installGuards()`, drive: load a synthetic ACP log and a Session JSONL log, pick, drop, edit both texts, change the root, toggle Headless, activate strip cells, expand every disclosure, copy a rule (with the fake clipboard), a read error, an oversize prompt. Assert zero recorded calls to network, storage, cookie or console APIs and that the clipboard was written only on a copy click. Add a check that unmounting leaves no module-level text.
    - _Requirements: 2.1, 2.2, 2.3, 2.5, 2.6, 2.7, 13.3_
  - [x] 24.2 Dist scan
    - Add a `check:dist` script and `test/repo-checks/dist.test.ts` (skips with a message when `dist/` is missing): no absolute `http(s)://` URL other than a short commented allow list for Preact namespace strings, no `src=` or `href=` starting with `/`, no `node:` specifier or `require(`, the Content-Security-Policy meta tag present, no CDN reference, every asset reference relative. Record the built size in the task notes.
    - Built size (task 24): 214,619 bytes in 3 files (index.html 0.6 kB, one CSS file 7.3 kB, one JS file 206.7 kB); gzip 0.4 kB, 2.1 kB and 66.0 kB.
    - _Requirements: 2.2, 2.4, 12.1, 12.2, 12.5_

- [x] 25. Playwright smoke test (WAITS ON a working app, the Incident asset, and task 40 for the last step)
  - [x] 25.1 Add `playwright.config.ts`, `e2e/serve.mjs` and `e2e/smoke.spec.ts`
    - A static server for `dist/` only, under a sub-path, bound to `127.0.0.1`. One test runs at 1280x800 and at 390x844: open the sub-path, fail on `pageerror` or console errors, choose the Incident, assert no horizontal page scroll, save a full-page screenshot to the git-ignored `test-results/screens/`, toggle Headless with the keyboard, and check that the marked row is the README edit with the point label as 10.5 says. Runs only through `e2e:smoke`, never through `npm test`.
    - _Requirements: 11.6, 11.7, 12.2, 12.3, 13.10_

- [ ] 26. Measurement and manual checklist (WAITS ON task 40; maintainer-run)
  - [x] 26.1 Synthetic log generator
    - Add `apps/wards/tools/perf/make-log.mjs` (string templates only, output to an untracked folder, git-ignored): an ACP stream of 5,000 tool calls of the three file tools with consent-free calls, and logs at 1, 5, 10, 25 and 50 MB. A test checks that generated output passes `node scripts/scan.mjs`.
    - _Requirements: 1.11, 11.11, 13.9_
  - [x] 26.2 Manual checklist document
    - Add `apps/wards/MANUAL_CHECKLIST.md`: Firefox and Safari load and keyboard use, no console errors, the Content-Security-Policy accepted, copy on Safari and Firefox, the 390 px layout with a phone, and the measurement steps and the results table of the design.
    - _Requirements: 11.6, 11.7, 11.9, 11.11, 12.5_
  - [ ] 26.3 Maintainer-run measurement, then set the figures
    - In Chrome on the Apple-silicon reference device at 1280 px, the maintainer records the time from the end of typing to the updated table at 5,000 requests (target 300 ms) and the load time per file size. Then set `MAX_FILE_BYTES` in `src/load/gate.ts` to the measured limit. If the 300 ms target is missed, move `diverge` and `buildView` into a module Web Worker as in design 3.4 and keep the previous view dimmed with "updating" while it computes; the model code does not change. The agent does not run browser performance tests.
    - Status: the agent ran a rough measurement in headless Chromium on a busy machine (figures in `apps/wards/MANUAL_CHECKLIST.md`). The 300 ms target is about met at 5,000 requests (270 to 380 ms after the debounce), and the limit stays 25 MB. The reference-device measurement, and the decision on a Web Worker, are the maintainer's.
    - _Requirements: 1.11, 11.11_

- [x] 27. Permission Golf (Requirement 14; in scope for the demo since 2026-11-29)
  - [x] 27.1 Fixtures and scoring
    - Add three synthetic hazard logs `fixtures/golf-*.jsonl` and `fixtures/golf-manifest.json` (labels `synthetic` and `hazard`, name, one-sentence hazard statement, par, workspace root, hazard tool call ids). Add `src/model/golf.ts`: it calls `diverge` with the candidate as A and an empty rule set as B, reads side A, counts hazards stopped and routine requests interrupted as 14.3 says, scores the valid-rule count against par, and orders kept attempts as 14.6 says (`sortAttempts`). It stores nothing.
    - _Requirements: 14.1 to 14.4, 14.6, 14.7_
  - [x] 27.2 UI
    - A "Permission Golf" button in the header switches to the Golf screen and back (14.8). The Golf screen has the fixture chooser, the one editor, a Headless switch, the score as strokes over, at or under par, the counts over N, the request list, and the "Keep this attempt" button with the sorted in-tab attempt list.
    - _Requirements: 14.2, 14.5, 14.6, 14.8_
  - [x] 27.3 Tests (required)
    - Unit tests for scoring on each fixture with a known solution at par and a known failure; P-W20, P-W21 and P-W22; `[14.7]` nothing is written to storage while playing; `[14.8]` the comparison screen shows only the header button and switching keeps the comparison; the manifest check of 20.1 requires both labels on every fixture. The Playwright smoke opens Golf, solves one fixture at par, and checks no horizontal scroll at both sizes.
    - _Requirements: 14.1 to 14.8_

- [x] 28. Final checkpoint - Ensure all tests pass
  - Run `npm test`, `npm run build` and `npm run scan -- --all` from the root. Report which tasks were still waiting on replay-core, which assumed names of `core.ts` (G4) were confirmed, and whether any property ran vacuously.
    - Result: no task waits on replay-core any more. Every name in `core.ts` exists in Core's public entry (`bundledSamples`, `loadLog`, `formatRules`, `diverge`, `lookupCheckedShape`, `conformanceInfo`, `createTimeline`, `validateEvents` and the types). No property runs vacuously: task 22 fails if P1 or P3 is pending. Open: task 26.3 (maintainer measurement). Task 27 (Permission Golf) was built afterwards, see its entry.

- [x] 29. Visual system: tokens, type, icons, browser surfaces (visual pass; design 5.1; 11.12, 11.13, 11.15)
  - [x] 29.1 Rewrite `tokens.css` and the base of `app.css`
    - Dark tokens, the type scale, the `--pair-*` list (every text pair 4.5:1, every indicator pair 3:1), `color-scheme`, selection, caret, scrollbars, placeholder, focus ring, buttons (`.btn`, `.btn-primary`, `.btn-secondary`, `.btn-quiet`), the 150 to 200 ms transitions inside the reduced-motion block. Add `src/ui/icons.tsx` with the one icon set, and show the verdict as an icon and a word in `VerdictCell` and `GolfBoard` (no text glyph). Tests: the contrast test lists the new pairs (including the accent and the tone edges); a test fails on a hex literal outside `tokens.css`, on `gradient(`, `box-shadow` with a blur radius, `backdrop-filter` and `border-left` accent bars; a test fails on the characters of the old glyphs in `src/ui`; each verdict word renders an `svg` with the shared stroke width.
    - _Requirements: 11.12, 11.13, 11.15_

- [x] 30. Top bar, skip links, footer (design 5.1; 11.13)
  - [x] 30.1 Rebuild the page frame in `App.tsx`
    - One-row top bar with the mark, the wordmark, the purpose, the tabs "Compare" and "Permission Golf" (`aria-current`), and the links "Autopsy" and "Source" (constants in `src/app/links.ts`); skip links hidden until focused and first in the DOM; footer with the fixed statement, the profile line and the version line. Tests: the statement and the profile line are in the footer and still in one place (8.1, 8.3); the tabs switch screens and keep the comparison's state (14.8); the links come from the constants; skip links are the first focusable elements.
    - _Requirements: 8.1, 8.3, 11.9, 11.12, 14.8_

- [x] 31. Empty state and file bar (design 5.1; 1.13, 11.13)
  - [x] 31.1 Split `Loader` into the empty panel and the file bar
    - Empty panel with "Load the Incident", "Open a log file" (styled label around the hidden input), the dashed drop zone, the other samples as quiet buttons; the file bar with the file name, provenance, format, counts, "Log settings" (Format, Workspace root and hint) and "Close". `Close` clears the session and keeps the texts. Tests: pick, drop and sample still end in one handler set; Close returns to the empty state and keeps both texts; the drag-over state; the file bar shows the same counts as before; Format and the root field are reachable in "Log settings".
    - _Requirements: 1.1, 1.2, 1.3, 1.7, 1.13, 1.14, 11.13_

- [x] 32. Editors and the mode control (design 5.1; 3.x, 6.7, 9.x, 11.1)
  - [x] 32.1 Editor panels
    - Header with the badge, label and live rule count or error; line-number gutter that follows the textarea scroll; footer with the "evaluated with" line and the "Rules you can copy (N)" disclosure (closed by default) that holds the copy-out. Tests: the gutter has one number per line; the count follows the text; the disclosure is closed and holds the copy buttons; no copy-out content outside the editors.
    - _Requirements: 3.1, 3.9, 9.1, 9.2, 11.1_
  - [x] 32.2 Segmented mode control in the results header
    - `HeadlessToggle` keeps the checkbox with `role="switch"`, drawn as "Interactive" and "Headless", placed at the right of the results header. Tests: Space toggles it; a click on either option sets that mode; the accessible name is unchanged; the tab order still lists the editors before it.
    - _Requirements: 6.7, 6.8, 11.9_

- [x] 33. Results table (design 5.1; 4.x, 7.2, 7.4, 11.15)
  - [x] 33.1 Columns, chips and the explanation row
    - Columns `#`, Request, A, B, Recorded; request cell with verb, mono path and source pointer; the chip is the disclosure button; the explanation is a full-width `tr.why-row`; the divergence row has the accent border and the tag; the dimmed rows, the band "Outcome unknown from here: the run would have changed", the compact Incident callout. Tests: the chip toggles `aria-expanded` and its panel; an open panel holds the deciding rule and Core's reason; the headers are `#`, Request, A, B, Recorded in the log; exactly one row has the point tag; the band text; the focus return after a strip activation.
    - _Requirements: 4.1, 4.7, 4.13, 7.2, 7.4, 7.5, 10.1, 11.10, 11.15_

- [x] 34. Divergence strip (design 5.1; 7.x)
  - [x] 34.1 Two-tone cells with numbers
    - Each cell shows A's and B's tone as halves and the request number below, a caret and accent on the point cell, dimmed cells after it. The strip model gives the tones of the row a cell leads to. Tests: the halves carry the tone classes of the rows; the point cell is marked; dimmed cells keep "outcome unknown from here" in their name; the keyboard behaviour and the grouping at a small capacity are unchanged.
    - _Requirements: 7.1, 7.2, 7.4, 7.8, 7.10, 11.9_

- [x] 35. Narrow layout (design 5.1; 11.7, 11.8)
  - [x] 35.1 390 px
    - Editors stack, the table becomes cards with the same chips and explanation, the file bar wraps to two lines, the strip is about 36 px, the tabs stay reachable, and touch targets are at least 44 px. Tests: the narrow block still stacks the editors and turns rows into cards, hides nothing, and the control sets at both widths are equal.
    - _Requirements: 11.7, 11.8_

- [x] 36. Permission Golf layout (design 5.1; 14.x)
  - [x] 36.1 Two columns, scorecard, request table
    - Hazard picker as a vertical list with par and best or "not solved"; the editor; the scorecard with strokes, par, hazards stopped x of n, routine interrupted y of n and the status line with an icon; the request table (Request, Should be, Verdict, Result); the solved state with accent border, flag and one transition. The best score per hazard is read from the in-tab kept attempts and nothing is stored (14.7). Tests: the picker shows par and "not solved" until an attempt solves it; the status line words; the scorecard class when solved; the request table headers.
    - _Requirements: 14.2, 14.5, 14.6, 14.7, 14.8_

- [x] 37. Smoke test screenshots and the first screen (design 5.1; 11.14, 11.16)
  - [x] 37.1 Extend `e2e/smoke.spec.ts` and `playwright.config.ts`
    - Four extra projects (1920x1080, 1536x864 at device scale 1.25, 2560x1440, 390x844); screenshots `empty`, `incident-interactive`, `incident-headless`, `golf-unsolved`, `golf-solved` per project in `test-results/screens/`; at 1920x1080 the check that both editors and rows 1 to 3 are in the viewport and above the strip; no horizontal scroll at any size. Update `MANUAL_CHECKLIST.md` with the new sizes.
    - _Requirements: 11.6, 11.14, 11.16, 13.10_

- [x] 38. After the merge of main: the approval-log format and declared rows (design 5.1 "Words"; 1.15, 4.16)
  - [x] 38.1 Type check green
    - `FORMAT_NAMES` covers every `LoadFormat` and the selector lists "Approval log"; the test helpers and arbitraries carry `declaredTools` and `declaredRow`. A row built from a declared tool shows the plain sentence of 4.16 and keeps the id for "checked against".
    - _Requirements: 1.4, 1.15, 4.16_

- [x] 39. Golf state in the app (design 7.3; 14.9)
  - [x] 39.1 Move Golf state into `AppState.golf`; per-hole text and kept attempts; the table resets per hole
    - _Requirements: 14.8, 14.9_

- [x] 40. Rule syntax reference (design 7.3; 3.14, 14.10)
  - [x] 40.1 `model/syntax.ts`, `SyntaxHelp`, placeholder, a test that parses the examples
    - _Requirements: 3.14, 14.10_

- [x] 41. The Incident notice (design 5.1; 10.11, 4.11)
  - [x] 41.1 Rewrite `IncidentCaption`, ids behind "details", no second "differs" tag
    - _Requirements: 10.6, 10.11, 4.11_

- [x] 42. Plain words for Core's messages and copy reasons (design 5.1 "Words"; 3.4a, 4.7, 9.2, 9.3)
  - [x] 42.1 `plain`, `CheckedAgainst`, refused-file explanation, copy reasons, singular and plural
    - _Requirements: 3.4a, 4.7, 9.2, 9.3_

- [x] 43. Narrow layout fixes (design 5.1; 11.7, 11.17)
  - [x] 43.1 File bar actions that do not wrap mid-word; the strip labelled and not sticky below 720 px
    - _Requirements: 11.7, 11.17_

- [x] 44. Request words, editor sizing, the first screen and long lines (design 5.1; 4.17, 3.15, 3.16, 11.14)
  - [x] 44.1 What a write adds; editors that size to content; five rows in one 1920x1080 view; long lines scroll inside the editor
    - _Requirements: 3.15, 3.16, 4.17, 11.14_

- [x] 45. Smoke test waits for transitions (11.16)
  - [x] 45.1 Wait for transitions before screenshots; new first-screen and narrow checks
    - _Requirements: 11.14, 11.16_

- [x] 46. Verdict chips never wrap (design 5.1; 11.18)
  - [x] 46.1 Give the A and B columns the width of the longest chip, so "allow" stays on one line at 1280, 1440, 1536 and 1920 wide in both modes; add a Playwright check (`e2e/chips.spec.ts`) for one-line labels and equal A and B widths across modes, and regenerate the screenshots
    - _Requirements: 11.18, 11.15_

- [x] 47. Each extra sample shows its title once (1.13)
  - [x] 47.1 In `Loader.tsx`, the empty state's extra samples render one button ("Load" and the title in a `sample-title` span) and the provenance label next to it, with no repeated title line; the Incident keeps its button and line. Update the component test, check 1440x900 and 390x844, and run the Wards e2e.
    - _Requirements: 1.13, 10.1, 11.15_

- [ ] 48. Every bundled sample loads through Core's loading path; the empty state and the sample button (1.16, 4.15, 1.13)
  - [ ] 48.1 Add a test over every Bundled sample that loads it through `startLoad` and asserts its manifest format, no fallback, and at least one Recorded request; confirm it fails on the old code. Fix `startLoad` so a sample is read with Core's `loadSampleText`. Add a Playwright step that clicks "Load Real session: ..." on the start screen and sees its requests.
    - _Requirements: 1.16, 1.12_
  - [ ] 48.2 Show "No recorded requests in this session." once in the empty Results state.
    - _Requirements: 4.15_
  - [ ] 48.3 Make the extra sample's quiet button read as a control at rest (visible border) and align "Load" with the first line of the title at 390 px; title still shown once. Check 1440x900 and 390x844.
    - _Requirements: 1.13, 11.15_

## Notes

- Tasks 1 to 17 can start now. Tasks 18, 19, 20, 21, 22 and 25 wait on the replay-core exports named in their titles. Tasks 22.2, 20.3 (the 10.5 assertions), 25.1 (its last step), 26 and 27 also wait on replay-core task 40. Tasks 12 and 28 are checkpoints.
- G4 tasks (4, 18, 20, 21) use assumed names from the design (`loadLog`, `formatRules`, the sample export, the shape of `diverge`'s result). They are confirmed when Core ships them, and a mismatch is fixed in `src/core.ts` and `src/load/start.ts`.
- Property tests P-W1 to P-W19 are mapped to tasks 5, 6, 7, 8, 9, 10, 11, 15, 18, 21 and 22. They are required, because `testing.md` requires properties for the core invariants this spec touches: rule order does not matter (P-W2), headless never yields `ask` (P-W3), divergence is symmetric (P-W15), and replay is deterministic (P-W5). The properties that depend on verdict values are in 22.2 and fail instead of passing vacuously while the profile is pending.
- Core exports no arbitraries, so Wards writes its own (task 3.2, 22.1).
- The Incident exists once, in Core. There is no copy in `apps/wards` and no byte comparison with Autopsy (10.7).
- Unit, component and property tests validate behaviour. The Playwright smoke test covers layout in Chromium only.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "2.1", "2.2", "2.3", "3.1", "4.1", "5.1", "13.1"] },
    { "id": 2, "tasks": ["3.2", "4.2", "5.2", "6.1", "7.1", "8.1", "9.1", "13.2"] },
    { "id": 3, "tasks": ["6.2", "7.2", "8.2", "9.2", "10.1"] },
    { "id": 4, "tasks": ["10.2", "11.1", "14.1", "15.1", "16.1", "17.1"] },
    { "id": 5, "tasks": ["11.2", "14.2", "15.2", "16.2", "17.2"] },
    { "id": 6, "tasks": ["12"] },
    { "id": 7, "tasks": ["18.1", "19.1", "20.1", "21.1", "22.1"] },
    { "id": 8, "tasks": ["18.2", "18.3", "19.2", "20.2", "21.2"] },
    { "id": 9, "tasks": ["20.3", "22.2", "23.1", "24.1", "24.2"] },
    { "id": 10, "tasks": ["25.1", "26.1", "26.2"] },
    { "id": 11, "tasks": ["26.3", "27.1"] },
    { "id": 12, "tasks": ["27.2", "27.3"] },
    { "id": 13, "tasks": ["28"] }
  ]
}
```
