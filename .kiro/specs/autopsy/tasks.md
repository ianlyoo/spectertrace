# Implementation Plan: autopsy

## Overview

Autopsy is a static Preact app in `apps/autopsy` (TypeScript, Vite, Vitest, Testing Library, fast-check, one Playwright smoke test). Requirement numbers such as 5.4 refer to `requirements.md`. "Design: X" names a section of `design.md`. P-n names a correctness property of the design.

Each task ends with its tests as sub-tasks. `testing.md` requires property tests for the core invariants this spec touches, so test sub-tasks are not marked optional. Test titles start with the requirement ids they check, for example `[5.12] hover leaves cursor and selection unchanged`. Property tests start with their id, for example `P-14 [5.10, 5.11] ...`.

Markers used in task titles:

- **START NOW**: needs nothing from replay-core except contract types that already exist, or nothing at all.
- **Core exports on the branch** (checked against `packages/core/src/index.ts`): `loadLog`, `bundledSamples`, `validateEvents`, `createTimeline`, `reduceTimeline`, `coalesceChunks` (with singleton items for non-chunk Events), `sanitize`, and the contract, result and sample types. `parseSessionJsonl`, `parseAcpStream` and `detectFormat` are exported but Autopsy does not call them, because `loadLog` does.
- **WAITS ON replay-core 29a or 29c**: needs `lineAt` (replay-core task 29a) or the `DeciderBasis` union (replay-core task 29c), which are not exported yet. Do not start the part that needs them, and do not write local stand-ins for them (13.14), until Core exports them.
- **Shared samples**: samples that both apps use, including the synthetic Incident, come from Core's `bundledSamples` and are never copied into `apps/autopsy`. Autopsy-only samples stay in `apps/autopsy/fixtures/`.

Rules for every task:

1. Finishing a task keeps root `npm test` and `npm run build` green. Autopsy resolves `@spectertrace/core` to `dist`, so run `npm run build -w packages/core` before running autopsy tests alone.
2. Fixtures and tests use synthetic data only. Tests never read `~/.kiro` or the network. Secret-shaped or path-shaped samples are built at run time from fragments so the scan stays clean.
3. Only `src/core.ts` imports `@spectertrace/core`. Autopsy has no local `lineAt`, `detectFormat` or `coalesceChunks`, and no format detection or adapter choice of its own: it reads logs with Core's `loadLog` (13.14).
4. A failing property gets its shrunk counterexample added as a fixed file in `apps/autopsy/test/regressions/` (13.8).
5. No commits. The maintainer reviews and commits.

## Tasks

- [x] 1. Scaffold the `apps/autopsy` workspace (START NOW)
  - [x] 1.1 Create the workspace files
    - Check the root `package.json` `workspaces` list includes `apps/*` after `packages/*`, and add it if not.
    - Create `apps/autopsy/package.json` (name `@spectertrace/autopsy`, `"type": "module"`, `dependencies` exactly `@spectertrace/core` and `preact`, scripts `build` = `tsc --noEmit && vite build`, `test` = `vitest run`, `check:dist`, `e2e:smoke` = `npm run build && playwright test`).
    - Create `vite.config.ts` (`base: './'`, esbuild `jsx: 'automatic'` with `jsxImportSource: 'preact'`, target `es2022`, no sourcemap), `vitest.config.ts` (jsdom, setup file, `include` only `test/**/*.test.{ts,tsx}`), `tsconfig.json` (strict, `lib` ES2022 and DOM, `types: []`), `tsconfig.test.json` (Node types), `index.html` with the Content-Security-Policy meta tag from the design, `.gitignore` (`dist/`, `test-results/`, `playwright-report/`), `src/main.tsx` and a minimal `src/app/App.tsx` that renders an empty main region.
    - Install exact-pinned versions of `preact`, and dev dependencies `vite`, `typescript`, `vitest`, `jsdom`, `fast-check`, `@testing-library/preact`, `@testing-library/user-event`, `@playwright/test`. Record the chosen versions in the task notes. Do not run `npx playwright install`.
    - _Requirements: 12.1, 12.2, 12.3, 12.7, 12.8, 2.4_
    - _Design: Package layout, Vite build and GitHub Pages_
  - [x] 1.2 Write scaffold tests
    - `[12.2]` config test reads `vite.config.ts` and requires `base: './'`; `[12.3]` `package.json` has `test`, `build` and `e2e:smoke`; `[12.8]` `dependencies` equal `@spectertrace/core` and `preact`, and `@playwright/test` is only in `devDependencies`; `[13.13]` the `test` script and Vitest `include` do not match `e2e/`; render test: `<App/>` mounts under jsdom. Gate: root `npm test` and `npm run build` pass.
    - _Requirements: 12.2, 12.3, 12.8, 13.1, 13.13_

- [x] 2. Steering entry and repository checks (START NOW)
  - [x] 2.1 Update `.kiro/steering/tech.md`
    - Read `tech.md` first. Add the `preact` and `@playwright/test` (dev only) entries as worded in "Runtime dependency entry for `tech.md`" in the design, with the exact versions chosen in 1.1. Leave the "no runtime dependencies in `packages/core`" rule unchanged. Check the file passes `npm run scan -- --all`.
    - _Requirements: 12.8_
    - _Design: Runtime dependency entry for tech.md_
  - [x] 2.2 Import-boundary checker and tests
    - Add `test/repo-checks/imports.test.ts` with `findImports(source)` and `checkImports(file, specifiers)` as in the design: `@spectertrace/core` only in `src/core.ts` and tests; no deep Core path; no `wards`; no path leaving `apps/autopsy`; only `preact`, `preact/hooks` and Core as bare specifiers in `src/`; `e2e/` may import only `@playwright/test` and `node:` modules. Add the `package.json` check (dependencies, scripts) if not already in 1.2.
    - _Requirements: 12.4, 12.5, 12.8_
    - Tests: `[12.5]` defective snippets fail (deep Core path, `apps/wards`, extra bare package, `core/src`); valid snippets pass; the checker passes on the real tree.
  - [x] 2.3 Static source scanners and tests
    - Add `test/repo-checks/forbidden-apis.test.ts` (design: No-network and no-storage enforcement, layer 2): `fetch(`, `XMLHttpRequest`, `sendBeacon`, `WebSocket`, `EventSource`, storage APIs, `document.cookie`, `serviceWorker`, `console.`, clipboard, and the HTML sinks of 6.14 (`dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, `new Function`, `srcdoc`), `matchMedia` and `innerWidth`, and `evaluate(`, `diverge(`, `parsePermissions(`. Add a check that `src/` declares no `lineAt`, `detectFormat` or `coalesceChunks`, and a check that `src/load/` and `src/session/` have no top-level `let` or mutable module state.
    - Tests: `[2.3, 2.6, 6.14, 10.2, 13.4]` each scanner function fails on a defective string and passes on the real `src/`; `[13.14]` a file that defines `function lineAt` is flagged.
    - _Requirements: 2.3, 2.5, 2.6, 6.14, 10.2, 13.4, 13.14_

- [x] 3. Test support: runtime guards (START NOW)
  - [x] 3.1 Add `test/support/guards.ts` and the jsdom setup
    - `installGuards()` replaces `fetch`, `XMLHttpRequest`, `navigator.sendBeacon`, `WebSocket`, `EventSource`, `Storage.prototype` methods, `indexedDB`, `caches`, the `document.cookie` accessor and every `console` method with recorders that throw. Add the layout stubs for jsdom (`clientWidth`, `clientHeight` on `HTMLElement.prototype`) and a local `deepFreeze`.
    - _Requirements: 2.2, 2.3, 2.6, 13.4_
    - _Design: No-network and no-storage enforcement, layer 3_
    - Tests: `[13.4]` each guarded API records a call and throws when used; `deepFreeze` makes mutation throw.

- [x] 4. Pure helpers that need no Core exports (START NOW)
  - [x] 4.1 Size gate and time text
    - Add `src/load/gate.ts` (`MAX_FILE_BYTES = 25_000_000`, `checkSize`, MB text with one decimal) and `src/session/time.ts` (`timeText`: ISO-8601 UTC when known, exactly `time unknown` otherwise, no locale formatting).
    - _Requirements: 1.10, 1.15, 4.9, 6.1_
    - Tests: `[1.10]` P-7 (size half): `checkSize` is `ok: false` exactly when size is over the limit and override is false, and the message holds both numbers; `[1.15]` override loads; `[4.9]` P-19 (time half): known time gives ISO text, unknown gives `time unknown` with no date digits.
  - [x] 4.2 Virtual window arithmetic
    - Add `src/nav/window.ts` with `visibleRange` and `scrollToReveal` as in the design.
    - _Requirements: 4.8, 4.10, 8.12_
    - Tests: P-13 `[4.8, 4.10]` range stays in `[0, count)`, includes the required index, length is within the bound, and `scrollToReveal` returns an in-range offset that shows the index and is unchanged when it already is visible; unit tests for count 0 and viewport larger than content.
  - [x] 4.3 Shortcut guard
    - Add `src/nav/keys.ts`: the key bindings table (`p`, `Shift+P`, `i`, `Shift+I`) and `shouldHandle(event)`.
    - _Requirements: 5.8_
    - Tests: `[5.8]` false for input, textarea, select, contenteditable, modifier keys and prevented events; true otherwise; every binding has a label that the shortcuts list can show.

- [x] 5. Styles and static page shell (START NOW)
  - [x] 5.1 Tokens, layout CSS and shell
    - Add `src/styles/tokens.css` (colours, sizes, the contrast pair list) and `src/styles/app.css`: one grid, breakpoint 900 px, `.target` rule of 44 by 44 px, one `:focus-visible` rule, `min-width: 0` on grid children, `pre-wrap` and `overflow-wrap: anywhere` raw view, no animation or transition outside `prefers-reduced-motion: no-preference`. Extend `App.tsx` into the static shell: skip links, `header`, notice area, `main` with timeline region, drawer region and side panels, one `h1`, DOM order equal to visual order. No JavaScript chooses a layout.
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.7, 10.8, 11.1, 11.2, 11.8_
    - _Design: Responsive layout, Accessibility_
  - [x] 5.2 Static CSS and shell tests
    - `[11.2]` no `outline: none` without a replacement and a `:focus-visible` rule exists; `[11.8]` `transition` and `animation` appear only inside the reduced-motion block; `[10.5]` the `.target` rule has 44 px sizes; `[10.8]` the raw view rule wraps; `[11.6]` contrast test computes WCAG ratios from the token pair list (4.5:1 text, 3:1 indicators); shell test: landmarks, one `h1`, skip links, no rule editor, results table or divergence strip (10.2).
    - _Requirements: 10.2, 10.5, 10.8, 11.1, 11.2, 11.6, 11.8_

- [x] 6. Autopsy-only samples and fixtures (START NOW for files; checks that need Core are in task 20)
  - [x] 6.1 Manifest types and synthetic samples
    - Add `fixtures/manifest.json` with the `SampleEntry` shape from the design (id, name, file, format, provenance, description, `covers` tags). Hand-write synthetic fixtures with invented ids, text and `/workspace/project` paths, using the record shapes catalogued in replay-core design section 2: a session JSONL (user-answered request, unresolved request, a `user_input` interaction, an outcome without request, one rejected record, a run of three blank lines, one single blank line, one `unrecognized` record) and an ACP stream (text chunks, a hook run, a request with Decider `unknown`, diagnostic lines, `runFinished`); short extra entries for `run-incomplete`, `run-error` and `unsupported-schema`; a `long-line` entry. All entries are `synthetic`. Sanitized-from-real samples are added later by the maintainer through the replay-core sanitizer, and the agent never reads real files.
    - _Requirements: 3.1, 3.2, 3.3, 3.6, 3.7_
    - _Design: Provenance labels and the sample manifest_
  - [x] 6.2 Sample loader and Core-free manifest checks
    - Add `src/load/samples.ts` (typed manifest, lazy text loaders from `import.meta.glob('../../fixtures/*.jsonl', { query: '?raw', import: 'default' })`, provenance helper).
    - Add `test/repo-checks/manifest.test.ts`: every fixture file other than the manifest has one entry and every entry's file exists (3.7, 3.8); every provenance is one of the two allowed strings (3.8); every sanitized entry has a `sanitize` block; both formats present (3.1); the union of `covers` tags includes the 3.2 list; the checker functions fail on defective temporary directories; `node scripts/scan.mjs fixtures` exits 0 (3.9).
    - _Requirements: 3.1, 3.3, 3.7, 3.8, 3.9, 13.9_

- [x] 7. Core facade (START NOW: every name below is exported on the branch)
  - [x] 7.1 Add `src/core.ts`
    - Re-export only what Autopsy uses, under the names Core exports: the values `loadLog`, `bundledSamples`, `createTimeline`, `reduceTimeline`, `coalesceChunks`, `validateEvents`; the types `Event`, `EventKind`, `Actor`, `Decider`, `SourcePointer`, `TimelineState`, `TimelineAction`, `TrailEntry`, `DisplayItem`, `LoadedLog`, `LoadFormat`, `Format`, `Rejected`, `Warning`, `RunStatus`, `UnsupportedSchema`, `BundledSample`, `SampleMoment`, and the kind-specific Event and data types that later tasks use. Build Core first (`npm run build -w packages/core`). Do not re-export `lineAt` or `DeciderBasis` until Core exports them (replay-core 29a, 29c); add them in the task that first needs them. Do not re-export `detectFormat`, `parseSessionJsonl` or `parseAcpStream`.
    - _Requirements: 12.4, 13.14_
    - _Design: Dependencies on core_
    - Tests: compile check; the import-boundary test (2.2) still passes; a test that `core.ts` re-exports nothing else and every re-exported value exists on the built Core.

- [x] 8. Derived views over Core output (needs 7.1; 8.3 `deciders.ts` WAITS ON replay-core 29c)
  - [x] 8.1 Display items and slots
    - Add `src/session/items.ts` (`buildItems` over Core's `coalesceChunks` and Core's `DisplayItem`, with `merged` derived from `kind` and the number of `eventOrders`, partition check, `itemOfEvent`, `firstEventOfItem`) and `src/session/slots.ts` (marker and gap slots, placement rule by source position).
    - _Requirements: 4.1, 4.5, 5.6, 6.15_
    - _Design: Timeline layout and rejected-record placement_
  - [x] 8.2 Issues
    - Add `src/session/issues.ts`: issue model, blank-line run grouping from rejected records of the blank-line class, sort order, anchors, `nextIssue`/`previousIssue` lookup helpers. Blank lines are the `Rejected` records of class `blank`; the other fields are Core's `Rejected` (`source`, `reason`, `class`, `excerpt`) and `Warning` (`source`, `code`, `message`).
    - _Requirements: 5.6, 5.7, 8.1, 8.2, 8.3, 8.4, 8.14_
    - _Design: Issues list and "next issue"_
  - [x] 8.3 Links, descriptions and Decider explanations
    - Add `src/session/links.ts` (relations by `toolCallId`, `gatesOrder`, `requestOrder`, sorted by order), `src/session/describe.ts` (total `Record<EventKind, …>` tables for kind label, shape and actor letter, `describeItem`, `explainEvent` with a `never` check) and `src/session/deciders.ts` (`Record<DeciderBasis, string>`). `describe.ts` and `links.ts` use `EventKind` and the event data types. **`deciders.ts` waits on** Core exporting `DeciderBasis` (replay-core 29c): do not type the table with `string` or a local union in its place; start `describe.ts` and `links.ts` first and leave `deciders.ts` and its test until 29c.
    - _Requirements: 4.2, 4.3, 6.1, 6.2, 6.5, 6.6, 6.7_
    - _Design: Drawer content_

- [x] 9. Session building (needs 7.1 and 8.x; the `lineAt` property waits on replay-core 29a)
  - [x] 9.1 Add `src/session/build.ts`
    - `buildSession` calls Core's `loadLog(text, label, format)` (`undefined` for Auto, else the chosen format), then `validateEvents`, `coalesceChunks`, `createTimeline` and all indexes inside one `try/catch`. It has no format detection, adapter choice or fallback code. It never throws, returns `LoadFailure` with fixed text and a code (never an exception message), sets `format` and `fellBack` from `loadLog`, `formatBasis` (`chosen` when the user chose a format, `fallback` when `fellBack`, else `detected`), `detected` (the format when Auto and not a fallback, else null), counts (events, non-blank rejected, unrecognized, warnings, blank lines), `runStatus`, `unsupportedSchema`, `runError` (`data.error` of the `turn_boundary` Event with boundary `run_error`), the `noHookRuns` note, and fails with `items-not-partition` if items do not partition the events.
    - _Requirements: 1.4, 1.5, 1.13, 1.14, 8.1, 8.8, 8.9, 8.10, 8.11, 8.13_
    - _Design: Data flow, Data Models_
  - [x] 9.2 Test support generators
    - Add to `test/support/`: `arbSessionText`, `arbAcpText` (record templates from replay-core section 2, wrong types, truncation, BOM, CRLF, runs of blank lines of random length including 1, whitespace-only lines, diagnostics, long lines), `arbLabel`, `arbSession` (built through `buildSession`, filtered to ok), `arbHostile`, builders for events by running `loadLog`. Core exports no arbitraries (design D3), so these are Autopsy-local. **Waits on** 9.1.
    - _Requirements: 13.5, 13.6, 13.8_
  - [x] 9.3 Tests for building and derived views
    - P-1 `[6.3, 8.5]` **waits on replay-core 29a (`lineAt`)**: `JSON.parse(lineAt(text, e.source))` deep-equals `e.raw`; rejected lines start with their excerpt. Add `lineAt` to `core.ts` in the same change.
    - P-2 `[1.4, 6.4]` label reaches every source pointer and the pointer text names the unit.
    - P-3 `[8.8, 13.6]` for any text `buildSession` does not throw, `validateEvents` is empty, every line is exactly one Event, rejected record or blank-line member.
    - P-4 `[8.1, 8.2, 8.3, 8.4, 8.7]` issues and counts mirror the result, zeros included.
    - P-5 `[1.5, 1.13, 1.14]` wiring only: the session equals Core's `loadLog` called with the same text, label and choice, and `formatBasis` follows `format`, `fellBack` and the choice. No detection or adapter test of Autopsy's own.
    - P-9 `[4.1, 4.5, 6.15]` items partition events, merged items carry their count, slots hold one marker per item.
    - P-12 placement half `[5.6]` gap slots lie between the right items.
    - P-17 `[6.7]` link relations are symmetric and sorted.
    - P-19 `[4.9]` unknown time never shows a date.
    - P-20 `[4.2, 4.5, 4.7]` marker description has order, kind, actor, `×n` iff merged, `open` for unresolved.
    - P-23 `[8.14, 13.6]` each run of consecutive blank lines is exactly one entry with first, last and count; a single blank line has count 1.
    - Unit tests: describe tables are total and non-empty (`[4.3]`); every `DeciderBasis` has a non-empty sentence (`[6.5]`, waits on replay-core 29c); `[8.11]` a thrown `loadLog` (mock `core.ts`) gives a `LoadFailure`, not a throw.
    - _Requirements: 1.4, 1.5, 4.1, 4.2, 4.3, 4.5, 4.9, 6.3, 6.4, 6.5, 6.7, 8.1, 8.8, 8.11, 8.14, 13.6_

- [x] 10. App state and view model (needs 7.1 and 9.1)
  - [x] 10.1 Add `src/app/state.ts`
    - `AppState`, `AppAction`, pure `appReducer`. `navigate` applies Core's `moveCursor` action (`{ type: 'moveCursor', to }`) then `select` action (`{ type: 'select', order }`) through `reduceTimeline` and clears `activeIssue`; hover has no action. `activateIssue` navigates to the anchor then sets `activeIssue`. `sessionLoaded` resets cursor, selection and issue; stale tokens return the same state object; `loadFailed`, `oversize` and `cancelOversize` never touch session, timeline or `activeIssue`. Uses `createTimeline`, `reduceTimeline` and their types, all exported.
    - _Requirements: 1.7, 1.9, 1.10, 1.11, 5.1, 5.10, 5.12, 8.6, 8.11_
    - _Design: State model_
  - [x] 10.2 Add `src/app/view.ts` and `src/app/announce.ts`
    - `selectView(state)` returns plain data for header, slots with flags (cursor, selected, unresolved, issue badges), drawer model, trail rows with decider counts (pending counted as unresolved), issues, empty-state kind and control states (disabled jumps). `announce.ts` builds the cursor and load messages.
    - _Requirements: 5.9, 7.1, 7.2, 7.3, 7.6, 7.7, 8.1, 9.1, 11.5_
  - [x] 10.3 Tests for state and view
    - P-7 (state half) `[1.9, 1.10, 8.11]` failures, oversize and stale tokens leave session, timeline and `activeIssue` unchanged.
    - P-8 `[1.7]` after `sessionLoaded` cursor is the first event (or −1), nothing selected, no active issue.
    - P-14 `[5.1, 5.2, 5.10, 5.11, 5.12, 6.13, 7.1, 7.2, 13.5]` for any events and action sequence (click, drag step, arrow, home, end, permission jump, issue jump, trail, link, merged step, hover): valid cursor, view equals folding the same core actions with `reduceTimeline`, selected equals the event at the cursor after every non-hover action, hover changes neither, trail is exactly the requests and outcomes at or before the cursor, running twice gives equal views on frozen inputs.
    - P-15 `[7.6]` decider counts including unresolved sum to the entry count.
    - Unit tests: `[7.5]` empty trail; `[7.7]` request pending then answered when the cursor reaches the outcome; `[6.13]` empty drawer before the first action.
    - _Requirements: 1.7, 5.10, 5.11, 5.12, 6.13, 7.1, 7.2, 7.5, 7.6, 7.7, 13.5_

- [x] 11. Navigation functions (uses 8.x)
  - [x] 11.1 Add `src/nav/moves.ts` and `src/nav/jumps.ts`
    - `moveByMarker`, `moveToEdge`, `hitTest`, `nextPermission`, `nextIssue`, each returning an event index, an issue, or null for "no change".
    - _Requirements: 5.1, 5.3, 5.4, 5.5, 5.6, 5.7_
    - _Design: Keyboard model, Interfaces_
  - [x] 11.2 Tests for navigation
    - P-10 `[5.3, 5.4, 6.13]` right/left round trips, repeated right visits every marker once, Home and End.
    - P-11 `[5.5, 5.7, 6.13]` nearest `permission_request` in each direction; no target leaves state unchanged.
    - P-12 traversal half `[5.6, 5.7, 8.5, 8.14]` repeated next issue from before the first visits each issue once in order, previous in reverse, event targets are at the cursor and selected, non-event targets show the raw text (a blank-line entry shows its whole range).
    - Unit tests: `[5.7]` no-target message text; `hitTest` edges.
    - _Requirements: 5.3, 5.4, 5.5, 5.6, 5.7, 6.13, 8.5, 8.14_

- [x] 12. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise. Also confirm with the user whether Core now exports `lineAt` and `DeciderBasis` (replay-core 29a, 29c), and which of the waiting parts (P-1, `deciders.ts`, raw record view) can start.

- [x] 13. Loading (needs 9.1)
  - [x] 13.1 Add `src/load/loader.ts` and wire state into `App.tsx`
    - `loader.start(source, { override })` with a monotonic token: size gate, `file.text()` or the sample's text (a Core sample's `text`, or an Autopsy sample's lazy loader), `nextPaint()` yield, `buildSession` (which calls `loadLog`), dispatch. The loader has no detection or adapter code. `loader.rebuild(choice)` rebuilds from retained text with no file read. Read error and build failure dispatch `loadFailed` with fixed text naming the file. Move focus to the summary heading after success and to the notice after failure. `App.tsx` owns `useReducer(appReducer)`.
    - _Requirements: 1.1, 1.3, 1.4, 1.9, 1.10, 1.11, 1.12, 1.13, 1.15, 8.11_
    - _Design: Data flow_
  - [x] 13.2 Load controls and notices
    - Add `LoadControls` (file picker with label, sample chooser showing `name (provenance)` for Core samples (from `bundledSamples`, labelled `synthetic` or `real, sanitized`) first and then Autopsy samples, Format selector `Auto | Session JSONL | ACP stream`), `DropOverlay` (drag enter/leave with nesting counter, first file loaded, others ignored with notice), `NoticeBar` (errors, ignored files, oversize prompt with sizes, "Load anyway" and "Cancel"), loading state that keeps the previous session visible, "Try as ACP stream" retry offer after fallback. Mount these in the header region of `App.tsx`.
    - _Requirements: 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 1.9, 1.10, 1.11, 1.13, 1.14, 1.15, 3.3, 9.3, 9.4, 11.3, 11.4_
  - [x] 13.3 Tests for loading
    - Named tests: `[1.8]` three files dropped loads the first and says two were ignored; `[1.9]` rejecting `file.text()` names the file and keeps the previous session; `[1.10]` lowered limit shows sizes, Cancel keeps the previous session; `[1.15]` Load anyway loads; `[1.11]` deferred promise shows the loading state with the previous session visible; `[1.6]` drag state on and off with nested events; `[1.14]` unknown content falls back to Session JSONL and offers the retry; `[1.13]` selector rebuilds the open file; `[8.11]` thrown adapter shows an error naming the file and keeps the previous session.
    - P-6 `[1.2, 1.12, 13.3]` picking, dropping and sample choice with equal text and label give equal sessions (ignoring `origin` and `sample`).
    - P-22 `[9.4, 11.4]` file picker, sample chooser and Format selector are present and enabled in every state (none, loading, loaded, empty, all rejected, error, oversize).
    - _Requirements: 1.2, 1.6, 1.8, 1.9, 1.10, 1.11, 1.12, 1.13, 1.14, 1.15, 8.11, 9.4, 11.4, 13.2, 13.3_

- [x] 14. Timeline (needs 9.1)
  - [x] 14.1 Timeline components
    - Add `VirtualList` (one component for the horizontal timeline and the two vertical lists, `visibleRange` windowing, `mustInclude` for the cursor slot), `Marker` (memoized; order, `×n`, kind glyph and label, actor letter, cursor and selected states, unresolved `open`, unrecognized dashed treatment, permission diamond), gap ticks, `Timeline` (`role="listbox"`, horizontal, `aria-activedescendant`, `aria-label` from `describeItem`, `data-event-order`), `JumpToolbar` (buttons with visible keys, `aria-keyshortcuts`, `aria-disabled` with reason).
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9, 5.7, 5.8, 11.3, 11.7_
    - _Design: Timeline layout, Keyboard model_
  - [x] 14.2 Cursor and keyboard wiring
    - Wire the Timeline into `App.tsx`: click and Enter/Space dispatch `navigate`; `pointerdown` with capture then `pointermove` dispatches `navigate` per marker under the pointer, gap slots ignored; `pointermove` without capture dispatches nothing; arrows, Home, End; one `document` `keydown` listener using `shouldHandle` for `p`, `Shift+P`, `i`, `Shift+I`; `scrollToReveal` after cursor changes; `touch-action: pan-x`; `LiveRegion` with the 150 ms debounced cursor announcement and the load announcement; `ShortcutsHelp`.
    - _Requirements: 4.8, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.8, 5.9, 5.12, 10.6, 11.5_
  - [x] 14.3 Tests for the timeline
    - Component and interaction tests: `[4.4]` cursor and selected both marked and distinguishable on one marker; `[4.6, 4.7]` unrecognized and unresolved treatments; `[4.8]` the cursor marker stays mounted and revealed; `[5.1]` click and Enter/Space; `[5.2]` drag across markers shows each event in the drawer; `[5.3, 5.4]` arrows, Home, End; `[5.5, 5.7]` jump keys and disabled message; `[5.8]` shortcut ignored while a select has focus; `[5.9]` announcement text; `[5.12]` hover with no capture changes nothing; `[4.10]` mounted marker and row nodes with 5,000 events and 1,200 trail entries stay within `ceil(viewport / pitch) + 2 * overscan + 1`.
    - _Requirements: 4.4, 4.6, 4.7, 4.8, 4.10, 5.1, 5.2, 5.3, 5.4, 5.5, 5.7, 5.8, 5.9, 5.12, 13.11_

- [x] 15. Drawer (needs 9.1; the raw record view WAITS ON replay-core 29a and the Decider explanation on 29c)
  - [x] 15.1 Drawer components and wiring
    - Add `Drawer`, `EventView`, `RawRecordView` (`<pre>` with exact `lineAt` text), `LinkedEvents` (buttons that dispatch `navigate`, then focus the drawer heading), `MergedStepper` (Previous/Next through members, merged text built by Autopsy from `data.text`), `IssueView`, empty state with how-to text. Show kind, actor, time, order, tool name and its source (`acp-title`), arguments, source pointer with unit name, request and outcome details, the Decider block with basis code and explanation, "No answer was recorded", "gates no tool call" without warning style, Core warning for an empty outcome link, unrecognized with raw only. Every value is a Preact text child. Wire into `App.tsx`.
    - _Requirements: 4.5, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.10, 6.11, 6.12, 6.13, 6.14, 6.15, 8.5_
    - _Design: Drawer content_
  - [x] 15.2 Tests for the drawer
    - One example per event kind; `[6.2]` ACP name source; `[6.3]` raw text exact; `[6.4]` pointer text for both units; `[6.6]` unknown Decider shows `unknown` only; `[6.8]` linked activation moves the cursor and focuses the heading; `[6.9]` unresolved request; `[6.10]` warning shown; `[6.11]` `user_input` request gates nothing, no warning; `[6.12]` unrecognized shows no normalized meaning; `[6.15]` stepper.
    - P-16 `[6.5, 6.6, 13.7]` drawer and trail Decider equal the Event's; when `unknown`, text has no "decided by user/policy" and no `user` or `policy` as the Decider value.
    - P-18 `[6.14]` hostile strings in any text field create no element and appear as text nodes.
    - _Requirements: 6.1 to 6.15, 13.2, 13.7_

- [x] 16. Decision trail and issues list (needs 9.1; raw text for issues waits on replay-core 29a)
  - [x] 16.1 Components and wiring
    - Add `DecisionTrail` (rows straight from `timeline.trail`, answer as words, gated tool name, decider as text, counts line, empty state, roving focus, activation navigates to the request's Event) and `IssuesList` (`VirtualList`, rows with type, pointer, reason, class; blank-line rows "Lines 5 to 9 (5 blank lines)" or "Line 5 (1 blank line)"; activation shows raw text, an unrecognized entry also moves the cursor; keyboard operable beyond 200 entries). Wire both into the side panels.
    - _Requirements: 7.1 to 7.7, 8.1 to 8.7, 8.12, 8.14_
  - [x] 16.2 Tests
    - Trail before and after an outcome `[7.2, 7.7]`; entry activation `[7.4]`; `[7.5]` empty state; `[8.5]` raw text for rejected and blank-line entries; `[8.6]` unrecognized entry moves the cursor; `[8.12]` 500 entries windowed and keyboard traversable; `[8.14]` three blank lines and a single blank line each one entry; whitespace-only file lists its entries `[9.2]`; next issue from the toolbar shows the right view `[5.6]`.
    - _Requirements: 5.6, 7.2, 7.4, 7.5, 7.7, 8.5, 8.6, 8.12, 8.14, 9.2_

- [x] 17. Summary, empty states and error boundary (needs 9.1)
  - [x] 17.1 Components and wiring
    - Add `SessionSummary` (file label, Format and basis, `ProvenanceBadge` for samples only (Core and Autopsy samples alike), five counts including `0`, run status and recorded error, unsupported schema text, no-hook-runs note), `EmptyStates` (zero Events with counts and issues in place of the timeline, empty file, whitespace-only file, all rejected with the format tried and retry), and an error boundary around `Main` that keeps the header and load controls. Header shows provenance, Format and counts at both widths.
    - _Requirements: 3.4, 3.5, 8.1, 8.7, 8.9, 8.10, 8.13, 9.1, 9.2, 9.3, 9.4, 10.7_
  - [x] 17.2 Tests
    - P-21 `[3.3, 3.4, 3.5]` chooser row and header show exactly one allowed label for samples and none for picked or dropped files; `[8.7]` counts shown as `0`; `[8.9]` run status and error; `[8.10]` unsupported schema text; `[8.13]` hook note; `[9.1]` zero Events; `[9.2]` empty file and whitespace-only file; `[9.3]` all rejected with retry; error boundary shows load controls.
    - _Requirements: 3.3, 3.4, 3.5, 8.7, 8.9, 8.10, 8.13, 9.1, 9.2, 9.3, 9.4_

- [x] 18. Accessibility and layout tests
  - [x] 18.1 Add accessibility and layout test suite
    - Every button, link, input, select and `[role=option]` has a non-empty accessible name `[11.3]`; Tab order equals DOM order `[11.1]`; Drawer links and jump controls keyboard operable `[13.11]`; live region content for loads and cursor moves `[11.5]`; kind, actor, Decider and unresolved are conveyed in text, not colour `[11.7]`; the rendered control set is identical across two renders and `src/` has no `matchMedia` or `innerWidth` `[10.4, 13.11]`; no rule editor, results table or divergence strip `[10.2]`.
    - _Requirements: 10.2, 10.4, 11.1, 11.3, 11.5, 11.7, 13.11_

- [x] 19. No-network, no-storage and built-site checks
  - [x] 19.1 Runtime guard test
    - Using `installGuards()` and `renderApp()`, drive: load each sample, pick, drop, rebuild with each Format, keyboard and pointer navigation, every kind of issue activation, a read error, an oversize prompt, a thrown adapter. Assert zero recorded calls to network, storage, cookie or console APIs. Add a check that closing (unmounting) leaves no module-level text.
    - _Requirements: 2.1, 2.2, 2.3, 2.5, 2.6, 13.4_
  - [x] 19.2 Dist scan
    - Add the `check:dist` script and `test/repo-checks/dist.test.ts` (skips with a clear message when `dist/` is missing): no absolute `http(s)://` URL other than a short commented allow list for Preact namespace strings, no `src=` or `href=` value starting with `/`, no `node:` specifier or `require(`, a Content-Security-Policy meta tag present, no CDN reference. Record the built Preact size from the bundle.
    - _Requirements: 2.2, 2.4, 12.2, 12.6_

- [x] 20. Core-dependent manifest checks (needs 7.1; uses Core's `loadLog`, `validateEvents`, `sanitize` and `bundledSamples`, all exported)
  - [x] 20.1 Extend the manifest check
    - For every Autopsy sample (manifest entry) and every Core sample (`bundledSamples`): loads through Core's `loadLog` with no throw, `validateEvents` is empty (13.10). For every manifest entry, every declared `covers` tag is true of the computed `LoadedLog` (facts such as unresolved request, rejected class `blank`, run status are read from Core's result); the union of computed facts across Core and Autopsy samples covers the 3.2 list; for entries labelled `real, sanitized`, Core's `sanitize(text).text` equals `text` (3.10). Shared-sample check (3.7, 3.8): no manifest id equals a `bundledSamples` id, and no file in `fixtures/` has text equal to a Core sample's text, so the Incident and other shared samples cannot be copied into the app. Test the checkers against defective temporary entries (including a copied Core sample) so they are known to fail. Tests may import `@spectertrace/core` directly (design: import boundary).
    - _Requirements: 3.2, 3.7, 3.8, 3.10, 13.9, 13.10_

- [x] 21. Playwright smoke test (WAITS ON a working app)
  - [x] 21.1 Add `playwright.config.ts`, `e2e/serve.mjs` and `e2e/smoke.spec.ts`
    - Static server for `dist/` only under `/spectertrace/autopsy/`, bound to 127.0.0.1. One test runs `checkAtSize` at 1280x800 and 390x844: open the sub-path, fail on `pageerror` or console errors, choose the first `synthetic` sample read from the manifest, assert no horizontal page scroll, save a full-page screenshot to the git-ignored `test-results/screens/`, focus the timeline, press Home then ArrowRight at least twice and assert after each key that the drawer heading's `data-event-order` equals the active marker's and changed. Add a repo check that `test-results/` and `playwright-report/` are not tracked. Run only through `npm run e2e:smoke` after the one-time `npx playwright install chromium`.
    - _Requirements: 10.3, 10.4, 12.2, 13.12, 13.13_
    - _Design: Browser smoke test_

- [ ] 22. Measurement and manual checklist
  - [x] 22.1 Synthetic file generator
    - Add `apps/autopsy/tools/perf/make-synthetic.mjs` (string templates only, output to an untracked folder, git-ignored): session JSONL and ACP stream at 1, 5, 10, 25, 50 and 100 MB, a 200,000-line file near 25 MB, a 5,000-event file, one 20 MB single-line file; about 20% permission interactions. Add a test that generated output passes `node scripts/scan.mjs`.
    - _Requirements: 1.10, 4.10, 13.9_
  - [x] 22.2 Manual checklist document
    - Add `apps/autopsy/MANUAL_CHECKLIST.md` with: Firefox and Safari load, keyboard stepping, no console errors, CSP accepted (12.6); 390 px touch target measurement of at least 44 by 44 (10.5); the `long-line` sample at 390 px and 1280 px wraps inside its region (10.8); the measurement steps and results table from the design (1.10, 4.10).
    - _Requirements: 4.10, 10.5, 10.8, 12.6_
  - [ ] 22.3 Maintainer-run measurement, then set the limit
    - Maintainer-run, in Chrome on the Apple-silicon reference device at 1280 px; the agent does not run browser performance tests. The maintainer records the load time, longest task and heap per size, and the p95 cursor move over three runs on the 5,000-event file (target 100 ms), in the design's results table. Then update `MAX_FILE_BYTES` in `src/load/gate.ts` to the measured limit (and the 25 MB wording in 1.10 and the gate test if it changes), and fix any cursor-move result above 100 ms. If a figure is missed, report it and ask before changing the budget.
    - _Requirements: 1.10, 4.10_
    - Status: measured by the agent in headless Chromium (results in the design table). Every size to 100 MB met the proposed budget and the 5,000-event p95 cursor move is 18 ms, so no figure was missed. `MAX_FILE_BYTES` is unchanged at 25 MB: the budget is the maintainer's to confirm, 100 MB is the top of the tested range and not a found limit, and the reference-device run in Chrome is still the maintainer's. Left unticked for that decision.

- [x] 23. Final checkpoint - Ensure all tests pass
  - Run root `npm test`, root `npm run build`, `npm run check:dist -w apps/autopsy` and `npm run scan -- --all`; all must pass before the spec is done. Ensure all tests pass, ask the user if questions arise. Confirm that `lineAt` and `DeciderBasis` come from Core with no local stand-in, that no Core sample is copied into `apps/autopsy`, the checklist is done, and nothing is committed.

## Visual pass (tasks 24 to 33)

This pass adds the Visual system (requirements 10.9 to 10.15, design "Visual system"). Behaviour, accessible names and the keyboard model do not change. Each task keeps root `npm test` and `npm run scan -- --all` green and ends in one commit named `autopsy task NN: ...` (this pass overrides rule 5 above, because the maintainer asked for one commit per task). No file is copied from `apps/wards`. Tests that name a changed text (the Marker glyph state, the Drawer heading, the focus width, the clipboard ban) are updated in the task that changes the text, and the change is listed in the task notes.

- [x] 24. Tokens, base surface and CSS checks (10.9, 10.10)
  - [x] 24.1 Rewrite `tokens.css` and the base of `app.css`
    - Palette, tones, accent, type scale, spacing, motion tokens and the contrast pair list (every tone ink on fill at 4.5:1, every tone line on bg at 3:1, accent, focus ring, muted, link). Root font size `93.75%`. Themed `::selection`, `caret-color`, `accent-color`, scrollbars, `::placeholder`, `color-scheme: light`, focus ring (2 px accent, offset 2 px), tabular numerals class. The hatch pattern as a data-URI token. Keep every selector the components use today working; the new component styles come with their tasks.
    - _Requirements: 10.9, 10.10, 11.2, 11.6_
  - [x] 24.2 CSS checks and tests
    - Add to `test/support/css-checks.ts`: `checkBans` (no `gradient(`, no blurred `box-shadow`, no `filter`/`backdrop-filter`, no one-sided border wider than 1 px, no colour literal in `app.css`, no `font-family` outside tokens), `checkFocusRing` (2 px, accent, offset 2 px), `checkSurfaces` (selection, caret, scrollbar, placeholder present), `checkIndependence` (no `wards` in a style file). Tests `[10.9]`, `[10.10]` run them on the real files and fail on defective strings. Update the contrast test list for the new pairs.
    - _Requirements: 10.9, 10.10, 11.2, 11.6_

- [x] 25. Icons and tones (10.9, 10.11, 11.7)
  - [x] 25.1 `components/Icon.tsx` and tables
    - `ICON_NAMES`, `Icon`, `KIND_ICON`, `DECIDER_ICON`, `TONE` tables and `toneOf(event)` with the outcome rule in the design.
    - Tests: `[10.11]` every name draws at least one path, all share one stroke width and `aria-hidden`; every `EventKind` has an icon and a tone; every decider has an icon; `toneOf` gives violet for `cancelled`, `unknown` and unresolved, green for accept and answered, red for reject; `[11.7]` an icon that stands alone has an accessible name.
    - _Requirements: 10.9, 10.11, 11.7_

- [x] 26. Short labels (10.11)
  - [x] 26.1 `session/labels.ts` and the tool index
    - `buildToolIndex`, `toolWord`, `baseName`, `shortLabel` as in the design, and `toolIndex` on the session model (built once in `buildSession`). Marker view model gets `label` text separate from the accessible `label`: add `shortLabel` and `tone` to `MarkerView`, and `moment` (false until task 29).
    - Tests: `[10.11]` Incident events give `write .gitignore`, `read README.md`, `asks: ...`, decision words, hook name cut at 18 characters; the call's name and its arguments come from two Events and still label both; Windows and POSIX separators; no tool and no target. `P-24 [10.11]` for all generated Event lists and tool shapes, `shortLabel` never throws, is never empty, is at most 40 characters, and is equal on a second call. `P-25 [10.11]` `baseName` never contains a path separator unless the target is a command.
    - _Requirements: 10.11_

- [x] 27. Top bar, load controls and empty state (10.7, 10.10, 10.11, 11.3, 11.4)
  - [x] 27.1 Top bar
    - `TopBar` with the wordmark mark, session title and meta, styled Open, Sample select that shows the loaded sample, Options disclosure holding Format and "Try as ACP stream", `Wards` and `Source` links (`app/links.ts`), and the narrow "Open menu" toggle. `LoadControls` keeps its labels `Sample` and `Format`. Old `.load-controls` and `.summary` markup is replaced; `SessionSummary` keeps its heading id, `ProvenanceBadge`, `formatText` and `countsText`.
    - Tests: `[10.10]` the file input is visually hidden and its label is a button-like element; `[10.11]` after loading a sample the Sample select value equals the sample id, and for a dropped file it is empty; `[10.7]` provenance, format and counts are in the header; `[11.3]` every control has a name; links have the right `href`; the narrow toggle and the group are both in the DOM; `aria-expanded` follows the toggle.
    - _Requirements: 10.7, 10.10, 10.11, 11.3_
  - [x] 27.2 Welcome panel and drop target
    - `Welcome` as designed; `is-empty` class; the full-page overlay stays in the DOM but CSS hides it while the Welcome panel is shown (`.app.is-empty`).
    - Tests: `[1.12]` "Open the Incident" loads the same result as choosing the sample; "Open a log file" is a real file control; other samples are listed with provenance; `is-empty` is set before a load and cleared after; drag-over adds the active class (and the existing overlay test still holds with a session open).
    - _Requirements: 1.6, 3.3, 10.10, 11.4_

- [x] 28. Timeline chips and jump group (10.9, 10.11, 4.4, 4.6, 4.7, 10.5)
  - [x] 28.1 Chip Marker, turn rules, gap ticks and the jump group
    - A source check bans emoji, arrows and shape glyphs in `src/` (`test/no-glyphs.test.ts`); the old text glyphs of the Marker and the gap ticks go in this task.
    - `SLOT_PITCH = 144`, the lane token, the `Marker` component with icon, order, actor icon with hidden word, Short label, state words, `moment` tag slot; turn boundaries as rules with "turn N" labels; gap ticks with icon and words; the transitions on Cursor and selection in the `no-preference` block; the segmented jump group with `kbd` hints and the one-row icon version at narrow widths (accessible names unchanged).
    - Tests: `[10.11]` each chip has an icon, `.marker-top` with the order, `.marker-kind` with the Short label; `[4.4]` cursor and selected classes coexist on one chip and the state words are `cursor` and `selected`; `[4.6]` unrecognized and request chips differ by class and icon; `[4.7]` unresolved shows `open`; `[11.7]` no chip text is a bare letter; the existing keyboard, pointer and virtualisation tests pass with the new pitch; `[13.11]` the jump group exposes four buttons with names.
    - _Requirements: 4.4, 4.6, 4.7, 10.5, 10.9, 10.11, 11.7_

- [x] 29. The Moment and the deep link (10.12, 12.7)
  - [x] 29.1 Moment callout and `?sample=&event=`
    - `moment` on `SampleInfo` (from Core's `moment`; null for Autopsy samples), `momentEvent` in the view model, the callout with "Go to it", the `moment` tag on the chip, `parseDeepLink`, the once-only read in `App`, and the notice for an unknown sample id.
    - Tests: `[10.12]` the Incident shows "The moment: the .gitignore write that adds /.kiro/", "Go to it" puts the Cursor and selection on the tool call whose Source pointer is the Moment's and the chip carries the tag; a sample without a Moment shows no callout; `parseDeepLink` accepts, trims nothing, and rejects empty, repeated, over-long and non-string input; `[10.12]` `?sample=incident-gitignore&event=tool-0004` opens with the Cursor on that Event; an unknown event id leaves the Cursor on the first Event; an unknown sample id shows a notice; the URL is read once (a rerender does not reload). `P-26 [10.12]` for any query string `parseDeepLink` never throws and returns only strings of at most 200 characters or null.
    - _Requirements: 10.12, 12.7_

- [x] 30. Drawer header, fields and source block (10.13, 6.3, 6.14)
  - [x] 30.1 Tokenizer and copy button
    - `session/tokenize.ts` and `CopyButton`, with the scanner allowance for `clipboard` in that file only.
    - Tests: `P-27 [6.3, 10.13]` for any string the runs concatenate to the input, never throw, and are linear (a 1 MB line finishes inside a time budget measured in the test with a generous bound); keys and values get different classes in a sample record; a non-JSON line is one plain run; `[10.13]` the copy button writes the exact raw text (the clipboard is stubbed in the test) and reports success or failure; the scanner test allows `clipboard` in `CopyButton.tsx` and flags it anywhere else.
    - _Requirements: 6.3, 6.14, 10.13_
  - [x] 30.2 Drawer header and field list
    - Header with kind icon, order, Short label as `h2#drawer-heading` (`#13 write .gitignore`), actor and decider as words with icons; the two-column definition list (tool, target, outcome, decider, time or "time unknown", Source pointer); the Source record block built from tokens.
    - Tests: update the heading expectation in `drawer.test.tsx` to `#order <Short label>`; `[10.13]` the field list has the labelled values for a tool call, a request and an outcome; `[6.6]` an unknown decider never reads as user or policy; `[6.14]` hostile text renders as text in the new block; the raw text of the block equals the line from `lineAt`.
    - _Requirements: 6.1, 6.3, 6.5, 6.6, 6.14, 10.13_

- [x] 31. Decision trail, issues and responsive layout (10.1 to 10.8, 7.3)
  - [x] 31.1 Rows, panels and the body grid
    - Trail rows with decider icon and word, answer tone and the violet hatched "nobody could answer" tone; issue rows with icons; panel headers; the 1100 px grid with the app as tall as the window and panels scrolling inside; the stacked layout below 1100 px; the narrow top bar and jump row; the empty-state layout.
    - Tests: `[7.3]` rows still show request, answer, gated tool and decider as words; `[11.7]` unresolved and cancelled rows say so in words; `[10.4]` the DOM holds the same controls and regions at any width (no `matchMedia`, no `innerWidth`); the 44 px target rule still holds (`checkTarget`); the raw view still wraps (`checkRawWrap`).
    - _Requirements: 7.3, 10.1 to 10.8, 11.7_

- [x] 32. Smoke test and screenshots (10.14, 13.12)
  - [x] 32.1 Extend `e2e/smoke.spec.ts`
    - Keep the 1280x800 and 390x844 checks (updated for the new controls). Add the screenshot run of 10.14: empty state, Incident with the Cursor on the Moment, and the tour with a permission request selected, at 1920x1080, 1536x864 (device scale 1.25), 2560x1440 and 390x844, into `test-results/screens/`. Check no horizontal scroll at each size and that the Cursor Marker is inside the viewport. Update `e2e.test.ts` repo check for the new file names.
    - _Requirements: 10.14, 13.12_

- [ ] 32a. Real sample (replay-core task 49; 3.11, 3.12, 10.11, 10.12, 10.14)
  - Load Core samples through `loadSampleText`; rename the label to `real, sanitized`; the plain-words moment callout; the hook short label up to the first colon; deep link test; add the real sample's Moment to the screenshots.
  - _Requirements: 3.11, 3.12, 10.11, 10.12, 10.14_

- [ ] 33. Final checkpoint
  - Run root `npm test`, `npm run build`, `npm run check:dist -w apps/autopsy`, `npm run scan -- --all` and `npm run e2e:smoke -w apps/autopsy`. Look at the saved screenshots. Update `MANUAL_CHECKLIST.md` for the new controls. Confirm no file or token comes from `apps/wards`.

## Review pass (tasks 34 to 39)

Added after a reviewer used Autopsy at 1920x1080 and 390x844 on the hero samples. Requirements 3.13, 5.13, 6.16 to 6.19, 10.16 to 10.18, 11.9 and 11.10. The reviewer's dark theme is not taken: the two apps stay two products (`product.md`). Committed by the agent, locally, one commit for each task, after the spec commit. Task 34 needs replay-core task 53. After each task: `npm test`, `npm run e2e:smoke` in both apps, `npm run scan -- --all`. Wards keeps its five requests and its divergence point for the Incident.

- [x] 34. One call in the Drawer (needs replay-core 53; 6.16)
  - Show the folded call's `args` as Arguments and list the contributing records, each with its pointer, status and a control that shows its source line. The Timeline, the Linked events, the labels and the Moment use the one call Event; update the tests that counted the two cards.
  - _Requirements: 6.16, 4.1, 10.12_
  - Tests: the Incident's Moment shows `/.kiro/` in its Arguments, one Marker for the call, and two listed records (the announcement and the update, not the result) with their stream indexes; each control shows its line (equal to `lineAt`); a call with no updates lists one record; `Go to it`, the deep link and the callout still land on the call; hostile text in an update stays text (6.14); `P-14` and the Decider properties still hold on the folded Events.

- [x] 35. Long values and where a jump lands (5.13, 6.17)
  - A `LongText` block (real line breaks, mono, 12 lines, `Show all (N lines)` and `Show fewer`) for string values of Arguments and other fields; the same limit by height for the Source record block; scroll reveal that puts the Cursor's Marker at 40 % of the visible track (`nav/window.ts` function with a test).
  - _Requirements: 5.13, 6.14, 6.17_
  - Tests: a 40-line value shows 12 lines and the button `Show all (40 lines)`, then all lines and `Show fewer`; escaped `\n` never appears for a value with line breaks; a 12-line value has no button; hostile markup stays text; the pure function places a target at 40 % of the track, clamps at the start and the end, and does not move a Marker that is already within 30 to 50 %; a property: for any target and track the result is in range and the target is inside the window. The e2e of task 39 checks it in a browser.

- [x] 36. A first Event on load; focus rings; the Options popover (6.18, 11.9, 11.10)
  - Select the first Event when a session loads (a deep link wins); draw focus rings only for `:focus-visible`; close the Options popover on outside click, Escape and sample change.
  - _Requirements: 6.18, 6.13, 11.2, 11.9, 11.10_
  - Tests: after a load the Drawer heading is `#0 ...` and the empty text is gone; a session with no Events still shows the empty state; the deep link event wins; after a sample switch the file name heading has focus and no ring (the static CSS test finds no `:focus` rule that draws an outline without `:focus-visible`); the popover closes for each of the three triggers and Escape returns focus to its button.

- [x] 37. Words (6.19)
  - Hook runs read `Hook fired: <name>`; the tool-name source moves under a details disclosure of the Drawer; the marker and the accessible names keep their text.
  - _Requirements: 6.19, 11.3_
  - Tests: the explanation of a hook run for a named and an unnamed hook; no `name source:` text outside the details; the details hold it for the three name sources.

- [x] 38. Narrow screens and the landing card (3.13, 10.16)
  - The Timeline is not sticky (it scrolls away with the page); the menu button is named `Menu`; the landing card and the select show the four hero samples and a `More samples` disclosure for the rest.
  - _Requirements: 3.13, 10.4, 10.5, 10.16, 11.3_
  - Tests: the static CSS test finds no `position: sticky` for the timeline region in the narrow block; the menu button's name is `Menu` and no menu item is named `Menu`; the hero samples are in order and visible, the others are inside a closed disclosure and still reachable with the keyboard; the select lists all samples; the 44 px target rule holds.

- [x] 39. Spacing at 1920x1080, e2e checks and screenshots (10.17, 10.18)
  - Tighten the Drawer's vertical spacing; extend `e2e/smoke.spec.ts` with the checks of 10.18; run `npm run e2e:smoke -w apps/autopsy` to save the Autopsy screenshots again; run `npm run build:site` then `npm run site:shots` for the landing page screenshots. Update `MANUAL_CHECKLIST.md`.
  - _Requirements: 10.14, 10.17, 10.18, 13.12_
  - Tests: the e2e checks of 10.18, including that the Source record's bottom edge is inside the window at 1920x1080 on the Incident's Moment.

- [x] 40. Drawer columns start level (10.19, 10.18)
  - Wrap the Drawer's body in `.col-main` and `.col-side` containers (design: Drawer columns), remove the `grid-row` rule, and add the 1920x1080 checks of 10.19 to `e2e/smoke.spec.ts` (tool call, permission request, tool result, hook run; column 2's first section top within 4 px of the facts list's top; no horizontal overflow). Save the screenshots again.
  - _Requirements: 10.17, 10.18, 10.19, 11.1_
  - Tests: component test for the container order and contents of each kind; the static CSS test finds no `grid-row` on a `.event-view` child; the e2e checks.

- [x] 41. The Session tour agrees with itself (3.14, 13.15)
  - Fix line 7 of `session-tour.jsonl` (the result of `read_file`) so that the result names `read_file` (`"kind":"read","actionType":"read_file"`), keep it synthetic, and update any test that pins its content. Add the all-samples check.
  - _Requirements: 3.6, 3.14, 13.15_
  - Tests: over every Bundled sample, a linked tool result and tool call name the same tool; the Session tour's Drawer for the result reads `read_file`.

- [x] 42. Default record of a folded call (6.20)
  - Add `argumentsRecord` and use it as the initial expanded record in `SourceRecords`.
  - _Requirements: 6.16, 6.20_
  - Tests: the helper over calls with empty, one and several non-empty updates; on the Incident's Moment the expanded line contains `/.kiro/`; a property test: the chosen index is always in range.

- [x] 43. Single-chunk message text and stepper buttons (6.21)
  - Show the text of a one-chunk message or thought; give the stepper buttons their natural width.
  - _Requirements: 6.15, 6.21_
  - Tests: Incident #1 and #14 show their text; the merged #2 still steps; the static CSS test finds no stretching rule for the stepper buttons.

- [x] 44. The name returns to the landing screen (10.20)
  - Make `Autopsy` in the header a button with that accessible name that returns to the empty state.
  - _Requirements: 10.20, 11.3_
  - Tests: with a session open, activating the name shows the sample picker, by click and by keyboard; the heading level and accessible name stay.

- [ ] 45. Focus moves to the summary heading synchronously after a load (11.11)
  - In `App.tsx`, move the focus-after-load effect from `useEffect` to `useLayoutEffect`, so focus is on the summary heading as soon as the loaded session renders. The deferred effect let focus jump away from an element focused right after a load (a CI-only failure of the 10.20 keyboard test). Check the other tests that focus something right after a load, in both apps, for the same race.
  - _Requirements: 11.5, 11.11, 10.20_
  - Tests: after the load of a sample resolves, the summary heading has focus with no further wait; the 10.20 keyboard test passes 30 runs in a row.

## Notes

- Tasks 1 to 6 are done. Tasks 7 to 11, 13 to 17 and 20 can start in order of the dependency graph, because the Core exports they use are on the branch. Only the parts that need `lineAt` (replay-core 29a) or `DeciderBasis` (replay-core 29c) wait: P-1 in 9.3, the raw record view in 15.1 and 16.1, and `deciders.ts` in 8.3. Task 12 and 23 are checkpoints.
- The earlier G3 item (assumed Core names) is closed: the design and these tasks use the names Core exports.
- Property tests P-1 to P-23 are mapped to tasks 4, 9, 10, 11, 13, 14, 15 and 17. They are not optional because `testing.md` requires them for core invariants, such as deterministic replay (P-14).
- Core exports no arbitraries, so Autopsy writes its own generators (design D3).
- Unit, component and property tests validate behaviour. The Playwright smoke test covers layout in Chromium only.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "2.1", "2.2", "2.3", "3.1", "4.1", "4.2", "4.3", "5.1", "6.1"] },
    { "id": 2, "tasks": ["5.2", "6.2", "7.1"] },
    { "id": 3, "tasks": ["8.1", "8.2", "8.3"] },
    { "id": 4, "tasks": ["9.1"] },
    { "id": 5, "tasks": ["9.2", "10.1", "11.1"] },
    { "id": 6, "tasks": ["9.3", "10.2"] },
    { "id": 7, "tasks": ["10.3", "11.2"] },
    { "id": 8, "tasks": ["12"] },
    { "id": 9, "tasks": ["13.1", "20.1"] },
    { "id": 10, "tasks": ["13.2"] },
    { "id": 11, "tasks": ["13.3", "14.1"] },
    { "id": 12, "tasks": ["14.2"] },
    { "id": 13, "tasks": ["14.3", "15.1"] },
    { "id": 14, "tasks": ["15.2", "16.1"] },
    { "id": 15, "tasks": ["16.2", "17.1"] },
    { "id": 16, "tasks": ["17.2", "18.1", "19.1", "19.2", "22.1", "22.2"] },
    { "id": 17, "tasks": ["21.1"] },
    { "id": 18, "tasks": ["22.3"] },
    { "id": 19, "tasks": ["23"] },
    { "id": 20, "tasks": ["24.1"] },
    { "id": 21, "tasks": ["24.2", "25.1"] },
    { "id": 22, "tasks": ["26.1"] },
    { "id": 23, "tasks": ["27.1"] },
    { "id": 24, "tasks": ["27.2", "28.1"] },
    { "id": 25, "tasks": ["29.1", "30.1"] },
    { "id": 26, "tasks": ["30.2"] },
    { "id": 27, "tasks": ["31.1"] },
    { "id": 28, "tasks": ["32.1"] },
    { "id": 29, "tasks": ["33"] },
    { "id": 30, "tasks": ["34"] },
    { "id": 31, "tasks": ["35", "36", "37", "38"] },
    { "id": 32, "tasks": ["39"] },
    { "id": 33, "tasks": ["40", "41", "42", "43", "44"] },
    { "id": 34, "tasks": ["45"] }
  ]
}
```
