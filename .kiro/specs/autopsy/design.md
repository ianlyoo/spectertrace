# Design: autopsy

Requirement numbers (for example 5.4) refer to `requirements.md`. Section references such as "replay-core 5.5" refer to `.kiro/specs/replay-core/design.md`. Autopsy is designed against the public entry of `@spectertrace/core` as merged (`packages/core/src/index.ts`). It loads every log with Core's `loadLog` and takes the samples that both apps use from Core's `bundledSamples`, so it has no format detection, adapter choice, fallback or copy of a shared sample. Two promised exports are not on the branch yet: `lineAt` (replay-core task 29a) and the `DeciderBasis` union (replay-core task 29c). The tasks that need them wait, and Autopsy has no app-local replacement for either (13.14). See "Dependencies on core".

## Overview

Autopsy is a static, single-page Preact app in `apps/autopsy`. It loads one Kiro session (a file picked, a file dropped, or a bundled sample), hands the text to Core's `loadLog`, and shows the result as a horizontal timeline, an event drawer, a decision trail and an issues list. It has no rule editor, no results table and no divergence strip (10.2).

Autopsy contains no parsing, reduction or sanitizing logic of its own. It has three kinds of code:

1. **Wiring** between the browser (File, drag and drop, keyboard, pointer) and Core.
2. **Derived views** over Core output. These are pure functions: display items, timeline slots, issues, link indexes, jump targets. They are the only logic Autopsy adds, and they are tested as pure code.
3. **Presentation** in Preact components and CSS.

Design principles, in the style of replay-core:

1. **Core owns the truth.** Cursor, selection and the decision trail come from `reduceTimeline` and nothing else (5.10). Autopsy never recomputes them. The drawer follows the cursor: every navigation action moves the cursor and selects the event under it, through one function, while the two states stay separate in the model (5.10, 5.12).
2. **One pipeline for every entry path.** Picking, dropping and choosing a sample all end in `loadText(text, label, origin)` (1.12).
3. **A failed load changes nothing visible.** The open session stays until a new one is ready (1.9, 1.10, 1.11, 8.11).
4. **The text stays in memory.** The file text is a field of the in-memory session. It is never written anywhere and never logged (2.3, 2.6, 6.3).
5. **Everything is text.** Values from the file reach the DOM only as text nodes (6.14).
6. **No guessing.** Unknown time, unknown decider and unrecognized records are shown as such (4.9, 6.6, 6.12).
7. **One DOM at every width.** Layout is CSS only. No JavaScript chooses between a wide and a narrow tree (10.4, 13.11).

### Research summary

I read the replay-core design, the four steering files and the empty `packages/core/src/index.ts`. `packages/core` currently has a `package.json` (exports `.` to `dist`, `test` script builds first), a tsconfig pair and a Vitest config. I did not search the web. The decisions below rest on the replay-core design and on standard Preact, Vite and Vitest behaviour. Version numbers are chosen and pinned by the task that adds each package. I do not state any here because I have not verified them.

| Finding | Effect |
|---|---|
| replay-core's `reduceTimeline` moves the cursor by event index and selects by `order`. `validateEvents` requires orders 0, 1, 2, … so index equals order. | Autopsy uses event order and index interchangeably and tests the assumption (property 14). |
| Core's text chunks are 83% of a real ACP stream (replay-core 2.2). A merged marker is the normal case, not a corner. | Display items and the merged-member stepper are first-class (4.5, 6.15). |
| Rejected-record excerpts are cut at 200 characters (replay-core 5.1). | The raw view cannot use them. Autopsy keeps the file text and looks the line up by source pointer (6.3, 8.5). |
| `core/package.json` exports only `.` and `npm test` in core builds `dist` first. | Autopsy resolves `@spectertrace/core` to `dist` in dev, test and build. Running autopsy tests alone needs `npm run build -w packages/core` first. The root commands already run core first. |

## Architecture

### Package layout

```
apps/autopsy/
  package.json            name @spectertrace/autopsy, "type": "module", scripts test and build
  index.html              Vite entry; meta Content-Security-Policy (section on enforcement)
  vite.config.ts          base './', esbuild jsx automatic with jsxImportSource preact
  vitest.config.ts        environment jsdom, setup file, include test/**/*.test.{ts,tsx} (never e2e/)
  playwright.config.ts    smoke test config (section "Browser smoke test")
  e2e/
    smoke.spec.ts         the one Playwright test (13.12)
    serve.mjs             static server for dist/ under a sub-path (dev tool, Node only)
  .gitignore              dist/, test-results/, playwright-report/
  tsconfig.json           strict, lib ES2022 + DOM, jsx react-jsx with jsxImportSource preact, types []
  fixtures/
    manifest.json         one entry per sample (provenance, format, covers)
    *.jsonl               samples (session JSONL and ACP stream; both are line-oriented JSON)
  src/
    main.tsx              mounts <App/>
    core.ts               the only file that imports '@spectertrace/core' (re-exports what Autopsy uses)
    app/
      App.tsx             root component, owns useReducer and the loader controller
      state.ts            AppState, AppAction, appReducer (pure)
      view.ts             selectView(state): ViewModel (pure; what components render)
      announce.ts         live-region message builders (pure)
    load/
      loader.ts           controller: sources -> gate -> read -> yield -> build -> dispatch
      gate.ts             size gate (pure)
      samples.ts          Autopsy-only samples: manifest typing and lazy text loaders (import.meta.glob ?raw); the sample list merges them with Core's bundledSamples
    session/
      build.ts            buildSession(text, label, choice, sample): BuildResult (pure, never throws); calls Core's loadLog
      items.ts            display items (from Core's coalesceChunks) and the event-to-item map
      slots.ts            timeline slots (markers and issue gaps)
      issues.ts           Issue list (incl. blank-line entries), ordering, next/previous issue
      links.ts            link indexes and relation lists for the drawer
      describe.ts         marker and event descriptions, kind and actor label tables
      deciders.ts         explanation table typed Record<DeciderBasis, string> (waits on Core's DeciderBasis)
      time.ts             time text
    nav/
      moves.ts            arrow, home, end, pointer hit test (pure)
      jumps.ts            next/previous permission request and issue (pure)
      window.ts           visibleRange and scrollToReveal (pure)
      keys.ts             key bindings table and the shortcut guard (pure)
    ui/
      Header.tsx  LoadControls.tsx  SessionSummary.tsx  NoticeBar.tsx  LiveRegion.tsx  DropOverlay.tsx
      JumpToolbar.tsx  Timeline.tsx  Marker.tsx  VirtualList.tsx
      Drawer.tsx  EventView.tsx  RawRecordView.tsx  LinkedEvents.tsx  MergedStepper.tsx  IssueView.tsx
      DecisionTrail.tsx  IssuesList.tsx  EmptyStates.tsx  ShortcutsHelp.tsx
    styles/
      tokens.css          custom properties (colours, sizes) and nothing else
      app.css             layout and components
  test/
    support/              arbitraries, builders, render helpers, guards (section Testing Strategy)
    repo-checks/          import boundary, manifest, forbidden API scan, dist scan, token contrast
    regressions/          one file per shrunk counterexample (13.8)
    *.test.ts, *.test.tsx, *.prop.test.ts
  tools/
    perf/                 synthetic file generator for the measurement plan; output is untracked
```

- `src/core.ts` is the single place where Autopsy meets Core's API. It re-exports only the names that `src/` uses, with the names that Core exports (see "Dependencies on core"). A check enforces that no other file in `src/` imports Core (12.4, section on the import boundary), and a second check fails if `src/` defines its own `lineAt`, `detectFormat` or `coalesceChunks` (13.14).
- `tsconfig` sets `types: []` so Node globals do not compile in `src/`. Tests use a second config with Node types for reading fixtures (same pattern as core). `e2e/` has its own `tsconfig.json` with Node types.
- Only `preact` and `@spectertrace/core` are runtime dependencies (12.8). `@playwright/test` (the only browser-test dependency), `@testing-library/preact`, `@testing-library/user-event`, `jsdom`, `vitest`, `fast-check`, `vite` and `typescript` are dev dependencies.

### Component tree

```mermaid
flowchart TD
  App --> SkipLinks
  App --> Header
  App --> NoticeBar
  App --> LiveRegion
  App --> DropOverlay
  App --> Main
  Header --> LoadControls
  LoadControls --> FilePicker
  LoadControls --> SampleChooser
  LoadControls --> FormatSelector
  Header --> SessionSummary
  SessionSummary --> ProvenanceBadge
  SessionSummary --> Counts
  SessionSummary --> RunStatus
  Main --> EmptyStates
  Main --> TimelineRegion
  Main --> DrawerRegion
  Main --> SidePanels
  TimelineRegion --> JumpToolbar
  TimelineRegion --> Timeline
  Timeline --> VirtualList
  VirtualList --> Marker
  VirtualList --> GapTick
  DrawerRegion --> Drawer
  Drawer --> EventView
  Drawer --> IssueView
  Drawer --> RawRecordView
  Drawer --> LinkedEvents
  Drawer --> MergedStepper
  SidePanels --> DecisionTrail
  SidePanels --> IssuesList
  DecisionTrail --> VirtualList
  IssuesList --> VirtualList
```

`App` is the only component with state. Every other component takes the view model (or a slice of it) and callbacks as props. DOM order equals visual order at both widths (11.1): skip links, header, notice bar, jump toolbar, timeline, drawer, decision trail, issues list.

### Data flow

```mermaid
flowchart LR
  A[File picker] --> L
  B[Drop] --> L
  C[Sample chooser] --> L
  L[loader.start source] --> G{size gate}
  G -- over limit --> P[oversize notice: load anyway or cancel]
  P -- load anyway --> R
  G -- ok --> R[read text]
  R --> Y[yield to paint loading state]
  Y --> S[buildSession text label choice]
  S -- failure --> F[loadFailed: keep previous session]
  S -- ok --> M[sessionLoaded: appReducer]
  M --> V[selectView]
  V --> UI[components]
```

Steps, in code order:

1. `loader.start(source)` takes `{ kind: 'file', file } | { kind: 'sample', id }`. It stamps a monotonic `token` and dispatches `loadStarted` (1.11). A later token supersedes an earlier one: results with a stale token are dropped by the reducer.
2. **Size gate** (1.10, `gate.ts`): `checkSize(bytes, limit, override)` returns `ok` or `oversize`. Bundled samples are never gated. For `oversize` the loader dispatches `oversize` with `{ label, bytes, limit, source }`. The notice shows both numbers, "Load anyway" and "Cancel". The previous session is untouched. "Load anyway" restarts the pipeline with `override = true` (1.15).
3. **Read.** Files: `await file.text()` (UTF-8 decode in the browser). Samples: a Core sample's `text` is already in memory; an Autopsy sample is `await option.loadText()` (a dynamic `import()` of a `?raw` module from the build, section on samples). A read error dispatches `loadFailed` with `{ label, stage: 'read' }` (1.9).
4. **Yield.** `await nextPaint()` (one `requestAnimationFrame` then one `setTimeout(0)`) so the loading state is on screen before the synchronous parse blocks the main thread.
5. **Load.** `buildSession` calls Core's `loadLog(text, label, format)` with the user's choice (`undefined` for Auto). Core detects the Format, chooses the adapter and falls back to Session JSONL for unrecognized content. Autopsy has no step of its own for any of these.
6. **Build.** `buildSession(text, label, choice, sample)` runs `loadLog`, the validator, `coalesceChunks`, `createTimeline` and all derived indexes inside one `try/catch`. It returns `{ ok: true, session, timeline }` or `{ ok: false, failure }`. It never throws. If the display items from `coalesceChunks` do not partition the events in order, the build fails with code `items-not-partition` (Autopsy does not repair Core output).
7. **Dispatch.** `sessionLoaded` replaces `state.session` and `state.timeline` together, clears selection and the active issue, and sets the cursor to the first event (1.7). The drawer then shows its empty state until the first navigation action (6.13). `loadFailed` leaves them as they were and adds a notice (8.11).
8. After a successful load the app moves focus to the session summary heading and announces the counts (11.5). After a failure it focuses the notice (`role="alert"`).

**Entry-path equivalence (1.12).** All three entry points reach step 3 with a text and a label. Step 4 onward does not know the entry path. The only difference is the `sample` field (provenance, 3.3 to 3.5). The equivalence test compares the session projection that excludes `sample` and `origin`.

**Format selection (1.5, 1.13, 1.14, 9.3).**

- Detection, adapter choice and the fallback are Core's `loadLog` (replay-core 10.11). Autopsy reads `format` and `fellBack` from its result and holds no detection rules (13.14).
- When `loadLog` reports `fellBack`, the session has `formatBasis: 'fallback'` (1.14). The summary says "Format: Session JSONL (assumed, content not recognized)" and the empty or all-rejected state offers "Try as ACP stream".
- The Format selector has four values: `Auto` (shows the format that `loadLog` used when the session was loaded with Auto and was not a fallback), `Session JSONL`, `ACP stream`, `Approval log` (`replay-core` 13). The approval log needs nothing else in Autopsy: its three Event kinds are the ones Autopsy draws, and its Source pointers are lines. Choosing `Auto` passes no format to `loadLog`; choosing one of the others passes it as `format`. Choosing a value rebuilds the open session from the retained text (`rebuild` action in the loader, no file read). It uses the same steps 5 to 7. A failed rebuild keeps the previous session. A new load resets the selector to `Auto`.
- `formatBasis` is `chosen` when the user chose a Format, otherwise `fallback` when `loadLog` reports `fellBack`, otherwise `detected`. It is shown beside the format name so the user can see why that adapter was used.

### State model

The core reducer's `TimelineState` is stored as is. Autopsy adds only what Core does not hold.

```ts
interface AppState {
  session: SessionModel | null;        // immutable, built once per load
  timeline: TimelineState | null;      // core reducer state; null iff session is null
  activeIssue: string | null;          // Issue key whose raw record the drawer shows (rejected records, blank-line entries, warnings)
  load: { phase: 'idle' | 'reading' | 'parsing'; label: string | null; token: number };
  pending: PendingLoad | null;         // oversize prompt
  notice: Notice | null;               // error, ignored files, oversize info
  announcement: string;                // live region text
}

type AppAction =
  | { type: 'loadStarted'; token: number; label: string }
  | { type: 'sessionLoaded'; token: number; session: SessionModel; timeline: TimelineState }
  | { type: 'loadFailed'; token: number; failure: LoadFailure }
  | { type: 'oversize'; token: number; pending: PendingLoad }
  | { type: 'cancelOversize' }
  | { type: 'notice'; notice: Notice }
  | { type: 'dismissNotice' }
  | { type: 'navigate'; eventIndex: number }          // click, drag, arrows, home/end, jumps, trail, links, stepper (5.1 to 5.6)
  | { type: 'activateIssue'; key: string }
  | { type: 'announce'; text: string };
```

`appReducer` is pure. Rules:

- `navigate` is the single place where the cursor and the selection are coupled. It applies Core's `moveCursor` action (`{ type: 'moveCursor', to: eventIndex }`) and then Core's `select` action (`{ type: 'select', order }` with that event's order), both through `reduceTimeline`, and clears `activeIssue`. An out-of-range index is clamped by Core. Hover has no action at all (5.12). Cursor and selected remain two fields of Core's `TimelineState`, as the reducer defines them (replay-core 4.4). To split them later (for example "arrows move the cursor only"), change `navigate` to take a `select: boolean` flag; no component, view or test outside `navigate` and its property would change.
- `activateIssue` for an `unrecognized` issue runs `navigate` to its event (8.6, 6.12). For a `rejected`, `blank-lines` or `warning` issue it runs `navigate` to the issue's anchor event (section on placement) and then sets `activeIssue` (8.5). The anchor event is selected as well, so the "selected is the event at the cursor" rule holds after every jump (13.5); the drawer shows the issue view while `activeIssue` is set. Any later `navigate` clears it.
- `sessionLoaded` with a stale token returns the same state object.
- `loadFailed` and `oversize` never touch `session`, `timeline` or `activeIssue` (property 7).
- Selection is whatever `TimelineState.selected` says. Autopsy keeps no copy.

`selectView(state): ViewModel` is the only function components read. It returns plain data: header fields, the slot list with per-slot flags (cursor, selected, unresolved, issue badges), the drawer model, the trail rows and decider counts, the issues list, the empty-state kind, and the control states (disabled jumps). Because it is pure, properties 14 to 16 run on it without a DOM.

### Raw-text lookup by source pointer (6.3, 8.5)

`SessionModel.text` holds the file text. Every raw view calls Core's `lineAt(text, pointer)` with the Source pointer (an Event's, a rejected record's, a warning's, or one built from the file label, the unit and a line number for a Blank-line entry's range). Autopsy has no line splitter and no index of its own (13.14). Core's `lineAt` follows the replay-core line rules (BOM, CRLF, physical numbering, 1-based `line`, 0-based `stream-index`). `lineAt` is not exported from Core yet (replay-core task 29a, design 5.6). Its signature is taken from that design as `lineAt(text, pointer): string | null`. Tasks that call it wait until Core exports it, and `core.ts` re-exports it then.

The raw view shows the exact returned string. It does not reformat, truncate or redact (6.3). A rejected line over 4 MiB is shown in full; the measurement plan includes one such file to check the cost. For a Blank-line entry the view shows each line of the range in order, one `lineAt` call per line.

Property 1 checks the wiring against the adapters: for every event, `JSON.parse(lineAt(source))` deep-equals `event.raw`, and for every rejected record the line starts with `excerpt`.

### Timeline layout and rejected-record placement

**Items.** `items.ts` calls Core's `coalesceChunks(events)`, which returns one display item for every Event: merged runs of partial `message` Events and singletons for everything else (replay-core 4.10, as extended). Autopsy keeps Core's `DisplayItem` as it is (`kind: 'chunks' | 'event'`, `eventOrders`, `text`, `channel`), derives `merged` as `kind === 'chunks'` with more than one order, takes the Event kind from the first Event of the item, and checks that the items partition the events in order (an Event's `order` equals its index). It does not add or repair items; a violation fails the build (`items-not-partition`). Maps `itemOfEvent: number[]` and `firstEventOfItem: number[]` are built once.

**Slots.** `slots.ts` merges items and issue gaps into one ordered list:

```ts
type Slot =
  | { type: 'marker'; itemIndex: number }
  | { type: 'gap'; issueKey: string };      // one gap per rejected-record issue or blank-line entry
```

Placement rule (5.6): an issue of type `rejected` or `blank-lines` with first position `p` goes immediately after the last item whose last event has `source.position < p`, and before the next item. With no earlier item, it goes first. A blank-line entry is one gap, placed by its first line. Positions are compared as physical line indexes (so `line` and `stream-index` use the same scale). Order inside one gap run follows position.

**Geometry.** (Superseded by "Visual system": the pitch is now 144 px.) Every slot has the same pitch: 44 CSS px wide, 96 px high lane. One constant serves both widths, which satisfies the 44 by 44 target (10.5) and keeps the virtual list arithmetic trivial (`left = index * 44`). 5,000 events are 220,000 px wide, below browser limits.

**Marker content** (4.2, 4.3, 4.6, 4.7, 11.7). Each marker shows, as text and shape:

| Part | Content |
|---|---|
| Top | order number (`#12`), and `×n` for a merged item (4.5) |
| Middle | kind glyph (a CSS shape that differs per kind) |
| Bottom | kind label: `prompt`, `say`, `think`, `call`, `result`, `ask`, `answer`, `hook`, `usage`, `turn`, `unrec.` |
| Edge band | actor letter and word via `title`: `U` user, `A` agent, `H` hook, `P` policy, `?` unknown |
| States | unresolved request: hollow shape plus text `open`; unrecognized: dashed outline plus `?` glyph; permission request: diamond; cursor: heavy outline plus a caret below; selected: filled band plus `●` text in the accessible name; rejected gap: `✕` and `rej.`; blank-line gap: `␣` and `blank ×n` |

Colour is used as a secondary cue only. `describe.ts` has total tables `KIND_LABEL`, `KIND_SHAPE`, `ACTOR_LETTER` typed as `Record<EventKind, …>`, so a new Core kind is a compile error, and a test checks the tables have no empty entries (4.3).

**Accessible model.** The strip is a `role="listbox"` with `aria-orientation="horizontal"`, a name, one tab stop, and `aria-activedescendant` set to the cursor marker. Each marker is `role="option"` with `aria-selected` for the selected event and an `aria-label` from `describeItem`: "Event 12 of 340, tool call by agent, read_file" plus "merged 17 events", "no answer recorded" or "followed by 2 issue entries" where they apply. Each marker and the drawer heading carry a `data-event-order` attribute (used by the smoke test). Gap ticks (rejected records and blank-line entries) are pointer shortcuts to the matching entry of the Issues list. They are `aria-hidden` and not focusable. Their keyboard and screen reader equivalent is the Issues list and "next issue" (11.1). Events with unknown time show no time (4.9).

**Virtualization (4.8, 4.10, 8.12).** `VirtualList` is one component for the horizontal timeline and the two vertical lists. It renders only the slots in `visibleRange(scrollOffset, viewportSize, pitch, count, overscan, mustInclude)`, inside a spacer of full length. `mustInclude` is the cursor slot, so `aria-activedescendant` always points at a mounted node. `scrollToReveal(offset, viewport, pitch, index)` returns the smallest offset that shows `index` fully; the timeline applies it after each cursor change (no smooth scrolling, 11.8). Rows and markers are `memo` components keyed by slot identity, so a cursor move re-renders the old and new cursor markers only. In jsdom, which has no layout, the test setup defines `clientWidth` and `clientHeight` on `HTMLElement.prototype`.

### Keyboard model and focus handling

| Where | Key | Effect |
|---|---|---|
| Timeline (has focus) | Left / Right | cursor to previous / next marker and select its event (5.3). Uses `markerIndex ± 1` mapped through `firstEventOfItem`. |
| Timeline | Home / End | first / last marker, selected (5.4) |
| Timeline | Enter / Space | move to and select the event of the active marker (5.1); a no-op when the cursor already is there |
| Anywhere except text fields | `p` / `Shift+P` | next / previous permission request, selected (5.5) |
| Anywhere except text fields | `i` / `Shift+I` | next / previous issue; selects the event when the target is one (5.6) |
| Lists (trail, issues) | Up / Down, Home / End, Enter | roving focus (one tab stop per list), activate entry |
| Everything else | Tab / Shift+Tab | DOM order |

- **The drawer follows the cursor (D1, 5.1 to 5.6, 6.13).** Click, drag, arrow keys, Home, End, Enter, Space, permission and issue jumps, trail and issue activation, drawer links and the merged stepper all dispatch `navigate`, which moves the cursor and selects the event under it. Pointer hover dispatches nothing (5.12). Cursor and selected stay two states in `TimelineState` (4.4). The model supports a later split by one flag on `navigate` (state model section). The marker UI still marks both states (4.4): they coincide after every action and differ only right after a load, when the cursor is on the first event and nothing is selected.
- **Shortcuts (5.8).** One `keydown` listener on `document`. `shouldHandle(event)` is false when the target is an `input`, `textarea`, `select` or contenteditable element, when Ctrl, Meta or Alt is down, or when the event is already `defaultPrevented`. Letter keys are used because punctuation keys need modifier keys on some layouts. Every jump button shows its key in its visible text and has `aria-keyshortcuts`. A "Keyboard shortcuts" disclosure on the page lists all of them (`ShortcutsHelp`).
- **Disabled jumps (5.7).** A jump with no target is rendered `aria-disabled="true"` with a title "No later permission request". Activating it leaves state unchanged. (`aria-disabled` keeps the button focusable so the reason can be read.)
- **Pointer (5.1, 5.2, 5.12).** `pointerdown` on a marker dispatches `navigate` to it and sets pointer capture for mouse and pen. While the capture is held, `pointermove` maps `(clientX - left + scrollLeft) / 44` to a slot; a marker slot dispatches `navigate` (so the drawer shows each event as the pointer passes it), a gap slot is ignored. A `pointermove` with no capture (hover) is ignored and never dispatches. A `click` handler also dispatches `navigate`, for assistive technology that sends a click without pointer events; repeated `navigate` to the same index leaves the state equal. The timeline sets `touch-action: pan-x`, so touch scrolls natively and moves the cursor by tap and by the jump buttons (10.6).
- **Focus handling.** Moving the cursor never moves focus. After a successful load, focus goes to the summary heading (`tabindex="-1"`). The move runs in a layout effect on the loaded session, so it is done in the same commit as the render and no deferred effect moves focus later (11.11). Activating a linked event in the drawer (6.8) runs `navigate` and then focuses the drawer heading, because the activated button is replaced by the new event's list. Trail and issue entries keep DOM identity across updates (keyed), so focus stays where it is (7.4, 8.5). An oversize or error notice receives focus when it appears.
- **Announcements (5.9, 11.5).** A visually hidden `role="status"` region receives `announce` text: "Event 12 of 340, tool call, agent" after cursor changes (debounced 150 ms so a drag does not flood it), and "Loaded file.jsonl: 340 events, 2 rejected, 1 unrecognized, 0 warnings, 4 blank lines" after a load.

### Responsive layout (10.1 to 10.8)

The page is one grid. Breakpoint 900 px (1100 px since the Visual system); there is no JavaScript layout switch.

| Region | ≥ 900 px (1280 target) | < 900 px (390 target) |
|---|---|---|
| Header | one row: load controls left, summary right (file label, format and basis, provenance, counts, run status) | stacked: controls, then summary; counts wrap |
| Timeline region | full width, fixed height (toolbar 44 px + lane 96 px) | same markup, full width, sticky at the top of the scroll area |
| Body | two columns: drawer `minmax(0, 1fr)`, side column 380 px with decision trail above issues list; each panel scrolls inside itself | single column in DOM order: drawer, decision trail, issues list; page scrolls vertically |
| Section links | present | present (the "Go to" bar jumps to drawer, trail, issues; targets ≥ 44 px) |

- Horizontal page scroll is prevented structurally: grid children have `min-width: 0`; the raw view uses `white-space: pre-wrap; overflow-wrap: anywhere` inside a region with `overflow: auto` (10.8); the timeline scrolls inside its own container (4.8).
- All interactive elements have `min-height` and `min-width` of 44 px (10.5) through one `.target` rule, applied at both widths.
- `selectView` and the components never read `window.innerWidth` or `matchMedia`. A static check bans both, which makes "same controls at both widths" true by construction (13.11).
- On a narrow screen, selecting a marker scrolls the drawer heading into view (`scrollIntoView({ block: 'nearest' })`, default behaviour, no smooth option).

### Visual system (10.9 to 10.15)

Use scene: the morning after, reading what an agent did, often with a colleague at the same screen or a shared recording. Autopsy is a tool in operate mode, for close reading, and it is a light theme only. It is the opposite of Wards on purpose (a bright, exact examination room), and it copies nothing from `apps/wards`: no stylesheet, token name list, icon or component. A check fails if a style file of Autopsy mentions `wards` or if `src/` imports outside the app (12.4).

**Supersedes.** This section replaces these statements of the earlier design: the glyph table and the letter actor band in "Marker content" (text glyphs and bare letters go; kind and actor are told apart by icon, tone and word); the 44 px slot pitch in "Geometry" (now `SLOT_PITCH = 144`, with 44 px as the height floor of every control); the 3 px focus outline (now 2 px, accent, offset 2 px); "no transitions" in "Accessibility" (now 150 to 200 ms on cursor and selection changes, still only inside the `no-preference` block); the 900 px breakpoint of the body grid (now 1100 px). Behaviour, accessible names, keyboard model, the listbox, roving focus and virtualisation stay as they are. `describeMarker`, `markerText` and `KIND_LABEL` stay as pure helpers and keep their tests; the Marker component no longer prints the actor letter.

**Tokens (`tokens.css`, nothing else defines a colour).**

| Role | Token names | Notes |
|---|---|---|
| Surface | `--color-bg` paper white, `--color-panel` one cool-grey step, `--color-hairline` | The hairline is decorative. Borders that carry meaning use `--color-line`, which reaches 3:1. |
| Text | `--color-text` near-black, `--color-muted` grey, `--color-link` | Each is a text pair at 4.5:1 on bg and on panel. |
| Accent | `--color-accent`, `--color-on-accent` | One vermilion "evidence tag" red-orange. Used only for the Cursor ring, the selected underline, the focus ring, the Moment tag, the callout and the drag-over border. Never for kind or decision. |
| Tones | `--tone-call-*`, `--tone-result-*`, `--tone-ask-*`, `--tone-accept-*`, `--tone-reject-*`, `--tone-nobody-*`, `--tone-hook-*`, `--tone-say-*`, `--tone-unrec-*`, each with `fill`, `line`, `ink` | Ink blue, slate, amber, green, red, violet, teal, grey, grey. Fill is quiet, line is the full 1 px border at 3:1 on bg, ink is the text and icon colour at 4.5:1 on its fill. |
| Pairs | `--pair-text-*`, `--pair-indicator-*` | Read by the contrast test as before. Every tone, the accent and the focus ring have a pair. |
| Type | `--font-body` system UI sans, `--font-mono` system mono, `--step--1` to `--step-3` | Base 15 px (the root is `93.75%`, so the user's browser setting still scales it), ratio 1.2, fixed rem steps (no fluid type). Mono only for paths, raw records, ids and stream indexes. `font-variant-numeric: tabular-nums` on orders and counts. |
| Size | `--size-target: 44px`, `--size-topbar: 56px`, `--size-lane`, `--size-side-column`, `--space-1` to `--space-5` | Spacing varies by region; it is not one value everywhere. |
| Motion | `--motion-fast: 150ms`, `--motion-slow: 200ms` | Used only inside `@media (prefers-reduced-motion: no-preference)`, only on Cursor and selection changes. Nothing runs on load. |

**Tones by kind and decision.** A Marker, a trail row and the Drawer header take the tone of `toneOf(event)`: `tool_call` call (ink blue); `tool_result` result (slate); `permission_request` ask (amber; an unresolved one adds the word `open` and a hollow icon, not a new colour); `permission_outcome` accept or answered (green), reject (red), cancelled, unknown or no outcome (violet, hatched); `hook_run` hook (teal); `message`, `prompt`, `usage` say (grey); `turn_boundary` none (a rule, not a box); `unrecognized` unrec (dashed grey border with the warning icon). The hatch is a small SVG pattern in a data URI (`img-src data:` is allowed), because gradients are banned. `toneOf` is a total table typed `Record<EventKind, Tone>` with a function for the outcome decision; a test checks every kind has a tone and an icon.

**Icons (`components/Icon.tsx`).** One component, `<Icon name>`, draws authored inline SVG paths on a 16 by 16 grid with one stroke width (1.5), `fill="none"`, `stroke="currentColor"`, round joins, `aria-hidden`. `ICON_NAMES` is a typed list: one per kind (`prompt`, `message`, `thought`, `tool-call`, `tool-result`, `request`, `outcome-accept`, `outcome-reject`, `outcome-nobody`, `hook`, `usage`, `turn`, `unrecognized`), one per decider (`user`, `policy`, `hook`, `nobody`), the wordmark mark, and the controls (`open`, `chevron`, `copy`, `check`, `jump-*`, `external`). Tables `KIND_ICON: Record<EventKind, IconName>` and `DECIDER_ICON` are total. Where an icon stands alone it sits in an element with an accessible name (`role="img"` and `aria-label`, or a visually hidden word). Actor is shown as the word or as an icon with such a name, never as a bare letter.

**Short labels (`session/labels.ts`, pure).** `buildToolIndex(events)` maps each `toolCallId` to `{ name, target }` by scanning every Event of that call, because the Incident's ACP stream records the tool name on one `tool_call` Event and the arguments on the next. `target` is the first of `path`, `file_path`, `filePath`, `file`, `command`, `pattern`, `query`, `url` found in the arguments, or the permission trigger's resource. `shortLabel(event, index, turn)` returns:

| Kind | Label |
|---|---|
| `tool_call` | `<tool word> <target base name>`: `write .gitignore`, `read README.md`, `run npm run clean` |
| `tool_result` | `<tool word> ok` or `<tool word> failed`, or `<tool word> result` when no success flag was recorded |
| `permission_request` | `asks: <tool word> <target base name>`; with no tool, `asks: <question>` |
| `permission_outcome` | the decision word: `accepted`, `rejected`, `answered`, `unknown`, and `nobody answered` for `cancelled` |
| `hook_run` | the hook name, cut to 18 characters with an ellipsis; `hook` when there is none |
| `message` | `say` or `think` (as now); `prompt`, `usage` |
| `turn_boundary` | `turn N` for a start (N counts starts); `end` or `run error` for the others |
| `unrecognized` | `unrecognized` and the record type |

The tool word comes from `toolWord(name)`: names that contain `read`, `view` or `cat` give `read`; `write`, `replace`, `edit`, `create`, `append`, `insert` give `write`; `shell`, `bash`, `command`, `execute`, `run` give `run`; `search`, `grep`, `find`, `glob`, `list` give `search` or `list`; any other name is lower-cased with spaces and underscores read as one word, first word only. The base name is the text after the last `/` or `\`; a target that is a shell command is kept whole. `shortLabel` never throws, never returns an empty string, and returns the same text for the same input. The accessible name of a Marker is still `describeItem`; the label is visible text.

**Marker (chip).** `SLOT_PITCH = 144` CSS px for every slot, a 96 px lane. The chip fills the slot minus a 4 px gap and has, top to bottom, a row with the kind icon, the order (`.marker-top`, tabular numerals, plus `×n` for a merged item) and the actor icon with its word (`.marker-actor`, the word is visually hidden), and a row with the Short label (`.marker-kind`, one line, ellipsis, full text in `title`). The Cursor Marker has a 2 px accent ring (an `outline` with offset 1 px, so it is not a shadow). The selected Marker has a filled accent underline, a full-width 4 px `::after` bar inside the chip, so ring and underline are two different marks (4.4) and both survive on one Marker. The `.marker-state` element carries the words `cursor` and `selected` visually hidden, not glyphs. A Marker for the Moment shows a small accent tag with the word `moment`. A turn boundary is a vertical rule with its label ("turn 1") above it, not a box. An `unrecognized` Marker has a dashed grey border and the warning icon. A rejected-record or blank-line gap is a small dashed tick with the warning icon and the words `rejected` or `blank ×n`. Chips use `min-height: 44px`, so touch targets keep their size (10.5).

**Top bar (`TopBar`).** One row, 56 px, at 1100 px and wider: the wordmark (authored SVG mark and the `h1` "Autopsy"), then the open session as the title (`h2#summary-heading`: the file name; then the provenance tag, the format, and the counts of 8.1 in muted text), then on the right "Open" (a styled `label` that wraps the visually hidden file input; the label shows the focus ring through `:focus-within`), the Sample select (a `select` with `appearance: none` and a chevron icon; its value is the loaded sample's id, so it shows the open sample, and it shows "Choose a sample" when the open file is the user's own or nothing is open), an "Options" disclosure (`details`) that holds the Format select and "Try as ACP stream", a link "Wards" (`../wards/`) and a link "Source" (`REPO_URL`, one constant in `app/links.ts`). Below 1100 px the controls sit in a group that a button named "Open menu" (visible text "Open") shows and hides; the button is hidden by CSS from 1100 px, so the DOM holds the same controls at both widths (13.11). At 390 px the bar is the wordmark and that button on one row, with the title under them; the provenance tag, format and counts wrap on a line under the title (10.7). The Sample select stays a real `select` with the label "Sample", so keyboard and screen readers keep the native list; only the closed control is restyled.

**Empty state (`Welcome`).** While no session is open, `.app-main` has the class `is-empty` and CSS shows one centred panel and hides the Timeline, Drawer and side panels (they stay in the DOM so skip links and landmarks keep their targets). The panel holds two sentences on what Autopsy is for, a primary button "Open the Incident" (the bundled Incident sample, found by `INCIDENT_ID`, with the first sample as a fallback), a secondary "Open a log file", and the other samples as quiet link-style buttons with their provenance. A wrapper with a dashed hairline border is the drop target and turns accent on `dragenter`; while it is shown CSS hides the full-page overlay (the overlay still covers the page when a session is open, as 1.6 requires).

**Timeline region.** Full width. Header row: the "Timeline" heading, the jump group (a compact segmented control of four buttons with solid borders and their `kbd` hints, still named as before; at 390 px it is one row of four icon buttons, the visible text hidden and the accessible name kept), and the shortcuts disclosure. When the sample has a Moment, a one-line callout sits above the lane: "The moment: <description>" and a "Go to it" button. "Go to it" calls `navigate` with the Moment's Event. The Moment's Event is the Event whose Source pointer equals `moment.source`; if none does, the first `tool_call` with `moment.toolCallId`; if neither exists the callout is not shown (Core's own check keeps this from happening).

**Deep link.** `parseDeepLink(search)` (`load/deeplink.ts`, pure) returns `{ sample, event }` from `?sample=<id>&event=<tool call id>`, each only when it is a non-empty string of at most 200 characters. `App` reads `location.search` once, in the effect that runs at mount (a test passes the string as a prop). If `sample` names a bundled sample, it loads it. When that load ends and `event` names a tool call in the session, the Cursor moves to the first `tool_call` Event of that call and selects it. Unknown ids are ignored with a notice ("No sample named ...") and nothing else changes. No storage, no history write, no network. The Wards link can point here later (`../autopsy/?sample=incident-gitignore&event=tool-0004`).

**Drawer.** At 1100 px and wider the body is two columns under the Timeline: the Drawer, and a 380 px column with the Decision trail above the Issues list. The app is as tall as the window and each panel scrolls inside itself, so no half of a 1080 px screen stays empty. The Drawer header shows the kind icon, the order, the Short label as the heading (`h2#drawer-heading`, text `#13 write .gitignore`, `data-event-order` as before), and the actor and the decider as words with icons. Under it a two-column definition list of the useful fields: tool, target, outcome, decider, time (or "time unknown") and the Source pointer; the existing sentence, facts, request details, linked events, merged stepper and warnings stay and use the same list style. "Source record" is last: a mono block with wrapped lines (`pre.raw-view`), JSON keys in the muted colour and values in the text colour, and a copy button. The colours come from CSS classes (`tok-key`, `tok-string`, `tok-number`, `tok-literal`, `tok-punct`), because the CSP allows no inline styles.

**Drawer columns (10.19).** `.event-view` holds the explanation, then two containers in DOM order: `.col-main` (facts, request or outcome details, warnings, merged stepper) and `.col-side` (linked events, then the records or the Source record). Below 1400 px `.event-view` is one column and both containers stack, so the order is the one a reader gets. From 1400 px it is `grid-template-columns: 1fr 1fr; align-items: start` with the explanation across both columns (`grid-column: 1 / -1`) and the containers in row 2, so column 2 starts level with the facts list however tall column 1 is. Each container is a one-column grid with the Drawer's gap. No item carries a `grid-row`.

**Default record of a folded call (6.20).** `argumentsRecord(event)` (pure, in `session/links.ts` next to the other Drawer helpers) returns the index in the list `[call, ...updates]` of the last part whose record carries non-empty input, and 0 when none does. This is the same rule Core's fold uses for `args` (the last non-empty one, else the first). A part's input is `raw.data.update.rawInput` of its source record (`event.raw` for part 0, `update.raw` for the others). A missing value, null, a non-object and an object with no keys are empty. `SourceRecords` starts with the set `{argumentsRecord(event)}`.

**Single-chunk messages (6.21).** `Drawer` shows the `Merged text` block for any message or thought event, with `LongText` over its own text; the stepper buttons are shown only when `merged.of > 1`. The stepper buttons sit in a flex row with `width: auto`.

**Brand (10.20).** `TopBar` renders the name as a button in the `h1` (`<h1><button class="brand-link">Autopsy</button></h1>`) that calls `onHome`. `App` handles it by returning to the empty state (the state of a fresh page, no session, the URL search cleared) through the same reset the loader uses.

**Source tokenizer (`session/tokenize.ts`, pure).** `tokenizeRecord(text)` splits the raw line into `{ cls, text }` runs for display only. The runs concatenate to exactly the input for any string (the raw record is never changed, 6.3). A string literal followed by optional blanks and `:` is a key; other strings are values; numbers, `true`, `false`, `null` and punctuation get their own classes; anything else, and a line that is not JSON, is one plain run. It scans left to right with no regular-expression backtracking, in linear time, and never throws. A line longer than 20,000 characters is not tokenized (one plain run), so a very long line stays cheap.

**Copy button.** `CopyButton` writes the exact raw text with `navigator.clipboard.writeText` and shows "Copied" for the next render, or "Copy failed" when the call is missing or rejects. It is the only place `src/` uses the clipboard. The forbidden-API scanner allows the word `clipboard` in `CopyButton.tsx` only, and nowhere else. Nothing is stored or sent.

**Decision trail rows.** Each row has the decider icon and word (`user`, `policy`, `unknown`, or for an unresolved or cancelled entry `nobody`), the answer word, the gated tool's Short label and the question. The tone follows the answer; "nobody could answer" and unresolved rows use the violet hatched tone.

**Browser surfaces.** `::selection` uses the accent at a tint with the text colour kept; `caret-color` and `accent-color` are the accent; `scrollbar-color` and `::-webkit-scrollbar` use panel and line tokens; `::placeholder` uses `--color-muted`; the focus ring is `:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px }`; `color-scheme: light`. The file input is visually hidden, never shown.

**Bans, enforced by a CSS check.** No `gradient(`, no `box-shadow` with a blur radius, no `backdrop-filter` or `filter`, no one-sided border wider than 1 px, no emoji or pictographic character in `src/`, no `font-family` outside the two tokens, no colour literal in `app.css`. Spacing and the 2 px accent ring are the only exceptions to the 1 px line rule.

**Screenshots (10.14).** The smoke test saves each screenshot under `test-results/screens/` (git-ignored; never committed): `empty`, `incident-moment` (Incident loaded, "Go to it" pressed) and `permission` (the first permission request of the synthetic tour selected), at 1920x1080, 1536x864 with device scale factor 1.25, 2560x1440 and 390x844. The test also checks no horizontal page scroll at each size, as before.

### Drawer content (Requirement 6)

`Drawer` shows exactly one of: the empty state (6.13, only before the first navigation action after a load), the event view (an event selected, which after any navigation action is the event at the cursor), or the issue view (`activeIssue` set).

**Event view**, top to bottom:

1. Heading with kind label and order, and a plain-words summary from `explainEvent(event)`, an exhaustive switch over `EventKind` that ends in a `never` check. Example: "The agent called read_file." The sentence uses only fields in the event (6.1).
2. Facts list: kind, actor, time (`time.known` ? ISO-8601 UTC text from `new Date(epochMs).toISOString()`, which has no locale dependence : "time unknown", 4.9), order, tool name with its source (`ide-tool-name` or `acp-title`, 6.2), tool arguments as pretty-printed JSON text. For a hook run: hook name, action type and status, each as recorded or "not recorded"; the chip label is the hook name cut to 18 characters.
3. Source pointer: "file.jsonl, line 12" or "file.jsonl, stream index 11 (0-based)", naming the unit (6.4).
4. For a permission request: interaction type, question, options, round, and the recorded trigger (capability, resource, matched rule), each as text. If `resolved` is false: "No answer was recorded." (6.9). If `gatesOrder` is null and the interaction is not `tool_approval`: "This request gates no tool call." with no warning style (6.11). If a Core warning has this source pointer, show it (6.10).
5. For a permission outcome: decision, selected option, option kind, applies-to, and the **Decider block**: the value (`user`, `policy`, `unknown`), the `deciderBasis` code, and the plain-words explanation from `deciders.ts` (6.5). For a request, the block shows the paired outcome's decider, or "no answer recorded".
6. Linked events by relation (6.7, 6.8), as buttons.
7. For a member of a merged item: "Part k of n" with Previous and Next buttons that run `navigate` to the neighbouring member (6.15; the cursor stays on the same marker), and the merged text built by concatenating the members' `data.text` (Autopsy does this itself; it does not depend on Core's `text`).
8. Raw record view: "Source record, line 12 of file.jsonl" and a `<pre>` with the exact line text (6.3).

**Decider explanations.** `deciders.ts` exports `DECIDER_EXPLANATION: Record<DeciderBasis, string>`, typed with Core's exported `DeciderBasis` union. A new member in Core is a compile error until it has a sentence (6.5). There is no runtime fallback. Today's members (replay-core 5.5) are `ide-option-selected` ("The IDE recorded an option being selected in a prompt shown to the user. The log has no field that names who chose, so 'user' is inferred from the record kind.") and `acp-no-decider-field` ("This log has no field that says who answered."). The approval log adds `approval-reviewer-recorded` ("The approval log names the reviewer who decided, so the decider is the person the log records.") and `approval-no-answer` ("The approval log records that nobody answered the review, so no one decided."). A test checks every table entry is a non-empty sentence.

When `decider` is `unknown` the block says "unknown" and the explanation. The text never contains "user decided" or "policy decided" (6.6). The check is on the rendered text (property 16).

**Linked events** (`links.ts`). Built once per session from `toolCallId`, `gatesOrder`, `requestOrder`:

| Selected | Relations listed |
|---|---|
| permission request | gated tool call; its outcome; the tool result for that call |
| permission outcome | its request; the tool call it gates |
| tool call or result | its permission requests; their outcomes; the tool result (or the call for a result) |

The tool-call-to-result relation is derived by matching `toolCallId` (the contract has no direct link). Output lists are sorted by event order, never by `Map` iteration order.

**Issue view** (rejected record, blank-line entry or warning): heading "Rejected record", "Blank lines" or "Warning", source pointer, reason, class, and the raw line text from Core's `lineAt` (8.5). For a blank-line entry the heading reads "Lines 5 to 9 (5 lines)" (a single line reads "Line 5 (1 line)") and the raw view shows every line of the range. No normalized meaning is shown.

**Text only (6.14).** All values go through Preact text children. A static test bans `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, `new Function` and `srcdoc` in `src/`. Property 18 renders hostile strings and checks that no element was created from them.

### Decision trail (Requirement 7)

`DecisionTrail` renders `timeline.trail` from the core reducer (7.1). It does not filter or sort. Each row shows: the request's order and question or capability, the answer (`accepted`, `rejected`, `answered`, `unknown`, or `unresolved` from `decision`), the gated tool call's name when there is one, and the decider (`user`, `policy`, `unknown`; none while pending) as text (7.3).

- **Counts (7.6).** A line above the list: "user 2, policy 0, unknown 3, unresolved 1". Pending entries (decider `null`) are counted as `unresolved`, so the four numbers sum to the entry count (property 15).
- **Activation (7.4).** Activating an entry moves the cursor to its request's event (or the outcome's event when there is no request) and selects it. The trail entry then shows pending if its outcome lies after the cursor (7.7); the drawer lists the outcome as a linked event, so the user can reach it in one more step.
- **Empty (7.5).** "No permission request at or before the cursor."
- **Performance.** The list is a `VirtualList` with keyed rows, so a trail of thousands of entries costs the visible rows only.

### Issues list and "next issue" (Requirement 8, 5.6)

`issues.ts` builds, once per session, one `Issue` per rejected record that is not a blank line, one per `unrecognized` event, one per Core warning, and one per run of consecutive blank lines:

```ts
interface Issue {
  key: string;                       // 'rejected:<position>', 'blank:<firstPosition>', 'unrecognized:<order>', 'warning:<n>'
  type: 'rejected' | 'blank-lines' | 'unrecognized' | 'warning';
  position: number;                  // physical line index of its source pointer (first line for 'blank-lines')
  lastPosition: number;              // equals position except for 'blank-lines'
  lineCount: number;                 // 1 except for 'blank-lines'
  tier: 0 | 1;                       // 0 = the line itself (rejected, blank-lines, unrecognized), 1 = warning attached to a line
  anchorEvent: number | null;        // event index the cursor moves to
  summary: string;                   // reason and class, or recordType, or warning message, or "n blank lines"
}
```

- **Blank-line runs (8.14).** Core reports a blank line as a rejected record of class `blank` (reason `blank-line`). `issues.ts` takes those records, sorts them by position, and starts a new run whenever a position is not exactly the previous position plus one. Each run becomes one `blank-lines` issue with its first line, last line and line count; a single blank line is a run with `lineCount` 1. Lines are never dropped and never in two runs (property 23). Blank lines do not count as rejected records in the header counts (below), and do not appear as separate `rejected` issues.
- **Order.** Sort by `(position, tier, type rank, original index)`, where the type rank is `rejected` and `blank-lines` 0, `unrecognized` 1, `warning` 2. A warning on an event's line has the same position as that event.
- **Anchor.** `unrecognized`: its own event. `warning`: the event at its pointer if there is one, else the nearest preceding event. `rejected` and `blank-lines` (by first line): the nearest preceding event, or the first event if none, or `null` if there are no events.
- **Effective position of the cursor.** If `activeIssue` is set, the position and order of that issue. Otherwise the cursor event's own position, with tier 0 and rank before every issue on the same line. An unrecognized event's own issue therefore counts as "at" the cursor when the cursor is on it, and is not found again by "next issue".
- **Next / previous (5.6, 5.7).** Next is the first issue strictly after the effective position in the sorted order; previous is the last strictly before. No result: state unchanged and the control shows its disabled reason. A result activates the issue as `activateIssue` does (`navigate` to the anchor, then the issue view for non-event targets). Repeating "next issue" from before the first issue visits every issue exactly once in order (property 12). When there are no events, the cursor stays at −1 and only the issue view changes.
- **List.** A `VirtualList`, scrollable and keyboard operable, no cap on length (8.12). Each row shows type, source pointer, reason and class when present (8.2, 8.3, 8.4). A blank-line row shows "Lines 5 to 9 (5 blank lines)" or "Line 5 (1 blank line)" (8.14).
- **Counts (8.1, 8.7).** The header always shows five numbers: events, rejected records, `unrecognized` events, warnings and blank lines, including "0". Blank lines are counted as lines, not as entries, and are not part of the rejected-record count, so a file's lines equal events plus rejected plus blank lines (8.8).

### Provenance labels and the sample manifest (Requirement 3)

There are two sources of Bundled samples. **Core samples** are the items of Core's `bundledSamples` (replay-core 10.12): samples that both apps use, among them the synthetic Incident (a trusted headless run that appends `/.kiro/` to `.gitignore`). Autopsy reads them from Core and never copies their text, file or id into `apps/autopsy`. **Autopsy samples** are the files in `apps/autopsy/fixtures/`, used by Autopsy only. The chooser lists the Core samples first, then the Autopsy samples.

`fixtures/manifest.json` describes the Autopsy samples only. It is an array of entries:

```ts
type Provenance = 'synthetic' | 'real, sanitized';
interface SampleEntry {
  id: string; name: string; file: string;                     // file is relative to fixtures/
  format: 'session-jsonl' | 'acp-stream';
  provenance: Provenance;
  description: string;
  covers: CoverTag[];                                          // facts the repo check verifies against Core output
  sanitize?: { toolVersion: string; reportCounts: Record<string, number>; reviewNote: string }; // required iff sanitized
}
type CoverTag = 'user-answered-request' | 'unresolved-request' | 'decider-unknown' | 'rejected-record'
  | 'unrecognized-event' | 'hook-run' | 'merged-chunks' | 'run-incomplete' | 'run-error'
  | 'unsupported-schema' | 'user-input-interaction' | 'outcome-without-request' | 'long-line'
  | 'blank-line-run' | 'single-blank-line';
```

- **Core samples.** A Core sample has `id`, `title`, `label` (`synthetic` or `sanitized`), `format`, `fileLabel`, `text`, `kiroVersion`, `description`, `workspaceRoot` and `moment`. Autopsy loads its `text` with `loadLog(text, fileLabel)` like any other text. The chooser shows `title` and the label as one of the two allowed strings (`synthetic`, or `sanitized` written as `real, sanitized`). Autopsy uses `id`, `title`, `label`, `format`, `fileLabel`, `text` and `description`. It does not use `moment` or `workspaceRoot` in this spec, because they serve the permission-checking app. The repo check requires every sample id (Core's and the manifest's) to be unique.
- **Autopsy samples: the first release ships synthetic samples only.** They are written by hand in `apps/autopsy/fixtures/` (structure.md: fixtures live in the owning workspace), reproduce the record shapes catalogued in replay-core section 2, and use invented ids, text and `/workspace/project` paths. At least: one session JSONL (user-answered request, unresolved request, a `user_input` interaction, an outcome without request, one rejected record, one run of three blank lines and one single blank line, one `unrecognized` record, no hook records) and one ACP stream (text chunks, a hook run, a request with `decider: unknown`, diagnostic lines, a `runFinished`). Short extra samples cover `run-incomplete`, `run-error` and `unsupported-schema` as separate small entries. The requirement 3.2 list is covered by the union.
- **Sanitized-from-real samples come later.** Per replay-core 11.3 the maintainer runs the sanitizer tool on a real file outside the repo, reviews and trims it, and adds it with a `sanitize` block. Autopsy's design adds nothing the agent does from real files, and the agent never reads them (data-safety.md).
- **Loading.** For an Autopsy sample, `samples.ts` uses `import.meta.glob('../../fixtures/*.jsonl', { query: '?raw', import: 'default' })`. Each sample becomes a lazy chunk in the build, loaded with `import()` from the app's own assets under `base: './'`. No `fetch` is involved, so the no-network guard (section on enforcement) can stay absolute.
- **Display.** The sample chooser lists `name (provenance)` for each entry (3.3), for Core samples and Autopsy samples alike. While a sample is open, the summary shows a `ProvenanceBadge` with the exact label text, in the header, so it is visible at both widths (3.4, 10.7). A user's file shows no badge (3.5).
- **Lazy Core samples.** A Core sample with `lazy: true` has an empty `text`. `sampleOptions` gives each Core sample `loadText: () => loadSampleText(sample)` (Core's public function), so the loader's existing loading and read-error states cover the dynamic import. The label of a `sanitized` Core sample is shown as `real, sanitized`. The moment callout for the real sample is built from the events: file base name of the Moment's tool call, and the gap in ms to the next hook run. A hook run's Short label is its name up to the first colon, cut to 18 characters.
- **Repo checks** (`test/repo-checks/manifest.test.ts`, using Node `fs` in tests only):
  - every file in `fixtures/` other than `manifest.json` has exactly one entry, and every entry's file exists (3.7, 3.8);
  - no manifest id equals the id of an item of Core's `bundledSamples`, and no file in `fixtures/` has the same text as a Core sample, so a shared sample cannot be copied into the app (3.7, 3.8; needs Core, task 20);
  - every `provenance` is one of the two allowed strings (3.8);
  - every sanitized entry has a `sanitize` block, and `sanitize(text).text === text` using Core's sanitizer (3.10);
  - every Autopsy sample and every Core sample loads through Core's `loadLog` with no throw, `validateEvents` is empty, and the declared `covers` tags are all true of the computed result (13.10);
  - the union of tags covers the 3.2 list and both formats are present (3.1, 3.2);
  - the checker functions are tested against defective temporary directories so that they are known to fail (3.8, 3.10);
  - `node scripts/scan.mjs fixtures` exits 0 (3.9); `npm run scan -- --all` also runs in the Stop hook.

### No-network and no-storage enforcement (Requirement 2)

Four independent layers. A defect in the code has to get past all four.

1. **Browser-level (defence in depth).** `index.html` carries a Content-Security-Policy meta tag: `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'`. GitHub Pages cannot set response headers, and a meta policy covers what the app needs (`frame-ancestors` is not supported in a meta tag and is not relevant here). Components set styles through classes and `element.style` property assignment, which the policy permits. The first build task checks that the built page runs under this policy in Chrome, Firefox and Safari. If a browser needs `style-src 'unsafe-inline'`, the design records the reason before it is relaxed.
2. **Static scan** (`test/repo-checks/forbidden-apis.test.ts`). Fails on these identifiers in `src/` and in `index.html`: `fetch(`, `XMLHttpRequest`, `sendBeacon`, `WebSocket`, `EventSource`, `localStorage`, `sessionStorage`, `indexedDB`, `caches`, `document.cookie`, `serviceWorker`, `BroadcastChannel`, `console.`, `navigator.clipboard`, `<script src="http`, and the HTML sinks of Requirement 6.14. `import(` is allowed only with the sample loader's glob. The scanner function is tested on defective strings.
3. **Runtime guard** (13.4, `test/support/guards.ts`). `installGuards()` replaces `fetch`, `XMLHttpRequest`, `navigator.sendBeacon`, `WebSocket`, `EventSource`, `Storage.prototype.setItem/getItem/removeItem/clear`, `indexedDB`, `caches`, the `document.cookie` accessor and every `console` method with functions that record the call and throw. The guard test then drives full flows: load each sample, pick a file, drop a file, rebuild with each format, navigate by keyboard and pointer, activate every kind of issue, trigger a read error, an oversize prompt and a thrown adapter. It asserts zero recorded calls. Jsdom stubs `Storage` as a real object; the guard wraps its prototype, so a write is caught.
4. **Dist scan** (`npm run check:dist`, run after `build`). Scans `dist/` for absolute `http(s)://` URLs (other than the XML namespace strings that Preact itself contains, which are listed in an allow list with a comment), for `src=` or `href=` values that start with `/` (12.2), for `node:` specifiers and for `require(` (12.6).

Closing the tab holds nothing because there is no storage and no module-level variable holds text; a static check forbids top-level `let` and mutable module state in `src/load/` and `src/session/` (2.5).

### Vite build and GitHub Pages (Requirement 12)

```ts
// apps/autopsy/vite.config.ts
export default defineConfig({
  base: './',
  esbuild: { jsx: 'automatic', jsxImportSource: 'preact' },
  build: { target: 'es2022', outDir: 'dist', sourcemap: false, assetsInlineLimit: 0 },
});
```

- No router, no `history.pushState`, no `hash` handling (12.7). One URL, one page.
- All asset URLs in `dist/index.html` and in chunks are relative (`./assets/...`) so the site works under `/<repo>/` on GitHub Pages (12.2). The dist scan checks it.
- Scripts: `build` = `tsc --noEmit && vite build`, `test` = `vitest run`, `check:dist` and `e2e:smoke` = `npm run build && playwright test` (12.3). Root `npm test` and `npm run build` call `test` and `build`. `test` never invokes Playwright and Vitest's `include` never matches `e2e/` (13.13); a repo check reads `package.json` and `vitest.config.ts` to confirm both. Core builds first because `packages/*` precedes `apps/*`.
- The publish workflow (copy `dist/` to Pages) is outside this spec's code scope; the maintainer decides the deployment mechanism. This spec guarantees a relocatable `dist/`.
- JSX uses Vite's built-in esbuild transform, so no Preact Vite plugin is needed. This keeps the dev-dependency list short.

### Import boundary check (12.4, 12.5)

`test/repo-checks/imports.test.ts` parses every `.ts` and `.tsx` file under `apps/autopsy/src` and `apps/autopsy/test` for import specifiers (`import … from`, `export … from`, `import(`, `require(`) with a small tokenizer function (`findImports(source)`), then applies `checkImports(file, specifiers)`:

- `@spectertrace/core` exactly: allowed only in `src/core.ts` and in tests;
- anything that starts with `@spectertrace/core/`, or contains `packages/core`, `core/src`, `core/dist`: violation;
- any specifier or resolved relative path that contains `apps/wards` or `wards`: violation;
- any relative path that leaves the `apps/autopsy` folder: violation;
- bare specifiers other than `preact`, `preact/hooks` and `@spectertrace/core` in `src/`: violation (12.8). Test files may also use the dev dependencies. Files in `e2e/` may import only `@playwright/test` and Node built-ins (`node:` specifiers), and the deep-path and `wards` rules apply to them too.

`checkImports` has its own tests with defective snippets (12.5). A second check reads `package.json` and requires `dependencies` to be exactly `@spectertrace/core` and `preact`, `@playwright/test` to appear only in `devDependencies`, and `scripts` to include `test`, `build` and `e2e:smoke`. A third check fails if a file in `src/` declares a function or constant named `lineAt`, `detectFormat` or `coalesceChunks` (13.14). A fourth check fails if `src/` mentions `evaluate(`, `diverge(`, `parsePermissions(` (10.2).

### Accessibility (Requirement 11)

- Landmarks: `header`, `nav` (skip and section links), `main`, `aside`. One `h1`. The drawer, trail and issues list are `section` elements with headings.
- Programmatic names (11.3): file picker (`<input type="file">` with a label), sample chooser, format selector, each jump button, each marker (aria-label), each drawer link and each list row. A test queries every button, link, input, select and `[role=option]` and fails on an empty accessible name.
- Focus indicator (11.2): one `:focus-visible` rule with a 2 px accent outline offset by 2 px from the element (see "Visual system"); no `outline: none` without a replacement. A static CSS test checks this.
- Contrast (11.6): all colours come from `tokens.css`. `contrast.test.ts` reads the declared text/background and indicator/background pairs from a comment-free list in the same file, computes WCAG ratios and requires 4.5:1 for text and 3:1 for indicators. No ratio is quoted in this design because the palette is chosen in the first styling task.
- Not by colour alone (11.7): section on marker content; trail and drawer rows write "accepted", "rejected", "unresolved" and the decider as words.
- Reduced motion (11.8): Autopsy uses instant scrolling and its only motion is the 150 to 200 ms change on Cursor and selection ("Visual system"). `app.css` contains any future motion only inside `@media (prefers-reduced-motion: no-preference)`; a static test fails on `transition` or `animation` outside that block.
- Drag alternative (11.4): the file picker and sample chooser are always visible and operable without drag.

### Browser smoke test (13.12, 13.13)

One Playwright test, `e2e/smoke.spec.ts`, runs in real Chromium against the built static site. It is a dev dependency only (`@playwright/test`), has its own script, and is not part of `npm test`.

**Running it.** One-time setup: `npx playwright install chromium` (Playwright does not download browsers on `npm install`, so `npm install` and `npm test` stay offline-safe). Then `npm run e2e:smoke -w apps/autopsy`. The script builds first (`npm run build`), then runs `playwright test`. It tests `dist/`, not the dev server, so it covers the same files that go to Pages.

**Config (`playwright.config.ts`).**

```ts
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  outputDir: 'test-results',                       // git-ignored
  use: { baseURL: 'http://127.0.0.1:4173', trace: 'off', video: 'off' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: { command: 'node e2e/serve.mjs', url: 'http://127.0.0.1:4173/spectertrace/autopsy/', reuseExistingServer: false, timeout: 30_000 },
});
```

`e2e/serve.mjs` is a 30-line Node static server for `dist/` that serves it only under the prefix `/spectertrace/autopsy/` and answers 404 for any path outside it. Because the build uses `base: './'`, the page must work from that sub-path; an absolute asset URL (`/assets/...`) would 404 and fail the test (12.2). The server binds to 127.0.0.1 only, adds no headers, and exits with the test run.

**The test.** A single `test('autopsy smoke')` with a helper `checkAtSize(page, width, height)` run twice, at 1280x800 and at 390x844 (the second via `page.setViewportSize`, then a reload):

1. Open `/spectertrace/autopsy/`. Attach listeners for `pageerror` and `console` messages of type `error`; any of them fails the test at the end (this also catches a Content-Security-Policy violation in Chromium).
2. Choose the first Bundled sample whose manifest provenance is `synthetic` (read from `fixtures/manifest.json` with `node:fs`) through the sample chooser by its accessible name, and wait for the summary heading that carries the counts.
3. Assert no horizontal page scroll: `document.documentElement.scrollWidth <= document.documentElement.clientWidth`.
4. Save a full-page screenshot to `test-results/screens/autopsy-<width>x<height>.png` (`page.screenshot({ path, fullPage: true })`).
5. Focus the timeline listbox, press `Home`, then `ArrowRight` three times (fewer if the sample has fewer markers, never below two presses). After each key, read the order from the active marker's `data-event-order` and assert that the drawer heading's `data-event-order` equals it, and that the order after `ArrowRight` differs from the one before (5.3, 6.13). Assert no horizontal page scroll again after the last key.

**Data safety.** The test loads only a `synthetic` sample, so no real or sanitized-from-real content ever reaches a screenshot. `test-results/` and `playwright-report/` are in `apps/autopsy/.gitignore`, and a repo check fails if either appears in `git ls-files` output. Screenshots are never committed or attached to the spec.

**What it does not do.** It runs Chromium only, so Firefox and Safari (12.6) stay on the manual checklist. It does not time anything (4.10), does not check touch target size (10.5) or wrapping of a long raw line (10.8), and does not measure file-size limits (1.10).

### Measurement and manual checklist (1.10, 4.10)

The smoke test covers 10.3 and 10.4 (no horizontal page scroll with a sample loaded, at 1280 px and 390 px), the screenshots, keyboard stepping in a real browser, and the CSP in Chromium. The manual checklist now holds only what it does not cover:

| Check | Requirement |
|---|---|
| Firefox and Safari: load a sample, step with the keyboard, no console errors, CSP accepted | 12.6 |
| 390 px: measure that each interactive element is at least 44 x 44 CSS px (DevTools device mode) | 10.5 |
| Select the event of the `long-line` sample entry at 390 px and 1280 px: the raw view wraps or scrolls inside its region and the page does not scroll | 10.8 |
| The measurements below (size limit, cursor-move time) | 1.10, 4.10 |

The two figures below cannot be measured in jsdom or by the smoke test, so they are measured by hand on the reference device (Chrome, Apple-silicon Mac, 1280 px viewport) and the results are written into this section by the implementer before sign-off. CI proves the structural bound only.

**Generator.** `tools/perf/make-synthetic.mjs` writes synthetic files from string templates (no real data) into an untracked folder. Variants: session JSONL and ACP stream at 1, 5, 10, 25, 50 and 100 MB; a "many small records" variant with 200,000 lines at about 25 MB; a "5,000 events" variant; and one 20 MB single-line variant to check the raw view and the 4 MiB line rejection. Each has about 20% permission interactions.

**Size limit (1.10).** For each size, load by file picker with DevTools Performance recording and take a heap snapshot after load. Record: time from file chosen to loaded view, longest main-thread task, and JS heap. The limit is the largest size that meets the budget. Proposed budget for the maintainer to confirm: loaded view within 3 s, no single task above 3 s, heap below 1 GB. `MAX_FILE_BYTES` is one constant in `gate.ts`, set from the result. 25 MB stays as the starting value until measured. If the 3 s budget is missed at 25 MB, parsing moves to a Web Worker only if Core's adapters run unchanged there; that is a separate decision and not planned.

**100 ms (4.10).** Load the 5,000-event file. Hold Right Arrow for 30 steps, click 20 distant markers, and run 20 permission jumps, recording the Event Timing interaction duration (keydown or pointerdown to next frame) in DevTools. Pass: 95th percentile ≤ 100 ms over three runs. The design's budget for one cursor move is: render of the old and new marker only (memo), a visible-range recompute, `trailAt` (O(entries)) and a virtualized trail of at most a screenful of rows. CI test `window.test.ts` asserts that with 5,000 events and 1,200 trail entries, the number of mounted marker and row nodes is at most `ceil(viewport / pitch) + 2 * overscan + 1`. Results table (to be filled):

| Check | Result | Date | Build |
|---|---|---|---|
| 1 MB session JSONL / ACP stream, load time, longest task, heap | 65 / 76 ms, no long task, 5 / 5 MB | 2026-11-29 | task 21 build, agent run |
| 5 MB session JSONL / ACP stream | 108 / 113 ms, 84 / 90 ms, 16 / 16 MB | 2026-11-29 | same |
| 10 MB session JSONL / ACP stream | 194 / 197 ms, 171 / 174 ms, 30 / 29 MB | 2026-11-29 | same |
| 25 MB session JSONL / ACP stream (after "Load anyway") | 425 / 496 ms, 367 / 434 ms, 70 / 67 MB | 2026-11-29 | same |
| 200,000 small lines (28.2 MB) | 696 ms, 635 ms, 127 MB | 2026-11-29 | same |
| 50 MB session JSONL / ACP stream (after "Load anyway") | 771 / 886 ms, 707 / 822 ms, 136 / 131 MB | 2026-11-29 | same |
| 100 MB session JSONL / ACP stream (after "Load anyway") | 1536 / 1800 ms, 1440 / 1706 ms, 270 / 260 MB | 2026-11-29 | same |
| 20 MB single line | rejected as an over-long line in 65 ms. Opening its raw view: 801 ms, longest task 586 ms, no horizontal page scroll | 2026-11-29 | same |
| 5,000 events, cursor move (arrow, jump, click, Home/End; 90 moves per run, to next frame) | p95 18.2, 18.0 and 18.2 ms (p50 16.7 ms, max 19.2 ms). Target 100 ms met | 2026-11-29 | same |

**How these were taken.** By the agent, headless Chromium from Playwright 1.65.1 on an Apple-silicon Mac, 1280 x 800, one fresh page for each file. Load time runs from file chosen (from "Load anyway" above 25 MB) until the summary heading shows the new session, longest task from a `longtask` observer, heap from `Performance.getMetrics` after a forced collection. The cursor-move figure is the time from a dispatched key or click until the next frame (`requestAnimationFrame`, then a zero-delay timer), which a 60 Hz display caps near 16.7 ms. This is not Chrome stable with DevTools Event Timing, so the maintainer's sign-off run (checklist below) is still needed. Every size met the proposed budget (view within 3 s, no task over 3 s, heap under 1 GB), so 100 MB is the top of the tested range, not a found limit. `MAX_FILE_BYTES` stays at 25,000,000 until the maintainer confirms the budget and the figure.

### Runtime dependency entry for `tech.md` (12.8)

Text to add to the dependency section of `.kiro/steering/tech.md` (the `preact` entry under "Runtime dependency exceptions", the `@playwright/test` entry as a dev-dependency note). I did not edit that file in this step.

> - `@playwright/test` in `apps/autopsy`, **dev dependency only**, pinned to an exact version recorded when it is added. It is the only browser-test dependency. Autopsy needs one real-browser smoke test for layout (no horizontal page scroll at 1280 px and 390 px), screenshots and keyboard stepping, which jsdom cannot show. It runs only through `npm run e2e:smoke`, never through `npm test`. It never ships in `dist/`, and it needs a one-time `npx playwright install chromium` that is not part of `npm install`. Use it for no other test, and add no other browser-test package.
> - `preact` in `apps/autopsy`, pinned to an exact version recorded when the dependency is added (no range). Accepted in `autopsy` (design, Vite build section). Autopsy needs a component model for a timeline, a drawer and two lists, and hand-written DOM code would be harder to test and to make accessible. Preact is about 4 KB gzipped, has no dependencies of its own, and works with `@testing-library/preact` for component and interaction tests. It is used with `preact/hooks` only. Use no other runtime package in `apps/autopsy` besides `@spectertrace/core`. Do not add a router, state library or CSS-in-JS package. The `tech.md` bullet "No runtime dependencies in `packages/core`" is unchanged; this exception covers the app workspace only.

The "about 4 KB gzipped" figure is Preact's published claim and the build task records the measured size in the bundle report. If the measured size differs materially, correct the entry then.

## Dependencies on core

Autopsy is designed against the public entry of `@spectertrace/core` as merged (`packages/core/src/index.ts`). The names below are the real exports; none is assumed.

**Used now:**

| Export | Used for |
|---|---|
| `loadLog(text, label, format?)` returning `LoadedLog` (`events`, `format`, `fellBack`, `rejected`, `warnings`, `recordsRead`, `runStatus`, `unsupportedSchema`) | Format detection, adapter choice and fallback in one call (1.5, 1.13, 1.14). `format` is `LoadFormat` (`session-jsonl`, `acp-stream` or `approval-log`); `runStatus` and `unsupportedSchema` are `null` for a session file |
| `bundledSamples`, `BundledSample`, `SampleMoment` | Samples that both apps use, including the Incident (3.7) |
| `coalesceChunks(events)` returning `DisplayItem[]` (`kind: 'chunks' \| 'event'`, `eventOrders`, `text`, `channel`), one item per Event | Timeline markers (4.1) |
| `createTimeline`, `reduceTimeline`, `TimelineState`, `TimelineAction` (`moveCursor` with `to`, `step` with `by`, `select` with `order`), `TrailEntry` | Cursor, selection and decision trail (5, 7) |
| `validateEvents` | The partition and contract checks in `buildSession` (8.8) |
| `Event`, `EventKind`, `Actor`, `Decider`, `SourcePointer`, the kind-specific event and data types, `Rejected`, `Warning`, `RunStatus`, `UnsupportedSchema`, `Format`, `LoadFormat` | Types |

`detectFormat`, `parseSessionJsonl` and `parseAcpStream` are exported but Autopsy does not call them: `loadLog` does. `sanitize` is used only in repository checks, which may import Core directly (the import boundary allows Core in tests).

**Field names in use:** `rejected[i]` is `{ source, reason, class, excerpt }` with `class` one of `blank`, `malformed`, `diagnostic`, `unsupported`; a blank line has class `blank` and reason `blank-line`. `warnings[i]` is `{ source, code, message }`. `runStatus` is `finished`, `error` or `incomplete`. `unsupportedSchema` is `{ found, source }` or `null`. The recorded run error is `data.error` of the `turn_boundary` Event whose `data.boundary` is `run_error`. A permission outcome has `decider` (`user`, `policy` or `unknown`), `deciderBasis`, `requestOrder` and `gatesOrder`.

**Not exported yet (the tasks that need them wait):**

| Export | Core task | Used for |
|---|---|---|
| `lineAt(text, pointer)` | replay-core 29a | Raw record view, issue view, blank-line ranges (6.3, 8.5), property 1 |
| `DeciderBasis` union (today `deciderBasis` is typed `string`) | replay-core 29c | Exhaustive explanation table (6.5) |

Autopsy writes no local stand-in for either (13.14). When Core exports them, `core.ts` re-exports them and any difference from the signatures above is fixed in `core.ts` and the file that uses them.

**Decision D3 (final): Autopsy-local generators.** Core's arbitraries and builders are private to core (replay-core 3.2 and 11.1), and a test-support subpath would break the single-entry rule in structure.md. Autopsy writes its own generators of record text from the documented shapes (replay-core section 2) and builds Events by running the adapters. Requirement 13.8's "where Core provides them" therefore applies to nothing today.

Assumptions about promised behaviour that the tests check (and that a change in Core would break): events from adapters have `order` equal to their index; `createTimeline` accepts any adapter output and throws only on invalid events; the `moveCursor` action clamps and ignores `NaN`; a permission outcome with `decider: 'unknown'` is the ACP default; `raw` is the unchanged parsed source line.

## Components and Interfaces

All interfaces are in TypeScript. Only the shapes that tests and other modules rely on are listed.

```ts
// src/core.ts: the only importer of '@spectertrace/core'
export { loadLog, bundledSamples, createTimeline, reduceTimeline, coalesceChunks, validateEvents } from '@spectertrace/core';
export type { Event, EventKind, Actor, Decider, SourcePointer, TimelineState, TimelineAction, TrailEntry, DisplayItem,
  LoadedLog, LoadFormat, Format, Rejected, Warning, RunStatus, UnsupportedSchema, BundledSample, SampleMoment } from '@spectertrace/core';
// plus the kind-specific Event and data types that the drawer uses (ToolCallEvent, PermissionOutcomeData, and so on)
// added when Core exports them: lineAt (replay-core 29a) and the DeciderBasis type (replay-core 29c)
```

```ts
// load/
type Format = LoadFormat;                         // Core's 'session-jsonl' | 'acp-stream' | 'approval-log'
type FormatBasis = 'detected' | 'chosen' | 'fallback';
type Source = { kind: 'file'; file: File } | { kind: 'sample'; id: string };
function checkSize(bytes: number, limit: number, override: boolean): { ok: true } | { ok: false; bytes: number; limit: number };
interface Loader { start(source: Source, opts?: { override?: boolean }): void; rebuild(choice: 'auto' | Format): void; }

// session/
function buildSession(input: { text: string; label: string; choice: 'auto' | Format; sample: SampleOption | null }):   // calls Core's loadLog
  { ok: true; session: SessionModel; timeline: TimelineState } | { ok: false; failure: LoadFailure };
function buildItems(events: readonly Event[]): readonly DisplayItem[];              // Core's DisplayItem; from Core's coalesceChunks; verified partition
function buildSlots(items: readonly DisplayItem[], events: readonly Event[], gaps: readonly Issue[]): Slot[];
function buildIssues(model: { events; rejected; warnings; items }): Issue[];       // sorted; blank-line runs grouped
function buildLinks(events: readonly Event[]): LinkIndex;                          // relationsOf(order): Relation[]

// nav/ (all pure; return the event index to navigate to, or null for "no change")
function moveByMarker(session: SessionModel, cursor: number, delta: -1 | 1): number | null;
function moveToEdge(session: SessionModel, edge: 'first' | 'last'): number | null;
function nextPermission(session: SessionModel, cursor: number, dir: 1 | -1): number | null;
function nextIssue(session: SessionModel, cursor: number, active: string | null, dir: 1 | -1): Issue | null;
function hitTest(x: number, scrollLeft: number, left: number, pitch: number, slotCount: number): number | null;
function visibleRange(offset: number, viewport: number, pitch: number, count: number, overscan: number, mustInclude: number | null): { start: number; end: number };
function scrollToReveal(offset: number, viewport: number, pitch: number, index: number): number;
function shouldHandle(e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; defaultPrevented: boolean; target: { tagName?: string; isContentEditable?: boolean } | null }): boolean;
```

`nextPermission`, `moveByMarker` and `moveToEdge` return an event index. The component dispatches `{ type: 'navigate', eventIndex }`, and `appReducer` applies Core's `moveCursor` and `select` actions (state model section). Autopsy defines no cursor logic outside these functions, `navigate` and the reducer.

## Data Models

```ts
interface SessionModel {
  label: string;                       // file name or sample name (1.4)
  origin: 'file' | 'sample';
  sample: SampleOption | null;         // provenance only when origin is 'sample' (3.5)
  format: Format;                      // LoadedLog.format
  formatBasis: FormatBasis;            // 'chosen' | 'fallback' (LoadedLog.fellBack) | 'detected'
  detected: Format | null;             // the format when choice is auto and loadLog did not fall back, else null
  text: string;                        // in memory only (2.3, 6.3)
  events: readonly Event[];
  rejected: readonly RejectedView[];   // rejected records that are not blank lines: { source, reason, class, excerpt, position }
  blankRuns: readonly BlankRun[];      // { first, last, count } per run of consecutive blank lines (8.14)
  warnings: readonly WarningView[];    // { source, message, position }
  runStatus: 'finished' | 'error' | 'incomplete' | null;   // ACP only (8.9)
  runError: string | null;
  unsupportedSchema: { found: string } | null;             // (8.10)
  items: readonly DisplayItem[];       // Core's items; a partition of events in order
  itemOfEvent: readonly number[];
  slots: readonly Slot[];
  issues: readonly Issue[];
  links: LinkIndex;
  counts: { events: number; rejected: number; unrecognized: number; warnings: number; blankLines: number };   // blankLines counts lines, not entries
  notes: { noHookRuns: boolean };      // session JSONL with no hook_run events (8.13)
}

// One chooser entry: a Core sample (from bundledSamples) or an Autopsy sample (a manifest entry).
interface SampleOption { id: string; name: string; origin: 'core' | 'fixture'; provenance: Provenance; format: Format; fileLabel: string; description: string; loadText(): Promise<string> }

type LoadFailure =
  | { stage: 'read'; label: string }                  // 1.9
  | { stage: 'build'; label: string; code: string }   // 8.11; code is a violation code or 'adapter-threw', never file content
  ;
type Notice =
  | { type: 'error'; message: string }                // names the file; contains no file content
  | { type: 'ignored-files'; kept: string; ignored: number }   // 1.8
  | { type: 'oversize'; label: string; bytes: number; limit: number };   // 1.10
interface PendingLoad { source: Source; label: string; bytes: number; limit: number }
```

Rules:

- `counts.events` is `events.length`, so merged chunks still count as separate events. `counts.unrecognized` counts events of kind `unrecognized`.
- `SessionModel` contains no function and is not mutated after `buildSession`. `deepFreeze` is applied in tests.
- Error messages are built from the file label and fixed text only. Exceptions' `message` strings are not shown, because a `SyntaxError` message can quote file content.
- The size limit is the constant `MAX_FILE_BYTES` in `gate.ts`, starting at 25,000,000 bytes (Requirement 1.10 uses 25 MB as the starting figure; the measurement plan sets the final value). The message prints both byte sizes in MB with one decimal.
- Time text: `time.known ? new Date(time.epochMs).toISOString() : 'time unknown'`. No locale formatting anywhere in the app.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

**Property reflection.** The prework found these testable-as-property groups. Redundancy removed:

- 1.2 and 1.12 and 13.3 are one property (entry-path equivalence).
- 5.10, 5.11, 7.1, 7.2 and 13.5 share one machinery (view equals reducer, determinism). They stay as one property.
- 4.1, 4.5 and 6.15 all follow from "items partition the events in order", so they are one property.
- 8.2, 8.3, 8.4, 8.1 and 8.7 are one mirror property (issues and counts equal the result).
- 6.5, 6.6 and 13.7 are one decider-fidelity property.
- 5.3 and 5.4 are one navigation property; 5.5 and 5.7 are one jump property; 5.6 and its placement are two (traversal, placement).
- 4.8 and 4.10 (structural part) share the window property.
- 1.9, 1.10, 1.15, 8.11 and the "previous session kept" part of 1.7 are separated: one property for failures and gates (7), one for replacement (8).

Properties run with fast-check at 100 runs minimum, with generators in `test/support/`.

### Property 1: Source lookup returns the file line

*For any* text (valid, truncated, with a leading BOM, with CRLF or LF line ends, with blank and garbage lines) and either adapter, for every Event `e` of the result, `JSON.parse(lineAt(text, e.source))` deep-equals `e.raw`; and for every rejected record `r`, `lineAt(text, r.source)` is a string that starts with `r.excerpt`. Here `lineAt` is Core's export.

**Validates: Requirements 6.3, 8.5**

### Property 2: Label propagation

*For any* file label and text, every Event source and every rejected-record source and blank-line range pointer of the built session carries exactly that label, and the drawer pointer text contains the label and the line number or stream index in the unit of the pointer.

**Validates: Requirements 1.4, 6.4**

### Property 3: Every line is accounted for once

*For any* text, `buildSession` does not throw, `validateEvents(events)` is empty, and every physical line is exactly one of: the source of one Event (counting each member of a merged item), the source of one rejected record, or a member of one Blank-line entry; no line is in two of these. The number of Events plus the number of rejected records plus the blank-line count equals the number of physical lines.

**Validates: Requirements 8.8, 13.6**

### Property 4: Issues and counts mirror the result

*For any* session, the Issues list contains exactly one entry per rejected record that is not a blank line, one per `unrecognized` Event, one per Core warning and one per Blank-line entry, each with its source pointer (a Blank-line entry with its first line), and the five counts shown (events, rejected, unrecognized, warnings, blank lines) equal the number of Events, of non-blank rejected records, of `unrecognized` Events, of warnings and of blank lines, including when they are zero.

**Validates: Requirements 8.1, 8.2, 8.3, 8.4, 8.7, 8.14**

### Property 5: Format detection and override

*For any* text, the built session's `format`, `events`, `rejected`, `warnings`, `runStatus` and `unsupportedSchema` equal those of Core's `loadLog(text, label, format)` called with the same choice (`undefined` for `auto`). With choice `auto` the basis is `fallback` when `loadLog` reports `fellBack` and `detected` otherwise; with a chosen format the basis is `chosen`. Autopsy holds no detection rules; the test checks the wiring only, over generated session-JSONL, ACP stream (with diagnostic lines first) and unrecognizable texts.

**Validates: Requirements 1.5, 1.13, 1.14**

### Property 6: Entry paths are equivalent

*For any* text and label, loading by file pick, by drop and by sample choice yields sessions that are equal in events, rejected records, warnings, items, slots, issues, counts, format and timeline state, ignoring only `origin` and `sample`.

**Validates: Requirements 1.2, 1.12, 13.3**

### Property 7: Failures and gates preserve the open session

*For any* state and any sequence of `loadFailed`, `oversize`, `cancelOversize`, stale-token `sessionLoaded` and `notice` actions, `session`, `timeline` and `activeIssue` are unchanged. *For any* byte size, limit and override flag, `checkSize` returns `ok: false` exactly when `size > limit` and `override` is false, and the oversize message contains both numbers. With `override` true the same source loads.

**Validates: Requirements 1.9, 1.10, 1.15, 8.11**

### Property 8: A new session resets cursor and selection

*For any* prior state and any new session, after `sessionLoaded` the cursor is the first event (or −1 for no events), `selected` is null and `activeIssue` is null.

**Validates: Requirements 1.7**

### Property 9: Display items partition the events

*For any* event list, the display items are non-empty, contiguous, in order, and every event index appears in exactly one item. Every merged item has `merged` true and a count equal to its member count, and stepping through its members with the drawer's Next control visits each member once in order and stops at the last. Slots contain exactly one marker per item, in item order.

**Validates: Requirements 4.1, 4.5, 6.15**

### Property 10: Marker navigation

*For any* session with at least one marker and any starting marker, after each of the following the cursor is a valid event index and the selected event is the event at the cursor. Right then Left returns to the starting marker unless it is the last, Left then Right returns unless it is the first, repeated Right from the first marker visits every marker once and ends on the last with no further target, Home gives the first marker, and End gives the last.

**Validates: Requirements 5.3, 5.4, 6.13**

### Property 11: Permission jumps find the nearest request

*For any* session and cursor, "next permission request" targets the `permission_request` Event with the smallest order greater than the cursor's, "previous" the largest smaller one, and when none exists the function returns no target and the state is unchanged. When a target exists, the cursor is on it and it is selected.

**Validates: Requirements 5.5, 5.7, 6.13**

### Property 12: Issue order, traversal and placement

*For any* session, `issues` is sorted by `(position, tier, type rank, index)`; after each issue jump whose target is an Event, that Event is at the cursor and selected, and after a jump to another item the raw text of that item is shown (a Blank-line entry shows every line of its range); starting before the first issue, repeated "next issue" visits every issue exactly once in that order and then finds none; repeated "previous" from after the last visits them in reverse. *For any* rejected record and *for any* Blank-line entry (by its first line), its gap slot lies after every item whose last event has a smaller position and before every item whose first event has a larger position.

**Validates: Requirements 5.6, 5.7, 8.5, 8.14**

### Property 13: Virtual window bounds and reveal

*For any* offset, viewport size, pitch, count, overscan and required index, `visibleRange` lies within `[0, count)`, includes the required index, and has length at most `ceil(viewport / pitch) + 2 * overscan + 1` plus one when the required index lies outside the natural window. `scrollToReveal` returns an offset in `[0, max(0, count * pitch − viewport)]` at which the index is fully visible, and returns the input offset when it already is.

**Validates: Requirements 4.8, 4.10**

### Property 14: Cursor, selection and trail come from the reducer, deterministically

*For any* valid event list and any sequence of user actions (click, drag step, arrow, home, end, permission jump, issue jump, trail activation, drawer link, merged step, pointer hover), the cursor in the view is a valid event index (or −1 for none) and the view's cursor, selected event and trail equal those of folding the same resulting core actions (`moveCursor` then `select` for every action except hover, nothing for hover) with `reduceTimeline` from `createTimeline(events)`. After every action other than hover, the selected event is the event at the cursor. A hover action leaves the cursor and the selected event unchanged. The trail entries are exactly the permission requests and outcomes at or before the cursor, in order. Applying the same sequence twice gives deeply equal views, on deep-frozen inputs, and adapter output has `order` equal to index.

**Validates: Requirements 5.1, 5.2, 5.10, 5.11, 5.12, 6.13, 7.1, 7.2, 13.5**

### Property 15: Trail decider counts add up

*For any* session and cursor, the number of trail entries with decider `user`, `policy`, `unknown` and unresolved sums to the number of entries, and each count equals the number of entries of that kind.

**Validates: Requirements 7.6**

### Property 16: Decider fidelity

*For any* event list and any permission outcome Event, the Decider shown in the drawer and in the trail equals the Event's `decider`. When it is `unknown`, the rendered text says "unknown" and contains neither the phrase "decided by user" nor "decided by policy" and no `user` or `policy` as the value of the Decider field.

**Validates: Requirements 6.5, 6.6, 13.7**

### Property 17: Link relations are symmetric

*For any* event list, if the relations of Event A list Event B as its gated tool call, then the relations of B list A as a request for it; if A lists B as its outcome, B lists A as its request. Relation lists are sorted by event order and contain no event twice.

**Validates: Requirements 6.7**

### Property 18: File text is rendered as text

*For any* string placed in a text field of an Event (prompt text, message text, tool name, arguments, question, option names, reason, label) and any rejected line or blank-line range, rendering the drawer and the Issues list creates no element from the string (no `script`, `img`, `a`, `style` or element carrying an event handler attribute that was not in the component output), and the string appears as a text node.

**Validates: Requirements 6.14**

### Property 19: Unknown time is never invented

*For any* Event, the rendered time text is the ISO-8601 UTC form of `epochMs` when `time.known`, and exactly "time unknown" otherwise; no digits of a date appear for an unknown time in the marker label or the drawer.

**Validates: Requirements 4.9**

### Property 20: Marker description is complete

*For any* display item, its marker's accessible name and visible text contain the order, the kind label, and the actor, and carry `×n` exactly when the item is merged; unresolved requests carry the text "open".

**Validates: Requirements 4.2, 4.5, 4.7**

### Property 21: Provenance label shown only for samples

*For any* manifest entry, the sample chooser row shows exactly one of the two allowed labels, the opened session shows the same label in the header, and *for any* picked or dropped file the header shows no provenance label.

**Validates: Requirements 3.3, 3.4, 3.5**

### Property 22: Load controls are always present

*For any* application state (no session, loading, loaded, empty file, all rejected, error, oversize prompt), the file picker, the sample chooser and the format selector are in the DOM and enabled.

**Validates: Requirements 9.4, 11.4**

### Property 23: Blank-line runs form one entry each

*For any* text, every maximal run of consecutive blank lines forms exactly one Blank-line entry whose first line, last line and count match the run (a single blank line gives a count of 1), no blank line is in two entries or in none, entries are separated by at least one non-blank line, and the entry's raw view shows exactly the lines of its range in order.

**Validates: Requirements 8.8, 8.14, 13.6**

## Error Handling

| Situation | Behaviour | Requirement |
|---|---|---|
| File read fails (`file.text()` rejects, directory dropped) | Notice names the file; previous session unchanged | 1.9 |
| File over the size limit | Inline notice with sizes, "Load anyway" and "Cancel"; previous session unchanged | 1.10, 1.15 |
| More than one file dropped | First file loads; notice says how many were ignored | 1.8 |
| Not recognized as either format | Read as session JSONL, rejected records shown, "Try as ACP stream" offered | 1.14, 9.3 |
| `loadLog`, validator, `coalesceChunks` or `createTimeline` throws | `buildSession` returns a failure; notice names the file with a fixed message and the violation code if any; previous session kept; page stays rendered | 8.11 |
| Component render error | An error boundary around `Main` shows "Autopsy could not show this session" with the load controls and keeps the header. It logs nothing. | 8.11, 9.4 |
| Empty file (zero bytes or whitespace only) | Empty-session state: "This file contains no records."; a whitespace-only file also lists its Blank-line entries | 9.2 |
| All non-empty lines rejected | "No line could be read", the format tried, rejected list and retry with the other format | 9.3 |
| Zero events, other cases | Empty-session state with counts and the Issues list in place of the Timeline | 9.1 |
| ACP run `incomplete`, `error` | Summary shows the run status, and the recorded error for `error` | 8.9 |
| ACP unsupported schema | "Unsupported payload schema: <found>. No events were produced for that run." | 8.10 |
| Stale load result | Ignored by token | 1.11 |
| `activeIssue` refers to a missing key | Ignored; drawer shows its previous content | state integrity |

Error text is always built from fixed strings, the file label and codes. It never includes file content or an exception message.

## Testing Strategy

Vitest runs everything (jsdom environment for component tests, node-only repo checks). Testing Library (`@testing-library/preact`, `@testing-library/user-event`) drives components. fast-check generates inputs. Test files use synthetic or sanitized fixtures only, never read `~/.kiro` or the network, and the suite passes `npm run scan -- --all` (13.9). Generated secret-looking text is not needed in this app; none is written.

**Property-based testing applies** to the pure modules (`load/`, `session/`, `nav/`, `app/state.ts`, `app/view.ts`) and to a few component-level checks. It does not apply to layout, visual rendering, the build and the CSS rules; those use example tests, static checks and the manual measurement and layout checklists. This follows the testing steering rule: the core invariants (deterministic replay, adapters never throw) are asserted through Core, and the Autopsy-specific invariants above are added.

**Property test configuration.** At least 100 runs per property (`FC_RUNS` raises it, seed printed on failure, same setup as core). One property-based test per property above. Each carries the tag comment `Feature: autopsy, Property N: <title>`. A shrunk counterexample becomes a fixed file in `test/regressions/` (13.8).

**Generators (`test/support/`)**, written for Autopsy because Core exports none (decision D3, final):

- `arbSessionText`, `arbAcpText`: lines from record templates that follow the documented shapes (replay-core section 2), with random and sometimes wrongly typed fields, plus `corrupt(line)` (truncate, BOM, CRLF, broken quote), blank and whitespace-only lines in runs of random length (including a single blank line, a leading run and a trailing run), diagnostic lines and over-long lines.
- `arbLabel`: file names including spaces, non-ASCII and path-like characters.
- `arbSession`: `buildSession` over `arbSessionText` or `arbAcpText`, filtered to ok results. Events therefore come from the real adapters.
- `arbActions`: click, drag step, arrow, home, end, permission jump, issue jump, trail activation, issue activation, drawer link, merged step and pointer hover, with out-of-range and `NaN` targets.
- `arbHostile`: strings with markup, quotes, script text, control characters and lone surrogates.
- `renderApp()`: renders `<App/>` with the guards installed and returns helpers to load text through each of the three entry paths.

**Requirement 13 mapping.**

| Requirement | Tests |
|---|---|
| 13.1 | Component and interaction tests for Requirements 1, 3, 4, 5, 6, 7, 8, 9 (list below) |
| 13.2 | One named test per listed criterion: 1.8 (three files dropped), 1.9 (rejecting `Blob.text`), 1.10 (lowered limit), 5.7 (no target), 6.6 (unknown decider), 6.9 (unresolved), 6.11 (`user_input`), 6.12 (unrecognized), 8.10 (unsupported schema), 8.11 (throwing adapter via `vi.mock` of `core.ts`), 9.2 (empty and whitespace-only) |
| 13.3 | Property 6 as a component-level test (pick, drop, sample) |
| 13.4 | Runtime guard test and static scan (section on enforcement) |
| 13.5 | Property 14 (including hover leaving cursor and selection unchanged, 5.12) |
| 13.6 | Properties 3 and 23, plus a component-level run (render, drop, assert no thrown error and the counts) |
| 13.7 | Property 16 |
| 13.8 | Autopsy-local generators and `test/regressions/` |
| 13.12, 13.13 | `e2e/smoke.spec.ts` through `npm run e2e:smoke` only; repo check that `npm test` and Vitest's `include` exclude it (section "Browser smoke test") |
| 13.14 | Repo check that `src/` defines no `lineAt`, `detectFormat` or `coalesceChunks`, and tests that call Core's `lineAt`, `loadLog` and `coalesceChunks` through `buildSession` (P1, P5, P9) |
| 13.9 | Fixture policy and scan |
| 13.10 | Manifest check loads every sample through Core and validates |
| 13.11 | Keyboard tests (user-event: Tab order, arrows, Home/End, Enter, jump keys, shortcut ignored in a select, trail and issue list keys, drawer link focus); a test that `src/` contains no `matchMedia`, `innerWidth` or `useMediaQuery`, and that the rendered control set is identical across two renders (the CSS decides width) |

**Example and integration tests by requirement.**

- Requirement 1: file picker, drop, drag state with nested enter and leave events, sample choice, loading state with a deferred promise (previous session visible), selector re-read, unknown-format fallback and retry, oversize flow.
- Requirement 3: manifest checks, chooser labels, badge presence, scan, sanitizer idempotence, checker functions tested on defective directories.
- Requirement 4: marker description table totality, cursor and selected attributes, unresolved and unrecognized treatments, horizontal reveal on cursor move, bounded mounted node count at 5,000 events.
- Requirement 5: click, drag with pointer events (the drawer shows each event as the pointer passes), hover with no pointer capture leaving cursor and drawer unchanged (5.12), keys, jumps, disabled message, shortcut listing, announcement text.
- Requirement 6: one drawer example per event kind, ACP name source, raw text, merged stepper, linked activation with focus on the drawer heading, empty state.
- Requirement 7 and 8: trail example before and after an outcome, counts including blank lines, a run of three blank lines and a single blank line each forming one entry (8.14), whitespace-only file listing its entries, empty trail, Issues list with 500 entries (windowed) and keyboard traversal, run status and unsupported schema display, hook note.
- Requirement 9: empty-session states, controls present.
- Requirements 10 and 11 (what jsdom can show): landmarks, accessible names for all controls, tab order equals DOM order, live region content, no `matchMedia`, static CSS rules (44 px `.target`, `:focus-visible`, `overflow-wrap`, motion guard), contrast ratios from tokens, no rule editor or results table.
- Requirement 12: config test (`base: './'`), `package.json` scripts and dependency list, import checker with defective snippets, dist scan after build.

**What the Vitest suite cannot prove**, stated plainly: jsdom has no layout. The Playwright smoke test (section "Browser smoke test") covers 10.3 and 10.4 (no horizontal page scroll) and keyboard stepping in Chromium. The manual checklist in the "Measurement and manual checklist" section covers what remains: Firefox and Safari (12.6), touch target size (10.5), wrapping of a long raw line (10.8), the size limit (1.10) and cursor-move timing (4.10).

**Traceability.**

| Requirement | Design section | Properties and tests |
|---|---|---|
| 1 | Data flow, state model | P2, P5, P6, P7, P8; component tests |
| 2 | No-network and no-storage enforcement | guard test, static scan, dist scan |
| 3 | Provenance and manifest | P21; repo checks |
| 4 | Timeline layout, virtualization | P9, P13, P19, P20; node count test |
| 5 | Keyboard model, jumps, issues | P10, P11, P12, P14; smoke test |
| 6 | Drawer content, raw lookup | P1, P2, P16, P17, P18, P19 |
| 7 | Decision trail | P14, P15, P16 |
| 8 | Issues list | P3, P4, P23; component tests |
| 9 | Error handling, empty states | P22; component tests |
| 10 | Responsive layout | static CSS tests, smoke test (10.3, 10.4), manual checklist (10.5, 10.8) |
| 11 | Accessibility | name and order tests, contrast test, smoke test keyboard step |
| 12 | Build, import boundary | config, import and dist checks; smoke test under a sub-path |
| 13 | Testing Strategy | mapping table above |

## Decisions for review

All decisions are resolved. Each entry gives the decision and where it shows up in this design.

- **D1. The drawer follows the cursor. Resolved.** Click, drag, arrows, Home, End, Enter, Space, jumps, trail and issue activation, drawer links and the merged stepper move the cursor and select the event under it. Hover does nothing (5.12). Cursor and selected remain two fields of the reducer state, coupled only in `navigate`, so a later split changes one function (state model, keyboard model, properties 10, 11, 12, 14).
- **D2. One Playwright smoke test. Resolved.** Dev dependency only, run through `npm run e2e:smoke`, never through `npm test`. It loads a synthetic sample at 1280x800 and 390x844 from the built site served under a sub-path, checks for horizontal scroll, saves git-ignored screenshots and steps the cursor with the keyboard (section "Browser smoke test"). The manual checklist keeps only what it does not cover.
- **D3. Autopsy-local generators. Resolved, final.** Core exports none and no test-support subpath is added (section "Dependencies on core").
- **D4. Core exports. Resolved.** Autopsy loads logs with Core's `loadLog` and uses Core's `bundledSamples`, `coalesceChunks` (singleton items), `lineAt` and the `DeciderBasis` union, with no local fallback and no detection or adapter-choice code (13.14). The merged public entry confirms every name except `lineAt` and `DeciderBasis`, which are not exported yet (replay-core tasks 29a and 29c); the tasks that need them wait. The earlier open item G3 is closed.
- **D8. Shared samples come from Core. Resolved.** The Incident and any other sample that both apps use is read from Core's `bundledSamples` and is never copied into `apps/autopsy` (3.7, 3.8). Autopsy-only samples stay in `fixtures/`.
- **D5. Blank lines. Resolved.** Every blank line is listed. A run of consecutive blank lines forms one Issues entry with its first line, last line and count (8.14). The header counts blank lines separately from rejected records (issues model, property 4 and 23).
- **D6. Trail activation target. Resolved as designed.** An entry activates its request's event, so an entry whose outcome lies later shows as pending afterwards. The outcome is one link away in the drawer.
- **D7. Sample provenance and 1.12. Resolved as designed.** A sample and a file with equal text and label differ in the provenance badge by design (3.4, 3.5). Property 6 compares everything else.
