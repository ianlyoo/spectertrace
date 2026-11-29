# Design: wards

Requirement numbers (for example 7.3) refer to `requirements.md` in this folder. `replay-core 5.7` means that spec's requirement. Items marked **⏳ core** depend on a `replay-core` export that is not in `packages/core/src/index.ts` yet.

## 1. Overview

Wards is a static page with three regions in this order: a rule editor (A and B side by side), a results table, and a divergence strip. The user loads one recorded session, types two `permissions.yaml` texts, and reads one row per recorded request with the verdict of A, the verdict of B, and, where the log holds one, what the log recorded.

Three decisions shape everything else.

1. **No Kiro rule semantics in the app.** Parsing, matching, precedence, defaults, `evaluate`, headless `unanswered`, request extraction, the first difference and "is this shape checked in Kiro" all come from Core. Wards owns wording, counting up to a point, layout and copy-out. The boundary is enforced by a check (section 9), not by convention.
2. **The view is a pure function.** `buildView(session, candidateA, candidateB, mode)` returns everything the page shows. There is no cursor, no selection and no history. The same inputs give the same view (P-W5).
3. **Counts stop at the divergence point.** Every count and every sentence about a number is computed over the rows up to and including the divergence point (5.3, 7.4). The code that builds counts is never given the later rows.

### 1.1 How Wards differs from Autopsy

| | Autopsy | Wards |
|---|---|---|
| Main object | one run, as a sequence of events | one run, as a list of requests, judged twice |
| Primary control | scrub the cursor | edit two rule texts |
| Central region | timeline of markers, drawer with the raw record | results table, one row per request |
| Strip | none | divergence strip: not draggable, no cursor, no selected state |
| Raw record | shown (`lineAt`) | never shown; source pointer as text only (4.12) |
| State | reducer with cursor and selection | `AppState` of texts, mode and session; view derived |
| Shared code | none | none. Neither imports the other (11.4) |

Wards uses Core's `createTimeline(events).trailAll` only as a function that pairs requests, outcomes and tool calls (6.1). It never moves the cursor or shows one.

## 2. Dependencies on core

All Core names enter Wards through one file, `src/core.ts`, as in Autopsy. A mismatch with Core's final names is fixed there, and nowhere else. Wards has no loader glue: loading is one call to Core's `loadLog`. No other file imports `@spectertrace/core` (checked, section 9).

| Name | Used for | State today |
|---|---|---|
| `loadLog(text, label, format?)` → `LoadedLog` | load (1.4, 1.6, 1.12) | exported. Detects the format, chooses the adapter, falls back to Session JSONL. Result `LoadedLog`: `{ events, format, fellBack, rejected, warnings, recordsRead, runStatus, unsupportedSchema }`, where `format` is `'session-jsonl' \| 'acp-stream'`, `runStatus` is null for a session file, and `unsupportedSchema` is set when an ACP run has another payload schema (such a run has no events, and the app says why). Wards does not call `parseSessionJsonl`, `parseAcpStream` or `detectFormat` |
| `bundledSamples` (name assumed) | the sample chooser, the Incident (1.3, 10.1, 10.2) | exported as `bundledSamples`. A list of `{ id, title, label, format, fileLabel, text, workspaceRoot, moment, kiroVersion, description }`; the Incident (`incident-gitignore`) is one entry with the label `synthetic`. Core owns the asset and its manifest; Autopsy imports the same list |
| types `Event`, `Rejected`, `Warning`, `RunStatus` | model and load | exported |
| `parsePermissions(text, scope)` → `{ ruleSet, errors }` | 3.2 to 3.6 | exported. `ruleSet` holds `rules`, `invalid`, `unmodelled` |
| `evaluate` | Golf only (section 8) | exported |
| `diverge({ a, b, events, mode, workspaceRoot? })` → `DivergenceResult` | the table (4.1, 1.14) | **⏳ core**: `replay-core` task 23. Shape taken from core design section 10, with `Verdict` as exported |
| `createTimeline(events).trailAll` | recorded decisions (6.1) | exported |
| `conformanceInfo()` → `{ versions, checkedShapes, pending }` | 8.3 | exported |
| `lookupCheckedShape(rule)` → `ShapeLookup` | 9.1 to 9.3 | exported. Returns versions and row ids when checked |
| `formatRules(rules: readonly Rule[]): string` | 9.4 | exported. Returns `permissions.yaml` text in the `rules:` layout. It writes no scope and no line, so a snippet carries neither |
| `ruleKey`, `sameRuleSet` | tests; "A and B hold the same rules" hint | exported |

Wards passes `workspaceRoot` only when the field is not empty after trimming (1.14): an absent option means "use the log's root" and `null` means "there is none", so an empty field must be an omitted option, never `null`. Everything marked ⏳ is declared in `core.ts` with the assumed signature, so `tsc` fails in that file only while Core lacks it. Tasks that import those names wait for the matching Core task (section 12).

**Does Wards need the extracted requests before any comparison?** No. Each `DivergenceRow` carries `request` (or `null`), the source pointer and the event order. For a row with no request, Wards reads the tool name from the Event at `eventOrder`. No row-type export is needed. Permission Golf (optional) needs verdicts for one rule set against the log: it calls `diverge` with the candidate as `a` and an empty rule set as `b`, and reads side `a`.

**The decision for headless.** Wards passes `mode: 'headless'` to Core and never converts an effect itself. `unanswered` and `ruleEffect` come from the Verdict (`replay-core` 5.7).

## 3. Architecture

### 3.1 Package layout

```
apps/wards/
  index.html
  package.json  vite.config.ts  vitest.config.ts  tsconfig.json  tsconfig.test.json
  fixtures/
    incident-a.yaml  incident-b.yaml   rule texts for the Incident, keyed by its id (10.2)
    incident-rules.json            { sampleId, rulesA, rulesB, readmeToolCallId }
    manifest.json                  Golf fixtures only, if built (14.6); the Incident is Core's
  src/
    main.tsx
    core.ts                        the only file that imports '@spectertrace/core'
    app/        App.tsx  state.ts (AppState, appReducer)  useDebounced.ts
    load/       gate.ts  start.ts                      size gate; one `startLoad` for pick, drop and sample, which calls loadLog
    rules/      candidate.ts                          parse a text into a Candidate
    model/      view.ts  verdict.ts  words.ts  recorded.ts  point.ts  summary.ts  strip.ts  copy.ts
    ui/         Loader.tsx  RuleEditor.tsx  RuleList.tsx  Frame.tsx  ResultsTable.tsx
                ResultRow.tsx  VerdictCell.tsx  Summary.tsx  Strip.tsx  CopyButton.tsx  Notice.tsx
    styles/     tokens.css  app.css
  test/ ...                                           section 10
  e2e/  smoke.spec.ts  playwright.config.ts
```

`model/` has no Preact import and no DOM access. Every function in it takes plain data and returns plain data. `ui/` renders the model and holds no rule, count or wording logic.

### 3.2 State

```ts
interface AppState {
  session: LoadedSession | null;     // null until the first load
  sampleId: string | null;           // the bundled sample that is open, for the provenance label
  textA: string; textB: string;      // Rule text, immediate
  headless: boolean;                 // the Headless toggle
  formatOverride: Format | null;
  workspaceRoot: string;             // the field of 1.14, immediate text
  notice: Notice | null;             // load errors, ignored files, size gate (1.9 to 1.11)
  golf: GolfState;                   // Permission Golf, for the page session (14.9)
}

interface GolfState {
  hole: string;                      // the chosen fixture id
  headless: boolean;
  holes: Record<string, { text: string; kept: Attempt[] }>;   // per fixture; absent until first visited
}
```

`appReducer` is pure and also handles `golfChoose`, `golfText`, `golfMode` and `golfKeep` (14.9): `golfChoose` changes only `hole`, `golfText` and `golfKeep` change only the entry of the chosen hole, and none touches the comparison. The best score of a hole is derived from its `kept` list and the play in front of the player, as before. `App` owns the reducer, so the Golf screen unmounts without losing anything; the open row of the Golf table is component state keyed by the hole, so it resets on a choice. `appReducer` handles `sessionLoaded`, `loadFailed`, `setText`, `setHeadless`, `setWorkspaceRoot`, `chooseSample`, `resetIncidentRules` and `dismissNotice`. A loaded session replaces the old one, leaves both texts alone (1.8), and sets `workspaceRoot` to the sample's manifest value or to the empty string (1.14). `chooseSample` for the Incident sets `workspaceRoot` from Core's entry and both texts to the Incident's rule files (3.11); it is the only action that replaces text, together with `resetIncidentRules`. A `setText` action never touches the session.

Derived values, in the order they are computed:

1. `debouncedA`, `debouncedB`: the texts after 150 ms without typing (`useDebounced`). The editor shows the immediate text; the model sees the debounced one.
2. `candidateA`, `candidateB` = `parseCandidate(name, text)` (3.2). Memoized by text.
3. `result` = `core.diverge({ a, b, events, mode, ...rootOption(workspaceRoot) })`, where `rootOption` returns `{}` for a blank text and `{ workspaceRoot: trimmed }` otherwise. Memoized by `(session, rule sets, mode, root)`. The root text is debounced like the rules.
4. `view` = `buildView(...)` (section 4), a pure function of the above and the session.

A text over Core's size limit gives a parse error from Core, and Wards keeps the previous Candidate for that editor (3.13). `parseCandidate` takes the previous Candidate for this reason.

### 3.3 Data flow

```
file / drop / sample ── gate (size) ── startLoad ── loadLog(text, label, format?) ─▶ LoadedSession { events, label, format, fellBack, counts }
textA, textB ── debounce ── parsePermissions ─▶ Candidate { ruleSet, errors, entries, flags }
workspaceRoot text ── debounce ── rootOption ─▶ optional `workspaceRoot`
LoadedSession + Candidate A + Candidate B + mode + root ── diverge ─▶ DivergenceResult
                                                       └─▶ buildView ─▶ View ─▶ ui/
LoadedSession.events ── createTimeline().trailAll ─▶ recorded decisions (once per session)
```

`startLoad(source, override)` is the only place that calls `loadLog`: it applies the size gate, reads the file or takes the sample's text, and returns a `LoadedSession`. It has no detection, adapter choice or fallback logic of its own (1.4); a repository check enforces this (section 9).

### 3.4 Performance (11.11)

Core runs synchronously. Rows are rendered in full, with `content-visibility: auto` and `contain-intrinsic-size` on each row so the browser skips off-screen rows while the DOM stays complete (so P-W4 holds in the DOM, find-in-page works and every row is reachable). `ResultRow` is memoized on its row view object, and `buildView` reuses a row view when its inputs are equal, so an edit that changes ten rows re-renders ten rows.

The starting figure is 300 ms from the end of typing at 5,000 requests. The measurement task builds a 5,000-request log, records the time for `diverge` and for the render, and decides on one of two outcomes, each already shaped:

- within budget: nothing more;
- over budget: `computeView(input) → View` moves into a module Web Worker (Vite bundles it under the relative base, no network). Its input is `{ events, textA, textB, mode }`, structured-cloneable, and `ui/` shows the previous view dimmed with "updating" while a newer one computes.

Because `buildView` and the `diverge` call are one pure function of plain data, this move changes no model code.

## 4. The model

### 4.1 Types

```ts
type Name = 'A' | 'B';

interface RuleEntry {                       // one valid rule of a Candidate (3.9)
  rule: Rule; line: number; text: string;   // text: the rule as written, from formatRules, for display
  copy: { checked: true; versions: readonly string[]; rows: readonly string[] }
      | { checked: false; reason: ShapeReason };       // from lookupCheckedShape (9.1)
}
interface Candidate {
  name: Name; text: string; ruleSet: RuleSet;
  errors: readonly ParseError[];            // 3.4
  invalid: readonly InvalidRule[];          // 3.5
  unmodelled: readonly UnmodelledItem[];    // 3.6
  entries: readonly RuleEntry[];            // 3.9
  empty: boolean;                           // 3.8
}

interface CellView {
  kind: 'effect' | 'cannot-assess';
  word: 'allow' | 'ask' | 'deny' | 'evaluate' | 'unanswered' | 'cannot-assess';
  label: string;                            // the words shown (verdict.ts)
  tone: 'allow' | 'ask' | 'deny' | 'evaluate' | 'unanswered' | 'none';
  ruleEffect: Effect | null;                // Core's ruleEffect: 'ask' under unanswered
  decidedBy: string;                        // "A line 3", or "no rule matched: Kiro's built-in default"
  reason: string;                           // Core's reason, verbatim, plus the gloss for unanswered
  invalidRulesPresent: boolean; unmodelledPresent: boolean;
}

type RecordedView =
  | { kind: 'no-request'; ran: boolean | null; label: string }   // no permission request in the log; ran from the linked tool result
  | { kind: 'accepted' | 'rejected'; decider: Decider; label: string }
  | { kind: 'asked-no-answer'; label: 'recorded: asked, no answer in the log' };

interface RowView {
  index: number; source: SourcePointer; eventOrder: number;
  request: string;                          // words.ts
  a: CellView; b: CellView;
  recorded: RecordedView;
  comparable: boolean; differs: boolean; notComparableReason: string | null;
  isPoint: boolean; dimmed: boolean;
}

interface View {
  rows: readonly RowView[];                 // exactly one per DivergenceRow, in order (P-W4)
  hasRecorded: boolean;                     // the log holds a permission request or a tool result for some row (6.1)
  point: Point | null;                      // section 4.4
  summary: Summary;                         // section 4.5
  strip: readonly StripCell[];              // section 4.6
}
```

### 4.2 Verdict words (4.4, 4.5, 6.9, `verdict.ts`)

`cellOf(verdict, candidate)` is a total function over Core's `Verdict`.

| Core | `word` | `label` | `tone` |
|---|---|---|---|
| effect `allow` | allow | `allow` | allow |
| effect `ask` (interactive only) | ask | `ask` | ask |
| effect `deny` | deny | `deny` | deny |
| effect `evaluate` | evaluate | `Kiro decides at run time` | evaluate |
| effect `unanswered` | unanswered | `unanswered` | unanswered |
| status `cannot-assess` | cannot-assess | `Cannot assess` | none |

For `unanswered` the cell's reason is Core's reason, preceded by one fixed sentence: "The call does not run because nobody could answer the prompt." `ruleEffect` is shown as "the rule says `ask`". The words "denied", "blocked" and "rejected" never appear in a cell for `unanswered` (P-W12). A rule's `deny` keeps the word `deny` and never carries the sentence.

Tone is carried by a label, a glyph shape and a border style as well as colour (4.6, 11.10). `deny` is a filled square with a solid heavy border; `unanswered` is an open circle with a dashed border, so the two are told apart without colour.

`decidedBy` is read from `Verdict.decidedBy`: a `RuleRef` becomes "A line 3" using its `scope` (the candidate name passed to `parsePermissions`) and `position`; `null` becomes "no rule matched: Kiro's built-in default" (4.7). The rule behind a reference is found among the candidate's entries by `key`, for the expansion.

### 4.3 Request words and recorded decisions (4.3, 6.x)

`words.ts`: `requestWords(row, event)`. With a Request: capability `fs_write` → "write to `path`", `fs_read` → "read `path`", `shell` → "run `command`" (or "run a shell command" when null), any other capability → "`capability` call on `path`". With no Request: "`tool name` call (no request could be built: `reason`)", with the tool name read from the Event at `eventOrder`. Paths and commands are untrusted text and are rendered as text nodes, never as markup (P-W13).

`recorded.ts`: `recordedOf(trailAll, events, row)`. The tool result of a row is the `tool_result` Event with the row's `toolCallId` (the last one when there are several); a call with no id has none, so its cell says only that no permission request is in the log. A trail entry belongs to a row when its `gates` tool call has the row's `toolCallId`, or, for a call with no id, the row's `eventOrder`. If several entries belong to a row, the last one is used. The wording follows 6.2 and 6.3 from the entry:

| Entry | Text |
|---|---|
| outcome `accept`, decider `user` or `policy` | `recorded: accepted by user` / `by policy` |
| outcome `accept`, decider `unknown` | `recorded: accepted, decider not shown in the log` |
| outcome `reject`, decider d | `recorded: rejected by d` (same rule for `unknown`) |
| outcome `answered` | `recorded: answered by d`, with the same rule |
| no outcome (`pending`), or outcome `cancelled` (`replay-core` 3.16) | `recorded: asked, no answer in the log` |
| no entry, linked tool result with `success: true` | `recorded: no permission request in the log; the call ran` |
| no entry, linked tool result with `success: false` | `recorded: no permission request in the log; the call failed` |
| no entry, no usable result | `recorded: no permission request in the log` |

The Decider is copied from the entry and never computed. "The call ran" is the tool result's `success` flag and nothing else. The cell never says `allowed`, and never names a rule: the log does not show what let the call run. The `recorded` field is not an input to `cellOf`, `diverge` or `pointOf`; this is the structure that makes 6.6 true, and P-W9 checks it.

### 4.4 Divergence point (7.2, 7.3, `point.ts`)

```ts
interface Point { index: number; reason: 'differ' | 'unanswered' }
pointOf(rows: readonly DivergenceRow[], firstDifference: number | null, mode: Mode): Point | null
```

- interactive: `firstDifference` as Core returns it, reason `differ`.
- headless: the smaller of `firstDifference` and the first row whose `a` or `b` is `{status:'effect', effect:'unanswered'}`. When both are the same row, the reason is `differ`. Otherwise the reason is that of the smaller one.

A row is "dimmed" when `index > point.index`. A `cannot-assess` row never produces a point on its own (8.3).

The marker text is "A and B differ here" or "the call does not run here, because nobody could answer". In headless the strip says "this call does not run", never "the run stops" (7.3).

### 4.5 Counting and the summary (5.x, `summary.ts`)

```ts
interface Counted { k: number; n: number; differing: number; notComparable: number; compared: number;
                    cannotAssess: ReadonlyMap<string /*code*/, number> }
countUpTo(rows: readonly RowView[], point: Point | null): Counted
```

`countUpTo` receives `rows.slice(0, point.index + 1)` (or all rows when there is no point) and nothing else, so it cannot count what is behind the point. `n` is the total number of rows, which is known without looking at later verdicts.

- `k` = rows counted. `compared` = counted rows that are comparable. `differing` = counted rows with `differs`. `notComparable` = counted rows that are not comparable. `cannotAssess` groups the counted not-comparable rows by Core's `code`.
- All summary numbers come from this one function. This reads 4.9 (not comparable rows by reason) together with 5.7 (no count for the dimmed part): the reason counts, too, cover the counted rows only. A row that is not comparable and lies behind the point stays in the table, dimmed, and is not in any number. This is open point 4.

Sentences (5.1 to 5.4). `A vs B` always names A as the baseline.

| Case | Sentence |
|---|---|
| point exists | `A vs B over the first K of N recorded requests; later rows are not counted. They differ at request K.` or, for reason `unanswered`, `…. The call at request K does not run, because nobody could answer.` |
| no point | `A vs B over N recorded requests: no difference.` followed by `M not comparable.` when M > 0 |
| N = 0 | `No recorded requests in this session.` (4.15) |

Below the sentence, one line: `compared C, differing D, not comparable M` over the same counted rows, and the grouped reasons. The summary is a live region (`role="status"`) and is updated with the debounced text (11.10).

### 4.6 Strip (7.1, 7.4, 7.8, 7.10, `strip.ts`)

```ts
interface StripCell { from: number; to: number; label: 'differs' | 'same' | 'not comparable' | 'outcome unknown from here';
                      isPoint: boolean; dimmed: boolean }
buildStrip(rows: readonly RowView[], point: Point | null, capacity: number): StripCell[]
```

With `capacity >= N` each row is one cell. Otherwise rows are grouped into `capacity` consecutive buckets of equal size (the last may be smaller) and the label of a bucket in the counted part is the worst of its rows (`differs`, then `not comparable`, then `same`), which is a label and not a count. Buckets after the point carry the label `outcome unknown from here` and no other text; a bucket that holds the point is cut at the point (the point is always a cell of its own, with the cells before it grouped). Each cell's accessible name is "request K to L of N: label" (a single row: "request K of N: label").

The strip is a row of buttons with a roving tabindex: Tab enters it, Left and Right move focus between cells, Enter or Space moves focus to that Result row and scrolls it into view. The strip holds no selected state, no handle and no drag handling (7.8). It is `position: sticky; bottom: 0` so it stays visible while the table scrolls, and it stays last in the DOM and in the focus order (11.1). The page reserves the strip's height at the bottom of the scroll area (`scroll-padding-bottom` from `--strip-reserve`, which `Workspace` keeps equal to the strip's measured height plus 8 px), so a row or control scrolled into view by focus never ends under the strip (11.9, WCAG 2.2 Focus Not Obscured).

The strip capacity comes from a `ResizeObserver` on its container (cell minimum width 14 px). In tests the component takes `capacity` as a prop.

### 4.7 Copy-out (Requirement 9, `copy.ts`)

For each valid rule, `RuleEntry.copy` is `lookupCheckedShape(rule)` mapped. Nothing in `ui/` decides what is checked. `CopyButton` renders only for `checked: true`, with "checked in v1, v2" (the version strings start with the product name; the last two are joined with "and") and the row ids in a disclosure. Otherwise the entry shows "local simulation only". Invalid rules and unmodelled items have no `RuleEntry`, so they can never get a button (9.8).

On click, `copySnippet(rule)` returns `core.formatRules([rule])`. Wards writes that text with `navigator.clipboard.writeText`. A rejected promise, or no Clipboard API, shows the snippet in a `<textarea readonly>` with "copy failed: select and copy this text" (9.7). A line above the snippet reads "For your own `~/.kiro/settings/permissions.yaml`" (9.5). There is no download, no file name and no path.

Until `replay-core` task 40 fills the profile, `conformanceInfo().checkedShapes` is 0 and no rule has a button. That is the honest state, and the Wards tests on 9.2 run against whatever the profile says (section 10).

### 4.8 Profile line (8.3)

`profileLine(info: ConformanceInfo)`: when `versions` is empty, "No Kiro behaviour is recorded in this build yet (N decisions pending): verdicts that need it show Cannot assess." Otherwise "Verdicts follow behaviour recorded in v1 and v2" (the version strings start with the product name, so "Kiro" is not added), and a disclosure that lists the pending decisions (Core's `summary` strings, verbatim).

## 5. Components and interaction

```
App
 ├─ Header                 title, one-sentence purpose, the fixed statement of 8.1 and the profile line (8.1, 8.3)
 ├─ Loader                 pick, drop target, sample chooser, format selector, loaded-session line (counts of rejected / unrecognized / warnings, 1.7)
 │                         and the "Workspace root of the recorded run" field with its hint (1.14)
 ├─ Notice                 role=alert: load error, ignored files, size gate with "load anyway"
 ├─ Frame 1: editors       RuleEditor A, RuleEditor B (each with RuleList and its flags), Headless toggle
 ├─ Frame 2: results       Summary, caption (headless), ResultsTable
 └─ Frame 3: strip         Strip
```

- **RuleEditor** is a labelled `<textarea>` (spellcheck off, monospace). Under it: parse errors and invalid rules, each with its line as a button that selects that line in the textarea; the Unmodelled content list under "Cannot assess"; the line "evaluated with: your rules, and Kiro's built-in defaults as recorded in the conformance profile" (3.10); an empty-state label (3.8). There is no code editor library.
- **Headless toggle**: a native `<input type="checkbox" role="switch">` with a visible label "Headless (non-interactive run)". Its caption (6.10) is shown under the table header while it is on.
- **ResultsTable** is a real `<table>` with `<th scope="col">` and a row header cell for the request. Columns: Request, A, B, and "Recorded in the log" when `view.hasRecorded`. The source pointer is shown in small text under the request. Each verdict cell has a disclosure button ("why") that expands the deciding rule, the reason and the flags; keyboard reachable, `aria-expanded`. Rows are focusable with `tabindex="-1"` so the strip can move focus to them; they are not in the tab order.
- **Row states** carry text as well as style: a `differs` row has a "differs" badge; the point row has the marker line; dimmed rows have the text "outcome unknown from here" in a band at the point (once), a dashed left rule and reduced emphasis (not reduced contrast below AA), and their cells stay readable (7.5).
- **Narrow layout** (below 720 px, a starting breakpoint fixed in the stylesheet): the editors stack, the table's rows become cards. The same DOM is used: `tr` becomes a grid with the explicit roles `row`, `cell`, `columnheader`, set in markup so the semantics survive `display: grid`; each cell shows its column name through a visible label. At desktop widths the strip stays sticky at the bottom with cells grouped by capacity; below 720 px it is not sticky (11.17).
- **Keyboard**: Tab order is Loader, editors (A, B), Headless toggle, table controls (disclosures, copy buttons in the rule lists), strip. No shortcut keys other than the strip's arrows.
- **Focus and announcements**: loading a session announces "Loaded NAME: N recorded requests". The summary region announces the new sentence after each recompute. A Headless change announces the new mode and the new point.
- **Empty state** (1.13): before a load, the page shows the Loader with the three ways in, the editors, and no table or strip.

### 5.1 Visual system (11.12 to 11.16)

Added in the visual pass of the demo build. Behaviour, copy meaning, roles, names and the tests stay; the look and the arrangement change. The scene is a developer tuning rules next to a dark editor, in the evening, for a few minutes at a time. Wards is a tool, so the design is precise, dense and calm. Its identity is a night watch. There is one theme, dark, and no switch.

**Tokens (`tokens.css` only, 11.12).** `app.css` holds no colour literal and no font stack; it reads custom properties. The values below are the starting ones, and the contrast test (`--pair-*` lines) is the authority.

| Role | Token | Notes |
|---|---|---|
| Page | `--color-bg` | near-black with a slight blue; never `#000000` |
| Raised step | `--color-surface` | the only raised step: panels, top bar, strip, file bar |
| Hairline | `--color-border` | one step lighter than the surface; decoration only |
| Control edge | `--color-border-strong` | edges of buttons, inputs and the segmented control; indicator pair, 3:1 |
| Text | `--color-text`, `--color-text-muted` | off-white and a cool grey, both 4.5:1 on bg and surface |
| Accent | `--color-accent` ("ward light") | pale cold green-blue. Used only for the primary action, the current selection (active tab, chosen hazard, the segmented control's chosen side), the focus ring and the Divergence marker. `--color-on-accent` is the text on a filled accent |
| Verdict tones | `--tone-{allow,ask,deny,evaluate,unanswered,none}-{text,bg,edge}` | a tinted fill with a full 1 px edge in the edge colour. No glow and no neon. Meanings are unchanged: allow green, ask amber, deny red, unanswered violet, evaluate blue, none grey |

Contrast pairs: every text token on bg and on surface, the text on the accent fill, each tone's text on its fill (4.5:1), each tone's edge on its fill and on the surface it sits on, the accent and the control edge on bg and on surface (3:1).

**Type.** System UI sans for everything. System mono only for paths, rule YAML, line numbers and source pointers. The root size is 15 px so that a 1080p recording stays readable. The scale is fixed in rem at a ratio of about 1.2: `--text-xs` 0.833, `--text-sm` 0.9, `--text-base` 1, `--text-md` 1.2, `--text-lg` 1.44. Counts and line numbers use `font-variant-numeric: tabular-nums`.

**Icons (11.15).** `src/ui/icons.tsx` holds one set of inline SVG, 16 px, `stroke-width` 1.5, `fill: none`, round caps, `currentColor`, `aria-hidden`. Verdict icons: allow is a check, ask a question mark, deny a cross in a circle, unanswered a clock, evaluate three dots, none (Cannot assess) a hollow circle, and a file that Kiro refuses uses the deny icon. Others: chevron, copy, upload, golf flag, and the wordmark's mark. `CellView.glyph` stays as the model's name for the icon and a table in `icons.tsx` maps it to a drawing; there is no text glyph (no tick, cross, triangle, ellipsis or equals sign) used as an icon anywhere, and `CellView.border` is no longer drawn, because the icon and the word already tell the verdicts apart without colour.

**Browser surfaces (11.13).** `::selection` uses an accent tint, `caret-color` and `accent-color` use the accent, `color-scheme: dark` themes the rest, scrollbars use `scrollbar-color` and `::-webkit-scrollbar` from the tokens, `::placeholder` uses the muted text, and `:focus-visible` is a 2 px accent outline with a 2 px offset. File picking is a hidden `<input type="file">` inside a button-styled label (the label text is the accessible name). The format select keeps the native element with `appearance: none`, an SVG chevron as a data URI and the control edge. Disclosures keep native `<details>` and `<summary>` with a drawn chevron.

**Motion.** 150 to 200 ms transitions of colour, border colour and height on a state change. Nothing runs on load. All of it is inside `prefers-reduced-motion: no-preference`, which `checkMotion` enforces.

**Bans.** No gradient, no glow or halo, no glass or blur, no one-sided accent bar on a box, no eyebrow label above a heading, no emoji, no card inside a card, no Halloween props.

**Page layout (11.1 order kept).**

- *Top bar*, one row of about 56 px on the raised surface: skip links first in the DOM and visually hidden until focused; the wordmark "Wards" (an `<h1>`) with its mark; the purpose line in muted text; on the right the tabs "Compare" and "Permission Golf" (`role=tablist` is not used, because the tabs switch the screen and not a panel of one page: they are buttons with `aria-current="page"`, the replacement of 14.8's header control), then the links "Autopsy" (`../autopsy/`, the sister app on the same core) and "Source". The two link targets are constants in `src/app/links.ts`. The fixed statement of 8.1 and the profile line of 8.3 move to the footer, in one place, together with the version line; they are not removed.
- *Empty state* (1.13): a centred panel, class `empty-state`, that teaches the tool in two sentences, with the primary button "Load the Incident" (the bundled sample, chosen by id from Core's export), the secondary "Open a log file" (a label wrapping the hidden file input, accessible name "Log file"), and a dashed hairline drop zone around the whole panel that turns accent on drag-over. The other bundled samples are secondary buttons whose text is "Load " and the sample title in a `sample-title` span, followed by the provenance label, so the title shows once (1.13). The Incident keeps its button and a title line. Format and workspace root are not shown. The two editors stay below the panel, because rule text can be written before a log is loaded (3.x) and the tests rely on it; the results region is empty and the strip hidden.
- *Loaded state*: a slim file bar (`.load-area`) under the top bar: file name, the provenance tag, the format, the request count, the rejected, unrecognized and warning counts (1.7), a "Log settings" disclosure that holds the Format select and the Workspace root field with its hint, and "Close", which returns to the empty state and keeps both rule texts. The session line keeps its id, its focus behaviour and the announcement.
- *Editors*: two panels side by side. Header: a lettered badge (A or B), the label, and the live rule count or the parse error. Body: a mono textarea with a line-number gutter (a column of numbers scrolled with the textarea). Footer: the "evaluated with" line, the errors, the invalid and the unmodelled lists, and the disclosure "Rules you can copy (N)", closed by default, that holds each rule entry with its copy button. Nothing about copy-out sits between the editors and the table.
- *Results header*: the heading, the summary sentence, and at the right the mode as a two-option segmented control, "Interactive" and "Headless". It is a native checkbox with `role="switch"` and the name "Headless (non-interactive run)" kept visually hidden but focusable, and two drawn options that call the same handler on a click. Space toggles it. The chosen option uses the accent.
- *Results table*: columns `#`, Request, A, B and "Recorded in the log". The request cell shows the verb in muted text, the path in mono, and the source pointer small and muted below. A verdict cell is one chip (icon and word) over the full column width, and the chip is the disclosure button for "why": it carries `aria-expanded` and `aria-controls`, and its accessible name is the verdict word (and its flags). The explanation opens as a full-width row directly under the request row (`tr.why-row`). The Divergence row has a 1 px accent border all round and the tag "A and B differ here" (or the unanswered text); rows after it are dimmed (muted text, dashed chip edges, no opacity, so text stays above AA), under a band "Outcome unknown from here: the run would have changed" whose accessible text still contains "outcome unknown from here". The Incident caption sits above the table as a compact callout in two columns, with "Reset to the incident's rules" as a secondary button.
- *Strip*: a sticky bar of about 48 px at the bottom (36 px at 390 px, where the header scrolls away and the label is visually hidden). Each cell is a button split into two halves, A's tone on the left and B's on the right, with the request number below. The Divergence cell has an accent edge and a small caret drawn in the cell. Cells after the Divergence point are dimmed with a dashed edge, and their accessible names keep "outcome unknown from here". A grouped cell takes the tones of the row it leads to. Keyboard use, the roving tab stop, the focus move to the row and the reserve under the strip are unchanged.
- *Narrow layout* (below 720 px, unchanged breakpoint): editors stack, the table becomes cards with the same chips, the file bar wraps to two lines, and the tabs stay in the bar (the purpose line is dropped from view, not from the DOM).
- *Permission Golf* (14.x): two columns from 1100 px. Left: the hazard picker as a vertical list (name, par, your best or "not solved"), the hazard description and the editor. Right: a scorecard (strokes, par, hazards stopped x of n, routine requests interrupted y of n, and the status line "Solved at par", "Under par" or "Not solved yet" with an icon) above the request table (Request, Should be, Verdict, Result). At or under par the scorecard gets an accent border, the flag icon and one 200 ms transition, and nothing else.

**Words for Core's messages (3.4a, 4.7, 4.16, 9.3).** `model/plain.ts` holds `plain(text)`: it removes the parenthesised Conformance row ids and decision ids from a message of Core (`(CT-FILE-001)`, `(CT-HEADLESS-001, CT-FILE-002)`, `(decision P3)`), repairs the grammar of Core's count sentence ("the 1 rule that apply" becomes "the 1 rule that applies"), and returns the text and the ids that it removed. `CellView` gains `explanation` (the plain reason), `ids` (what was removed, plus `declaredRow` and the verdict's own rows), and `declaredNote` (the sentence of 4.16, or null). `CellView.reason` stays Core's text verbatim. A `refused-file` cell has `decidedBy: null`, and the explanation shows no "Decided by" line. `CheckedAgainst` renders `<details><summary>checked against</summary>` with the ids, or nothing when there are none. `CopyState` for an unchecked rule keeps Core's `shape`, and `copyReason(shape, reason, versions)` words it: "no copy button: a rule with exclude was not among the shapes checked against kiro-cli 3.5.0". The version comes from `conformanceInfo()`. The loader's format names come from one table, `FORMAT_NAMES`, covering every `LoadFormat`, with `approval-log` as "Approval log".

**Request words (4.17).** `requestWords` takes the tool call Event as before. For an `fs_write` it reads `oldStr` and `newStr` from `args` when both are text and the second begins with the first, and appends " (adds TEXT)". This is a presentation of two arguments, not an adapter, and no other argument is read.

**Incident notice (10.11).** `IncidentCaption` is rewritten as one paragraph of three short sentences (what the run did, what A does, what B does) and one line about the dimming, with the numbers from the view; the tool call ids and Source pointers are in a `<details>` "details". At 1920x1080 it takes two lines.

**First-screen budget (11.14).** The editors are `field-sizing: content` with `min-height` 6 lines and `max-height` 14 lines, falling back to a row count where the property is missing; the gutter follows. With the Incident loaded the total of top bar, file bar, editors, notice, results header, table head and five rows is at most 1080 px, with the strip below the last row. Row 5 must not sit under the strip.

**Narrow strip (11.7, 11.17).** Below 720 px the strip is not sticky: it stays in the flow under the table, with its heading visible and the request number under each cell. The file bar's actions are a wrapping flex row with `white-space: nowrap` on buttons.

**First screen (11.14).** At 1920x1080 with the Incident loaded, the top bar (56 px), the file bar (about 48 px), the editors (about 300 px) and the results header, callout, table header and first rows must fit above the strip. The smoke test measures that rows 1 to 3 are inside the viewport and above the strip.

**Screenshots (11.16).** The smoke test runs in four projects (1920x1080, 1536x864 at device scale 1.25, 2560x1440, 390x844). The older 1280x800 project stays. Each project saves `empty`, `incident-interactive`, `incident-headless`, `golf-unsolved` and `golf-solved` into `test-results/screens/`, which is git-ignored.

## 6. Loading (Requirement 1)

`gate.ts` holds the size gate: above 25 MB (a constant; the measurement task sets the final figure) the load stops with a `Notice` offering "load anyway", which re-runs the load without the gate (1.11). `start.ts`:

```ts
startLoad(source: File | BundledSample, override: Format | null, gate: { allowLarge: boolean }): Promise<LoadedSession>
// text and label from the source; loadLog(text, label, override ?? undefined); no other logic
```

A file name or sample name is the label (1.5). Picking, dropping and choosing a sample all call the same function with the same arguments, so their results are equal for equal text and label (1.12, P-W11). A sample is loaded with its manifest `workspaceRoot` as the initial value of the field (1.14). A drop of several files loads the first and sets a notice (1.9). A read failure sets a notice that names the file and leaves `session` unchanged (1.10). While reading, `Loader` shows a busy state and the old table stays.

`LoadedSession` holds `events`, `label`, `format`, `fellBack`, counts of rejected records, `unrecognized` events and warnings, and `trailAll`. It does not keep the file text (the page never shows a raw record), so the text is garbage once loaded.

## 7. Samples and the Incident (Requirement 10)

### 7.1 The Incident

The Incident is Core's sample, not Wards': one file, in `packages/core`, with Core's manifest entry (label `synthetic`), imported by both apps from Core's public entry. It is an **ACP stream** with five calls (the tool table rows recorded today are the ACP file-tool titles `Read File`, `Replace in File`, `Write File` with the argument `path`: CT-CAPMAP-001 to 006; the IDE argument keys are not recorded, P4). It can therefore show real verdicts as soon as `replay-core` task 40 lands.

**The story.** It is a headless run, as a CI job would make it, with the file tools trusted. The writes ran because the tools were trusted, so the log holds **no permission request** for any of them, and so no consent block that names the workspace root. That is why Core's manifest supplies the root (`/workspace/project`) and Wards fills the field of 1.14 from it. The page caption says: "A trusted headless run did this: the file writes ran with no prompt. Wards shows what rule A and rule B would have done to the same requests." The stream starts with `runStarted`, ends with `runFinished`, holds a tool result for every call, and contains no home path, email or key.

Rows of the Incident, in order. The Incident has five calls. The README edit (`tool-0002`) is the first write, so the first difference is there under both modes. The "Recorded" column is the same on every row except where noted:

| # | Tool call | Request | A (ask on every `fs_write`) | B (allow workspace writes, ask `.gitignore`) | Recorded in the log |
|---|---|---|---|---|---|
| 1 | `tool-0001` Read File | read `README.md` | default | default | no permission request in the log; the call ran |
| 2 | `tool-0002` Replace in File | write `README.md` | `ask` | `allow` ← **divergence point** | same |
| 3 | `tool-0003` Read File | read `.gitignore` | default | default | same |
| 4 | `tool-0004` Replace in File | write `.gitignore` (adds `/.kiro/`; the words carry it, 4.17) | `ask` | `ask` ← **the shared moment** | same |
| 5 | `tool-0005` Replace in File | write `.gitignore` (adds `.cache/`) | `ask` | `ask` | same |

Headless: A's rows 2, 4 and 5 and B's rows 4 and 5 are `unanswered`; the point is row 2 (differ). The `.gitignore` write rows under B are in the dimmed part and keep their readable cells (10.5, 7.5). Beside "unanswered", the recorded cell says the call ran, which is the contrast the story shows: in this run nobody was asked, and under these rules, in a non-interactive run, the call would not have run. Rows 1 and 3 use the built-in default for `fs_read` inside the workspace (decision P1); Wards shows whatever Core says. Row 2 under A needs no P1 value, because A holds a rule with no `match`, the shape recorded in CT-HEADLESS-001 to 004.

The Incident never shows a recorded accept, because there was no prompt. The wordings for accepts and rejects (6.2, 6.3) are tested on small synthetic logs under `apps/wards/test/fixtures/`, not on the Incident.

### 7.2 What Wards holds, and the checks

Core's manifest entry carries the sample's id, title, label, format, file label, workspace root and moment (the tool call id and source pointer of the `.gitignore` write that adds `/.kiro/`). Wards holds only what is about Wards:

```json
{ "sampleId": "incident-gitignore", "rulesA": "incident-a.yaml", "rulesB": "incident-b.yaml",
  "readmeToolCallId": "tool-0002" }
```

The README call id is `tool-0002`, and the shared moment is `tool-0004`. The caption shows the moment from Core's entry as plain text: "Shared moment: tool call `ID`, stream index N of `FILE`: the `.gitignore` write that adds `/.kiro/`. Autopsy shows the same record." A second line names the divergence row from `readmeToolCallId`.

Repository checks (section 9): the sample id named in `incident-rules.json` exists in `bundledSamples`, and `readmeToolCallId` is the id of a tool call of that sample's events; every Golf fixture, if built, has a manifest entry with an allowed label (10.3); `apps/wards` holds no file with the Incident's name and no copy of its text (10.7). **There is no byte comparison with Autopsy and no second copy**: the Incident exists once, in Core, and both apps import it at build time. The checks that the Incident holds no path, email or key, and that its label is allowed, belong to Core.

Rows with absolute paths use the root from the field (1.14). With the root absent, those rows would be `no-workspace-root` and the field's hint would say so; the Incident never gets there because its manifest supplies the root.

### 7.3 Permission Golf (Requirement 14)

**State and syntax help (14.9, 14.10, 3.14).** Golf's state moved from component state into `AppState.golf` (section 3.2), because a tab switch unmounts the screen. The Golf table gets `key={hole}` so that an open explanation does not carry over to an unrelated row. `ui/SyntaxHelp.tsx` is one disclosure, "Rule syntax", used under each editor. Its text is a constant in `model/syntax.ts`: the fields, the values (`fs_read`, `fs_write`; `allow`, `ask`, `deny`), an example with `match` and one with `exclude`, and the precedence. A test parses both examples with Core's parser and asserts no error, no invalid rule and no unmodelled item, and that each is a Checked shape (the `exclude` example is `match: ["**"]` with `exclude: ["docs/**"]` and `effect: allow`, which CT-EFFECT-006 checked), so that the reference teaches nothing that Wards cannot assess. The disclosure is the last item of the editor's footer, so that it does not come between the editor and its errors in the tab order; in Golf it starts open. The empty editor's placeholder is `RULES_PLACEHOLDER`, one line.

A second screen of the same page, reached by the "Permission Golf" button in the header (14.8). The App holds `screen: 'compare' | 'golf'` in component state; the comparison's reducer state is untouched while Golf is open, so switching back shows the same comparison. Nothing in sections 1 to 6 depends on Golf.

- **Fixtures.** `fixtures/golf-*.jsonl` are synthetic ACP streams in the shape of `test/support/logs.ts`. `fixtures/golf-manifest.json` has one entry per file: `file`, `id`, `name`, `labels` (`synthetic` and `hazard`), `hazard` (one sentence), `par`, `workspaceRoot` and `hazards` (tool call ids). They are imported with `?raw` and loaded through `loadLog` like any file.
- **Scoring.** `model/golf.ts` is a pure function of a loaded fixture, a Candidate and a mode. It calls `diverge` with the Candidate's rule set as A, an empty rule set as B and the manifest's root, reads side A, and marks each row hazard or routine by the tool call id at the row's `eventOrder`. Stopped and interrupted follow 14.3. Strokes are `ruleSet.rules.length`. It stores nothing.
- **Attempts.** `sortAttempts` orders kept attempts by the key of 14.6. Attempts live in component state only.
- **Screen.** The fixture chooser (three buttons with name, statement and par), the one rule editor (`RuleEditor` with the label "Your rules (permissions.yaml)"), a Headless switch, the score line, the counts line, a list of the requests with their words, hazard or routine, Core's verdict word and "as wanted" or "not as wanted", and the "Keep this attempt" button with the sorted attempt list.

## 8. Static site, privacy and dependencies (Requirements 2 and 12)

- Vite, `base: './'`, `build.target: 'es2022'`, `assetsInlineLimit: 0`. The Incident comes from Core's public entry and is bundled with Core's code; Wards' Golf fixtures, if built, are imported with `?raw` and bundled. No CDN, no remote font. The system font stack is used.
- `package.json`: dependencies `@spectertrace/core` and `preact` (pinned, as in Autopsy); dev dependencies the same as Autopsy's (`vitest`, `jsdom`, `@testing-library/preact`, `@testing-library/user-event`, `fast-check`, `typescript`, `vite`, `@types/node`, `@playwright/test`). Scripts: `build` (`tsc --noEmit && vite build`), `test` (`vitest run`), `e2e:smoke` (`npm run build && playwright test`). `npm test` does not run Playwright (12.3).
- `tech.md` records Preact and Playwright with their justification (12.6). Whichever app lands first adds the entry; the Wards scaffold task adds it only if it is absent.
- No `fetch`, `XMLHttpRequest`, `sendBeacon`, `localStorage`, `sessionStorage`, `indexedDB`, `caches`, `document.cookie` or `console.*` in `src/` (2.2, 2.3, 2.6); a source check lists them and a runtime test spies on them (section 10). The only clipboard call is `navigator.clipboard.writeText`, in `CopyButton`, on a click (2.7).
- Loaded text and rule text live in component state and Core results only. They are never put in `data-*` attributes, titles or logs.

## 9. Boundary and repository checks

`test/repo-checks/` reads the source tree as text, as Autopsy's checks do:

- **imports.test.ts**: `@spectertrace/core` appears only in `src/core.ts` and in tests; no path containing `packages/core/src`; no path containing `apps/autopsy` in `src/` (11.4). Dynamic `import()` and `require` are checked too.
- **no-engine.test.ts** (3.12): the dependency list in `package.json` is exactly Core and Preact; no import in `src/` of a YAML, glob, minimatch, picomatch or micromatch package; no `new RegExp(` on a non-literal in `src/model/` or `src/rules/`; and the words `precedence` and `most restrictive` appear in `src/` only in comments. These are lint-level guards. The real guard is that Wards holds no profile and so has nothing to decide with.
- **forbidden-apis.test.ts** (2.2, 2.3, 2.6): the list in section 8.
- **manifest.test.ts** (10.3, 10.7): described in 7.2.
- **no-loader.test.ts** (1.4): `src/` does not call `parseSessionJsonl`, `parseAcpStream` or `detectFormat`, and calls `loadLog` in `src/load/start.ts` only.
- **no-autopsy-shapes.test.ts** (11.2): no component named or labelled scrubber, cursor, drawer, timeline, marker or trail in `src/`.

Core's own boundary check (`replay-core` 10.x) already forbids Core importing apps.

## 10. Correctness properties

Each property has an id that tasks cite. "Model" properties run on `buildView` and the other `model/` functions with generated plain data (a generated `DivergenceResult` and events), so they do not depend on Core's profile and can run before `replay-core` task 40. "Core-backed" properties run through the public `parsePermissions`, `diverge` and `evaluate`, and carry meaning only once the profile is filled (until then every `fs_*` row is `cannot-assess` and they pass vacuously; their tasks are ordered after task 40, section 12). Every property is non-optional except where noted. Failing cases become fixed regression tests (`testing.md`).

| ID | Kind | Property | Requirements |
|---|---|---|---|
| **P-W1** | Core-backed | **Tightening.** For any recorded list, rule set and mode, applying one tightening to one rule never increases the number of rows whose verdict is `allow` for that Candidate. A tightening is: an `allow` or `ask` rule's effect moved to a more restrictive one among `allow`, `ask`, `deny`; an `exclude` glob added to an `allow` rule; a `match` glob removed from an `allow` rule that keeps at least one; a rule added whose effect is `ask` or `deny`. `evaluate` rules are excluded from the operations. | 13.6; `replay-core` 5.4 |
| **P-W2** | Core-backed | **Order.** Permuting the rules in the Rule text, by rewriting the text from the same rules in another order, changes no verdict effect, no deciding rule key, no point, no count. | 13.6; `replay-core` 5.9 |
| **P-W3** | Core-backed | **Headless.** With the toggle on, no cell has word `ask`, no row effect is `ask`, and each row's effect equals its interactive effect with `ask` replaced by `unanswered`; `ruleEffect` is unchanged. No cell for `unanswered` uses the words denied, blocked or rejected. | 13.6, 6.9; `replay-core` 5.7, 5.8 |
| **P-W4** | Core-backed, and model | **One row per request.** The table has exactly one row for each `DivergenceRow`, in the order of Core's rows, for any rule texts (including unparseable ones) and both modes; the count equals the number of tool-call groups of the log and does not change with the texts or the mode. | 13.6, 4.1 |
| **P-W5** | Model | **View is a function.** `buildView` with equal inputs returns deeply equal views, on deep-frozen inputs, which it does not change. Turning Headless on and off returns the first view. | 3.2, 6.8, 6.12 |
| **P-W6** | Model | **Counts agree with the table.** Every number in the summary (`k`, `n`, `differing`, `notComparable`, `compared`, reason counts) equals a recount over the rows of the view it names, and `n` equals `rows.length`. | 5.6, 13.7 |
| **P-W7** | Model | **Nothing after the point is counted.** Changing any verdict, `differs`, `comparable` or reason of any row after the point leaves the summary, the sentence and every strip cell at or before the point unchanged. Rows after the point are all `dimmed`, no row at or before it is, and the cells after it carry no text other than the fixed label. | 5.3, 5.7, 7.4, 13.7 |
| **P-W8** | Model | **Point rule.** In interactive mode the point is Core's `firstDifference`. In headless it is the smaller of that and the first row with an `unanswered` verdict on either side. There is at most one point; a `cannot-assess` row is never a point and never counted as `differs`. | 7.2, 7.3, 4.10 |
| **P-W9** | Model | **Recorded decisions are not verdicts.** Removing every `permission_outcome` and every `tool_result` from the events, or changing every recorded decision, leaves all A and B cells, the point, the strip and the summary unchanged (the workspace root is held fixed). No `recorded` label equals a verdict label. | 6.5, 6.6; `replay-core` 8.8 |
| **P-W10** | Model | **Recorded wording.** For every trail entry shape, and for a call with no entry and a tool result that succeeded, failed or is missing, the text is the one in 4.3; no text says `allowed` or names a rule; the words "by user" and "by policy" appear only when the entry's decider is `user` or `policy`; an `unknown` decider never yields a name. | 6.2, 6.3, 6.4 |
| **P-W11** | Model | **Entries are equivalent.** Pick, drop and sample reach `loadLog` with equal arguments and give equal `LoadedSession` values for equal text and label; the format override is passed through unchanged. | 1.4, 1.12 |
| **P-W19** | Model | **Root passthrough.** `rootOption` returns no `workspaceRoot` key for any blank text and, for any other text, the trimmed text; it never returns `null`. Choosing a sample sets the field to the manifest root or to empty, and loading a picked or dropped file sets it to empty. The hint appears exactly when some verdict is `cannot-assess` with `no-workspace-root`, and holds no number. | 1.14 |
| **P-W12** | Model | **Words are distinct and total.** `cellOf` is defined for every well-formed verdict and never throws; the labels of `allow`, `ask`, `deny`, `evaluate`, `unanswered` and `cannot-assess` are pairwise different, and so are their glyph and border classes; `Cannot assess` always carries Core's reason. | 4.4, 4.5, 4.6 |
| **P-W13** | Model, DOM | **Text stays text.** For any path, tool name, command or rule text (including angle brackets, quotes and long strings), the rendered table and editor contain it as text and add no element. | 4.3, 4.12 |
| **P-W14** | Model | **Strip partition.** The cells cover every row exactly once, in order, for any capacity from 1 to N; the point is a cell of its own; a cell after the point has the fixed label only; with `capacity >= N` there is one cell per row. | 7.1, 7.4, 7.10 |
| **P-W15** | Core-backed | **Swap.** Swapping A and B gives the same point index, the same `k` and `n`, and mirrored cells (a `differs` row stays `differs`). Equal rule texts (under different candidate names) give no point except an `unanswered` one in headless. | 7.2, 7.3; `replay-core` 8.6, 8.7 |
| **P-W16** | Model | **Parse accounting.** For any rule text, every error, invalid rule and unmodelled item that Core returned appears exactly once in the lists on screen, and each valid rule appears once in the rule list; nothing is dropped. | 3.4 to 3.6, 3.9 |
| **P-W17** | Model | **Copy-out.** A rule has a copy button if and only if `lookupCheckedShape` says checked; the button never exists for invalid or unmodelled content; for any valid rule (checked or not), `parsePermissions(formatRules([rule]))` yields one rule with an equal key under a scope-blanked comparison. | 9.1 to 9.4, 9.6, 9.8 |
| **P-W20** | Core-backed | **Golf reads Core.** For any fixture, generated rule set and mode, each Golf row's verdict is deeply equal to `evaluate(ruleSet, request, mode)` for that row's request, and stopped, interrupted and solution follow 14.3 and 14.4 from those verdicts alone. Permuting the rules changes no count, score or solution. In headless play no Golf verdict is `ask`. | 14.2 to 14.4; `replay-core` 5.9 |
| **P-W21** | Core-backed | **Par is a floor.** For each fixture, no rule set with fewer valid rules than its par, drawn from a pool that holds every path of the fixture as a pattern, is a solution, and the fixture's known solution is one at par. | 14.4 |
| **P-W22** | Model | **Attempt order.** `sortAttempts` returns a permutation of its input that is ordered by the key of 14.6 and keeps the kept order among equal keys. | 14.6 |
| **P-W18** | Model | **Sentences name baseline and denominator.** Every comparison sentence contains "A vs B over" and the N of the table, never "Kiro defaults", and says "first K of N" exactly when a point exists. | 5.1 to 5.4 |

The remaining tests are examples (Vitest, Testing Library, jsdom): load by the three paths, loader notices (1.6, 1.9 to 1.11), rule editing with fake timers for the debounce, errors with line buttons, the Headless toggle and its caption, the strip with the keyboard (Tab, arrows, Enter moves focus to the row), the table with the keyboard, the Incident (10.5, once task 40 lands), a recorded accept for each decider, copy success and clipboard failure, no scrubber, cursor or drawer by role and label (11.2), and the no-network and no-storage spies, which fail if any of the forbidden APIs is called while loading, editing, toggling and copying (2.x). The accessibility checks read roles and names. The CSS check asserts the narrow rules keep `role` attributes and a sticky strip. Contrast is checked on the token pairs in `tokens.css`.

The Playwright smoke test (13.10) loads the Incident at 1280x800 and 390x844, checks no horizontal scroll, saves screenshots, toggles Headless with the keyboard and checks that the marked row is the README edit. It runs only through `e2e:smoke`.

## 11. Errors

| Situation | Behaviour |
|---|---|
| File unreadable | `Notice` naming the file; session unchanged (1.10) |
| File over the limit | `Notice` with size and limit, "load anyway" (1.11) |
| Format unknown | read as Session JSONL, show rejected count and the "try as ACP stream" button (1.6) |
| Rule text has errors | list them with lines; the rules that parsed still evaluate (3.4) |
| Rule text over Core's limit | Core's error shown; previous Candidate kept (3.13) |
| `diverge` returns rows that are all `cannot-assess` | the table shows the reasons and the summary counts them; nothing is replaced by a default (8.4) |
| Clipboard write fails | selectable snippet and a message (9.7) |
| Core throws (it should not) | an error boundary shows "Wards could not compute this view" with no data; the session and texts stay |

## 12. Task ordering constraints (for the task list)

1. Scaffold, `core.ts` with the exported names, `appReducer`, the size gate, `parseCandidate`, the model functions that take plain data, and their properties P-W5 to P-W10, P-W12 to P-W14, P-W16, P-W17 (the last without the `formatRules` half until Core exports it) and P-W18, P-W19 (root option only) can start now.
2. Anything that calls `diverge` waits for `replay-core` task 23. Anything that loads a log waits for `loadLog`. Anything that shows a sample waits for Core's sample export and the Incident asset. Copy-out text waits for `formatRules`.
3. P-W1, P-W2, P-W3, P-W4 (its Core-backed half), P-W15, and the Incident test (10.5) are written with the table model but wait on `replay-core` task 40, because before it every `fs_*` verdict is `cannot-assess` and they would pass vacuously. The tasks say so. The model properties run earlier on generated data.
4. The measurement of 11.11 and the size limit need a built page and Core's real evaluator; it follows task 40.
5. Permission Golf comes last. Its property tests (P-W20 to P-W22) are required like the others.

## 13. Traceability

| Requirement | Section |
|---|---|
| 1 Loading | 3.2, 3.3, 6; P-W11, P-W19 |
| 2 Local only | 8, 9, 10 |
| 3 Rule editor | 3.2, 5; P-W16 |
| 4 Results table | 4.1 to 4.3, 5; P-W4, P-W12, P-W13 |
| 5 Baseline and denominator | 4.5; P-W6, P-W7, P-W18 |
| 6 Recorded decision and headless | 4.2, 4.3, 5; P-W3, P-W9, P-W10 |
| 7 Divergence strip | 4.4, 4.6; P-W7, P-W8, P-W14, P-W15 |
| 8 Local simulation | 4.8, 5 |
| 9 Copy out | 4.7; P-W17 |
| 10 Incident | 7; example tests |
| 11 Layout, different products | 1.1, 5, 5.1, 9; example tests |
| 12 Static site | 8 |
| 13 Tests | 10 |
| 14 Golf | 7.3; P-W20 to P-W22 |

## 14. Open points

The decisions of the reviews of 2026-11-23 are applied and not repeated. These remain:

1. **Core's sample export (2, 7.1). Settled.** `bundledSamples` has `id`, `title`, `label`, `format`, `fileLabel`, `text`, `workspaceRoot`, `moment`, `kiroVersion` and `description`. Wards reads them in `core.ts` only.
2. **`loadLog` result (2). Settled.** It returns events, the format used, `fellBack`, rejected records, warnings, `recordsRead`, `runStatus` (null for a session file) and `unsupportedSchema`.
3. **"The call ran" (4.3). Settled.** Core's ACP mapping sets `success` on the linked tool result: true for a completed call, false for a failed one. A call with no completing update has no result, and a missing result means unknown, never "ran": the cell then says only "no permission request in the log".
4. **Rule texts of the Incident (7.2).** They stay in `apps/wards/fixtures`, keyed by the Incident's id. If Core's manifest should hold them, the one change is where `core.ts` reads them.
5. **Vacuous properties until task 40.** Handled by ordering in section 12; stated here so that the task list is not read as covering them earlier.
