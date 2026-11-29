# Requirements Document

## Introduction

The `autopsy` spec covers the first of the two SpecterTrace apps, in `apps/autopsy`. A developer who has just watched a Kiro agent do something surprising opens the session and finds the moment that mattered. The app loads one session, shows every prompt, tool call, permission request and its answer, and hook run on one horizontal timeline, and shows the source record and the Decider behind each Event.

The app reads logs only through `@spectertrace/core` (the `replay-core` spec). It adds no parsing, reduction or sanitizing logic of its own. It loads every log through Core's `loadLog`, which detects the Format, chooses the adapter and falls back for unrecognized content, so Autopsy has no format detection, adapter choice or fallback of its own. Samples that both apps use, including the synthetic Incident, come from Core's `bundledSamples` and are never copied into `apps/autopsy`. The other Core capabilities Autopsy uses are the log contract types and validator, the reducer, the chunk-merging function `coalesceChunks` (which also returns every non-chunk Event as a singleton display item), and the sanitizer (in repository checks only). Two capabilities that `replay-core` promises are not exported yet: the line lookup `lineAt` (replay-core task 29a) and the `DeciderBasis` union (replay-core task 29c). Autopsy depends on them and carries no app-local fallback for either. Where a criterion depends on a core behaviour, it cites the `replay-core` criterion.

The layout is a scrubber and a drawer. The app has no rule editor, no results table and no divergence strip. Those belong to `apps/wards`, and the two apps stay different products.

This spec covers app behaviour, layout and tests. The maintainer's decisions on the open choices are recorded under "Open points".

## Glossary

- **Autopsy**: the app in `apps/autopsy`.
- **Core**: the package `@spectertrace/core`, imported only through its public entry. Terms defined in `replay-core` (Event, Source pointer, Session JSONL, ACP stream, Decider, Request, Verdict, rejected records, `unrecognized`) keep their meaning here.
- **Loaded session**: the Events, rejected records, warnings and run status that Core returned for one file, together with the file label.
- **Loader**: the part of Autopsy that takes a file or a bundled sample and hands its text to a Core adapter.
- **Format**: `session-jsonl`, `acp-stream` or `approval-log` (the neutral review log of `replay-core` requirement 13).
- **Format selector**: the control with which the user overrides the Format that the Loader detected.
- **Timeline**: the horizontal strip that shows one marker per Event (or per merged display item) in Event order.
- **Marker**: one item on the Timeline.
- **Cursor**: the position on the Timeline held in the reducer's timeline state. The reducer keeps the Cursor and the selected Event as two distinct states (`replay-core` 4.4). Autopsy's keyboard, jump and click actions set both, so the Drawer follows the Cursor.
- **Drawer**: the panel that shows the selected Event in detail.
- **Raw record view**: the part of the Drawer that shows the source record exactly as it appeared in the file.
- **Decision trail**: the reducer's list of permission requests and outcomes up to the Cursor, each paired with the tool call it gates and the Decider.
- **Issues list**: the list of rejected records, `unrecognized` Events, Core warnings and blank-line entries of the Loaded session.
- **Blank-line entry**: one Issues list entry that stands for a run of one or more consecutive blank lines, with the first line number, the last line number and the number of lines in the run.
- **Bundled sample**: a session file shipped inside the app build, with a provenance label. It is either a Core sample (an item of Core's `bundledSamples`, used by both apps) or an Autopsy sample (a file in `apps/autopsy/fixtures/`, used by Autopsy only).
- **Provenance label**: one of `synthetic` or `real, sanitized`, attached to a Bundled sample.
- **Narrow layout**: the layout used when the viewport is narrower than the breakpoint set in the design (target: usable at 390 px wide).
- **Base path**: the sub-path under which the static site is served on GitHub Pages.
- **Moment**: the Event that a Bundled sample is about, given by the sample's `moment` in Core (a tool call id, a Source pointer and one line of description). The Incident's Moment is the `.gitignore` write that adds `/.kiro/`.
- **Short label**: the few words a Marker shows for its Event, read from the Event (for example `write .gitignore`, `asks: write .gitignore`, `accepted`).
- **Tone**: the quiet fill, border and ink colour that a Marker, a Decision trail row or a Drawer header takes from its kind or decision.
- **Visual system**: the tokens, type scale, icon set and component styles of Autopsy, defined in `tokens.css` and `app.css`, shared with no other app.

## Requirements

### Requirement 1: Loading a session

**User Story:** As a developer, I want to load a Kiro session in three ways, so that I can start from a file I have, a file I can drag in, or an example.

#### Acceptance Criteria

1.1 WHEN the user chooses a file with the file picker, THE Loader SHALL read the file as text in the browser and pass the text to Core's `loadLog`.

1.2 WHEN the user drops a file onto the drop target, THE Loader SHALL treat the file as if it had been chosen with the file picker.

1.3 WHEN the user chooses a Bundled sample, THE Loader SHALL read the sample text from Core's `bundledSamples` or from the app build and pass it to Core's `loadLog`.

1.4 THE Loader SHALL pass the file name (or the sample name) to the adapter as the file label, so that every Source pointer carries it.

1.5 THE Loader SHALL read every log with Core's `loadLog`, which detects the Format from the file content and selects the adapter, SHALL contain no format detection or adapter choice of its own, and SHALL show the Format that `loadLog` reports it used.

1.6 WHEN the user drags a file over the page, THE Autopsy SHALL show a visible drop state, and WHEN the drag leaves the page, THE Autopsy SHALL remove it.

1.7 WHEN a new session is loaded while another is open, THE Autopsy SHALL replace the open Loaded session, reset the Cursor to the first Event, and clear the selected Event.

1.8 IF the user drops more than one file, THEN THE Autopsy SHALL load the first file and SHALL tell the user that the other files were ignored.

1.9 IF the file cannot be read, THEN THE Autopsy SHALL show an error that names the file and keeps the previously open Loaded session unchanged.

1.10 IF the file is larger than 25 MB (the starting figure; the design sets the final figure from a measurement), THEN THE Autopsy SHALL warn the user, SHALL state the limit and the file size in the warning, SHALL offer "load anyway", and SHALL keep the previously open Loaded session unchanged until the user chooses it.

1.11 WHILE a file is being read or parsed, THE Autopsy SHALL show a loading state and SHALL keep the previously open Loaded session visible until the new one is ready.

1.12 THE Loader SHALL give the user the same result for a file loaded by picking, by dropping and by sample choice, when the file text and file label are equal.

1.13 THE Autopsy SHALL provide a Format selector, and WHEN the user selects a Format, THE Loader SHALL read the open file with the adapter for that Format.

1.14 IF the file content matches neither Format, THEN THE Loader SHALL read the file as Session JSONL, SHALL show the rejected records, and SHALL offer to retry with the ACP stream adapter.

1.15 WHEN the user chooses "load anyway" for a file above the size limit, THE Loader SHALL load the file as 1.1 to 1.5 describe.

### Requirement 2: Local-only handling

**User Story:** As a developer, I want my session to stay in my browser tab, so that I can open a log that contains my work without exposing it.

#### Acceptance Criteria

2.1 THE Autopsy SHALL process every loaded file inside the browser tab only.

2.2 THE Autopsy SHALL make no network request at runtime, with the exception of loading its own static assets from the Base path.

2.3 THE Autopsy SHALL NOT write a loaded file, its contents or any value derived from it to `localStorage`, `sessionStorage`, `IndexedDB`, cookies or the Cache API.

2.4 THE Autopsy SHALL bundle all scripts, styles, fonts and Bundled samples, with no CDN reference.

2.5 WHEN the user closes or reloads the tab, THE Autopsy SHALL hold no loaded session afterwards.

2.6 THE Autopsy SHALL NOT upload, log to the console, or send to any analytics service the text of a loaded file or any part of it.

### Requirement 3: Bundled samples and provenance

**User Story:** As a visitor, I want ready-made sessions that show the app's range, so that I can try it before I have my own log.

#### Acceptance Criteria

3.1 THE Autopsy SHALL offer at least one Bundled sample in the Session JSONL Format and at least one in the ACP stream Format.

3.2 THE Autopsy SHALL cover, across the Bundled samples, at least one permission request answered by the user, one that is unresolved, one whose Decider is `unknown`, one rejected record, one `unrecognized` Event, and one hook run.

3.3 THE Autopsy SHALL attach exactly one Provenance label to every Bundled sample, and SHALL show the label next to the sample's name in the sample chooser.

3.4 WHILE a Bundled sample is open, THE Autopsy SHALL keep its Provenance label visible on the main view, in the narrow layout as well.

3.5 WHILE a file chosen or dropped by the user is open, THE Autopsy SHALL NOT show a Provenance label.

3.6 THE Autopsy SHALL contain only Bundled samples that are written by hand or generated (`synthetic`), or that Core's sanitizer has processed and the maintainer has reviewed (`real, sanitized`).

3.7 THE Autopsy SHALL keep each Autopsy sample in a `fixtures/` folder in `apps/autopsy`, with its Provenance label recorded in a manifest next to it. A sample that both apps use, including the synthetic Incident, SHALL come from Core's `bundledSamples` and SHALL NOT be copied into `apps/autopsy`; its Provenance label is the one Core gives it (`synthetic` or `sanitized`), shown as `synthetic` or `real, sanitized`.

3.8 THE Autopsy repository checks SHALL fail WHEN an Autopsy sample has no entry in the manifest, or an entry with a label other than the two allowed values, WHEN a sample id appears in both the manifest and Core's `bundledSamples`, or WHEN a file in `fixtures/` has the same text as an item of Core's `bundledSamples`.

3.9 THE Autopsy SHALL pass `npm run scan -- --all` with every Autopsy sample present.

3.10 WHERE an Autopsy sample is labelled `real, sanitized`, THE Autopsy repository checks SHALL fail WHEN sanitizing the sample's text with Core returns different text (the sanitizer is idempotent, `replay-core` 7.5).

3.11 WHEN a Core sample is lazy (its `text` is empty and Core's `loadSampleText` returns the text), THE Loader SHALL get the text through `loadSampleText`, SHALL show the loading state while it resolves, and SHALL show the read error state if it rejects. It SHALL NOT load an empty file.

3.12 THE Autopsy SHALL list the Incident first and the real sample (`real-t45-approval-log`, replay-core 10.17) second, in the empty state and in the sample select, and SHALL show the real sample's Provenance label as `real, sanitized`. The synthetic samples keep `synthetic`.

3.13 THE empty state and the sample select SHALL show the four hero samples (the Incident, the real sample, the session tour and the ACP stream tour) first, and SHALL put every other sample, the parser edge cases, behind a `More samples` disclosure that is closed on load. The select SHALL still list every sample, grouped so that the hero samples come first.

3.14 WHEN a Bundled sample links a tool result to a tool call, THE two Events SHALL name the same tool, so that the Drawer of one never contradicts the Linked events of the other. The synthetic Session tour reads `read_file` on both.

### Requirement 4: Timeline

**User Story:** As a developer, I want every event on one horizontal timeline, so that I can see what happened and in what order at a glance.

#### Acceptance Criteria

4.1 WHEN a session is loaded, THE Timeline SHALL show one Marker for each display item, in Event order, where the display items are the items that Core's `coalesceChunks` returns: consecutive partial `message` Events merged into one item (`replay-core` 4.10), and every other Event as a singleton item.

4.2 THE Timeline SHALL show, for each Marker, its position, its kind and its actor, without the user opening the Drawer.

4.3 THE Timeline SHALL tell kinds and actors apart by a text label or a shape as well as by colour.

4.4 THE Timeline SHALL mark the Marker at the Cursor and the Marker of the selected Event, and SHALL keep the two states distinguishable when they are on the same Marker.

4.5 WHEN a Marker stands for merged Events, THE Timeline SHALL show how many Events it merges, and SHALL give the Drawer access to every merged Event's source record.

4.6 THE Timeline SHALL render `unrecognized` Events and permission requests with a visible, distinct treatment.

4.7 WHEN a permission request is unresolved, THE Timeline SHALL mark its Marker as unresolved.

4.8 WHEN the Loaded session has more Markers than fit in the Timeline's width, THE Timeline SHALL scroll horizontally and SHALL keep the Cursor Marker in view.

4.9 THE Timeline SHALL show Events whose time is unknown in their Event order and SHALL NOT infer or display a time for them (`replay-core` 1.5).

4.10 WHEN the Loaded session has 5,000 Events, THE Timeline SHALL stay responsive to Cursor moves, so that a Cursor move completes within 100 ms (the starting figure; the design sets the final figure from a measurement) on the reference device, which is Chrome on an Apple-silicon Mac at a 1280 px viewport.

### Requirement 5: Cursor and navigation

**User Story:** As a developer, I want to move through the session with the mouse or the keyboard, so that I can land on the moment that mattered.

#### Acceptance Criteria

5.1 WHEN the user clicks a Marker, or presses Enter or Space on a focused Marker, THE Autopsy SHALL move the Cursor to that Marker and SHALL select its Event, using the reducer's cursor-move and select actions.

5.2 WHEN the user drags along the Timeline, THE Autopsy SHALL move the Cursor to the Marker under the pointer and SHALL select that Marker's Event, so that the Drawer shows each Event as the pointer passes it.

5.3 WHILE the Timeline has keyboard focus, THE Autopsy SHALL move the Cursor one Marker back on the Left Arrow key and one Marker forward on the Right Arrow key, and SHALL select the Event at the new Cursor.

5.4 WHILE the Timeline has keyboard focus, THE Autopsy SHALL move the Cursor to the first Marker on the Home key and to the last Marker on the End key, and SHALL select the Event at the new Cursor.

5.5 WHEN the user activates "next permission request", THE Autopsy SHALL move the Cursor to the next `permission_request` Event after the Cursor and SHALL select that Event, and WHEN the user activates "previous permission request", THE Autopsy SHALL do the same for the previous one.

5.6 WHEN the user activates "next issue", THE Autopsy SHALL move the Cursor to the next item of the Issues list (rejected records, `unrecognized` Events, Core warnings and Blank-line entries) after the Cursor, and WHEN the user activates "previous issue", to the previous one. THE Autopsy SHALL place each item on the Timeline by its Source pointer (a Blank-line entry by its first line), a rejected record or Blank-line entry between the nearest Events. WHEN the target item is an Event, THE Autopsy SHALL also select it; WHEN the target item is not an Event, THE Autopsy SHALL show its raw text in the Raw record view (8.5).

5.7 IF no next or previous target exists for a jump, THEN THE Autopsy SHALL leave the Cursor unchanged and SHALL disable the control or show a message that no target exists.

5.8 THE Autopsy SHALL give every jump control a keyboard shortcut that the page lists, and the shortcut SHALL NOT fire while a text field has focus.

5.9 WHEN the Cursor moves, THE Autopsy SHALL announce the new position and the Event kind to assistive technology.

5.10 THE Autopsy SHALL compute the Cursor, the selected Event and the Decision trail with Core's reducer only, and SHALL keep the Cursor and the selected Event as distinct reducer states.

5.11 WHEN the same Events and the same sequence of user actions are applied twice, THE Autopsy SHALL show the same Cursor, selection and Decision trail (`replay-core` 4.8).

5.12 WHEN the user moves the pointer over a Marker without clicking or dragging, THE Autopsy SHALL leave the Cursor and the selected Event unchanged.

5.13 WHEN the Cursor moves by `Go to it`, a jump, a Drawer link, a Decision trail row, an Issues row or a deep link, THE Timeline SHALL scroll so that the Cursor's Marker sits at about 40 % of the visible track from its left edge (anywhere from 30 % to 50 %), and not against either edge, so that the Markers just after it are visible. At the start or the end of the track, where it cannot scroll that far, it SHALL scroll as far as it can. Moving by a key step that keeps the Marker in view SHALL NOT scroll.

### Requirement 6: Event drawer

**User Story:** As a developer, I want to open any event and see what it was, where it came from and who decided, so that I can trust what I read.

#### Acceptance Criteria

6.1 WHEN an Event is selected, THE Drawer SHALL show the normalized Event in plain words: its kind, its actor, its time (or "time unknown"), its order, its tool name and its tool arguments where it has them.

6.2 WHERE the tool name came from an ACP title, THE Drawer SHALL show that the name source is `acp-title` (`replay-core` 1.6, 3.15).

6.3 WHEN an Event is selected, THE Raw record view SHALL show the source record exactly as it appeared in the file, as text, with no reformatting, truncation or redaction by Autopsy, looked up with Core's `lineAt` by the Event's Source pointer in the file text that Autopsy holds in memory only.

6.4 WHEN an Event is selected, THE Drawer SHALL show its Source pointer as the file label and the line number (Session JSONL, 1-based) or the stream index (ACP stream, 0-based), and SHALL name which of the two it is.

6.5 WHEN the selected Event is a permission request or a permission outcome, THE Drawer SHALL show the Decider (`user`, `policy` or `unknown`) with its basis code and a plain-words explanation of that code, with one explanation for each member of Core's `DeciderBasis` union.

6.6 WHILE the Decider is `unknown`, THE Drawer SHALL show "unknown" and SHALL NOT suggest `user` or `policy` (`replay-core` 1.11).

6.7 WHEN the selected Event has linked Events, THE Drawer SHALL list them by relation: for a permission request, the tool call it gates, its outcome and the tool result of that tool call; for a permission outcome, its request and the tool call it gates; for a tool call, its permission request, outcome and result.

6.8 WHEN the user activates a linked Event in the Drawer, THE Autopsy SHALL move the Cursor to it and select it.

6.9 WHEN a permission request is unresolved, THE Drawer SHALL say that no answer was recorded.

6.10 WHEN a permission outcome has an empty link and Core reported a warning for its Source pointer, THE Drawer SHALL show that warning (`replay-core` 2.6).

6.11 WHEN a permission request gates no tool call, THE Drawer SHALL show it as a request that gates nothing, without a warning (`replay-core` 2.13).

6.12 WHEN the selected Event is `unrecognized`, THE Drawer SHALL show that it is unrecognized and the Raw record view, and SHALL NOT present any normalized meaning for it.

6.13 WHEN no Event is selected, THE Drawer SHALL show an empty state that says how to select an Event. WHILE a Loaded session has Events and the Cursor is set, THE Drawer SHALL show the Event at the Cursor after any keyboard, jump, click or drag action (5.1 to 5.6).

6.14 THE Drawer SHALL render the Raw record view and every field value as text, and SHALL NOT interpret any of it as markup or script.

6.15 WHEN the selected Event is on a merged Marker, THE Drawer SHALL let the user step through the merged Events and SHALL show each one's source record.

6.16 WHEN the selected Event is a tool call that has folded records (`replay-core` 2.17, 2.18), THE Drawer SHALL show the call's `args` as its Arguments and SHALL list every record that contributed: the first record and each entry of `updates`, in order, each with its Source pointer, its status and a control that shows that record's source line. A tool call with no folded records lists its one record as before. The Timeline SHALL show the call as one Marker.

6.17 THE Drawer SHALL show a string value of the Arguments, or of any other field it shows, with its real line breaks in a mono block, and SHALL NOT show it as escaped `\n` JSON. A block of more than 12 lines SHALL show 12 lines and a `Show all (N lines)` button that shows the rest (and `Show fewer` to cut it again), so that the sections after the Arguments stay on screen. The Source record block is held to the same limit by height and a `Show all` button. All values stay text children (6.14).

6.18 WHEN a sample or a file has loaded and has at least one Event, THE Autopsy SHALL select its first Event, so that the Drawer shows it (6.13) and not the empty state. THE `Go to it` control of 10.12 and the deep link of 12.7 still move the Cursor and the selection to the Moment's Event.

6.19 THE Drawer SHALL NOT show the tool-name source (`name source: acp-title`) beside the tool name. It SHALL show it as a field under the Event's details disclosure. A hook run SHALL read `Hook fired: <name>` in the explanation sentence, and not `Hook ran the hook <name>`.

6.20 WHEN the selected Event is a tool call with folded records (6.16), THE Drawer SHALL show by default the line of the record that its Arguments came from: the latest record of the call that carries non-empty input, or the first record when none does. The other records stay behind their `Show line` controls. On the Incident's Moment (`#10 write .gitignore`) that is the line that holds the `/.kiro/` text, and not the earlier record whose input is empty.

6.21 WHEN the selected Event is a message or a thought made of one chunk, THE Drawer SHALL show its text the way it shows a merged message's text (6.15), and not only `The agent said something (a fragment).`. The `Previous part` and `Next part` buttons of a merged message SHALL have their natural width and SHALL NOT stretch across the Drawer.

### Requirement 7: Decision trail

**User Story:** As a developer, I want to see every permission request so far and how it was answered, so that I can see how the agent got to the surprising step.

#### Acceptance Criteria

7.1 THE Autopsy SHALL show the Decision trail from the reducer's timeline state for the current Cursor.

7.2 WHEN the Cursor moves, THE Autopsy SHALL update the Decision trail so that it holds exactly the permission requests and outcomes at or before the Cursor, in order (`replay-core` 4.5).

7.3 THE Decision trail SHALL show, for each entry, the request, the answer (accepted, rejected or unresolved), the tool call it gates when there is one, and the Decider.

7.4 WHEN the user activates an entry of the Decision trail, THE Autopsy SHALL move the Cursor to that entry's Event and select it.

7.5 WHEN no permission request lies at or before the Cursor, THE Autopsy SHALL show an empty state for the Decision trail.

7.6 THE Autopsy SHALL show the number of entries by Decider (`user`, `policy`, `unknown`) at the Cursor.

7.7 WHILE a request is unresolved at the Cursor, THE Decision trail SHALL show it as unresolved. WHEN the Cursor reaches its outcome, THE Decision trail SHALL show it as answered.

### Requirement 8: Rejected and unrecognized records

**User Story:** As a developer, I want to see every record the app could not read, so that I know what the timeline leaves out.

#### Acceptance Criteria

8.1 WHEN a session is loaded, THE Autopsy SHALL show the count of Events, the count of rejected records, the count of `unrecognized` Events, the count of Core warnings and the count of blank lines (lines, not Blank-line entries).

8.2 THE Autopsy SHALL list every rejected record in the Issues list with its Source pointer, its reason and its class when Core gives one (such as `diagnostic`, `replay-core` 3.14). Blank lines are listed under 8.14.

8.3 THE Autopsy SHALL list every `unrecognized` Event in the Issues list with its Source pointer.

8.4 THE Autopsy SHALL list every Core warning in the Issues list with the Source pointer it names.

8.5 WHEN the user activates an Issues list entry, THE Autopsy SHALL show its raw text in the Raw record view, exactly as it appeared in the file (for a Blank-line entry, every line of its range).

8.6 WHEN the user activates an `unrecognized` Event entry, THE Autopsy SHALL also move the Cursor to it and select it.

8.7 THE Autopsy SHALL show the counts in 8.1 whenever they are zero, as "0", so that a clean file is distinguishable from a hidden one.

8.8 FOR ALL text inputs, THE Autopsy SHALL account for every line exactly once: every non-empty line as a Marker, a merged Marker member, or a rejected record entry, and every blank line as a member of one Blank-line entry (`replay-core` 9.5).

8.9 WHEN the Loaded session is an ACP stream whose run status is `incomplete` or `error`, THE Autopsy SHALL show the run status and, for `error`, the recorded error.

8.10 IF Core reports an unsupported ACP payload schema, THEN THE Autopsy SHALL show the value found and SHALL state that no Events were produced for that run (`replay-core` 3.3).

8.11 IF a Core adapter or reducer throws, THEN THE Autopsy SHALL show an error state that names the file, keep the previous Loaded session, and SHALL NOT show a blank page.

8.12 WHEN the Issues list has more than 200 entries, THE Autopsy SHALL keep it scrollable and operable by keyboard.

8.13 WHEN a loaded Session JSONL yields no `hook_run` Event, THE Autopsy SHALL show a quiet note that this log format may not record hook runs.

8.14 THE Autopsy SHALL list every blank line in the Issues list, and SHALL group each run of consecutive blank lines into one Blank-line entry that shows the first line number, the last line number and the number of lines in the run. A single blank line SHALL form a Blank-line entry with a count of 1.

### Requirement 9: Empty and all-rejected files

**User Story:** As a developer, I want a clear answer when a file holds nothing readable, so that I know whether the file or the app is the problem.

#### Acceptance Criteria

9.1 WHEN Core returns no Events for a loaded file, THE Autopsy SHALL show an empty-session state that gives the counts from 8.1 and the Issues list, in place of the Timeline.

9.2 WHEN the file is empty (zero bytes or whitespace only), THE Autopsy SHALL say that the file contains no records, and for a whitespace-only file SHALL also list its Blank-line entries.

9.3 WHEN every non-empty line of the file is a rejected record, THE Autopsy SHALL say that no line could be read, SHALL show the Format that was tried, SHALL list the rejected records, and SHALL offer to retry with the other Format.

9.4 THE Autopsy SHALL keep the load controls available in every empty or error state.

### Requirement 10: Layout and responsiveness

**User Story:** As a developer, I want a focused, readable view on a laptop or a phone, so that I can use it wherever I am.

#### Acceptance Criteria

10.1 THE Autopsy SHALL present a Timeline and a Drawer as its two main regions, and SHALL carry the Decision trail and Issues list as sections of the Drawer region or as panels beside it, as the design defines.

10.2 THE Autopsy SHALL NOT include a rule editor, a results table or a divergence strip.

10.3 WHILE the viewport is 1280 px wide, THE Autopsy SHALL show the Timeline and the Drawer together without horizontal page scroll.

10.4 WHILE the viewport is 390 px wide, THE Autopsy SHALL show the Narrow layout in which the Timeline, the Drawer, the Decision trail and the Issues list are all reachable, with no horizontal page scroll.

10.5 WHILE the Narrow layout is shown, THE Autopsy SHALL give each touch target at least 44 by 44 CSS pixels.

10.6 WHILE the Narrow layout is shown, THE Autopsy SHALL support moving the Cursor by tapping a Marker and by the jump controls.

10.7 THE Autopsy SHALL keep the Provenance label (when one applies), the Format, and the counts from 8.1 visible in a header region at both widths.

10.8 THE Autopsy SHALL wrap or scroll within its own region any long line of the Raw record view, so that the page itself does not scroll horizontally.

10.9 THE Autopsy SHALL use one light visual system defined only in `tokens.css`, with every text pair at 4.5:1 and every indicator at 3:1 in the contrast test, and SHALL share no stylesheet, token or component with Wards.

10.10 THE Autopsy SHALL show no native-looking control, and SHALL theme the browser surfaces (selection, caret, scrollbar, placeholder, focus ring).

10.11 THE Autopsy SHALL give each Marker its kind's icon and a Short label read from its Event (tool word and target base name for tool calls and permission requests; for a hook run, the hook name up to its first colon, then cut to 18 characters, so `New adapter: contract test, fixture, registration` reads `New adapter`), and SHALL show the loaded sample in the sample select.

10.12 WHEN a bundled sample with a Moment is loaded, THE Autopsy SHALL offer a control that moves the Cursor to the Moment's Event, and SHALL mark that Marker. WHEN the URL names a bundled sample and an Event, THE Autopsy SHALL open it with the Cursor there. THE moment callout SHALL say in plain words what happened. For the real sample it reads `The moment: Kiro writes approval-log.ts, and this repository's hook fires 48 ms later`, where the file name comes from the tool call and the delay is the difference of the tool call's and the hook run's recorded times (when either time is unknown, it reads `fires right after`).

10.13 THE Drawer SHALL show the Event's fields as labelled values and the raw record as a wrapped, key-highlighted mono block with a copy button.

10.14 THE smoke test SHALL save screenshots of the empty state, the Incident loaded with the Cursor on the Moment, the real sample loaded with the Cursor on its Moment, and a session with a permission request selected, at 1920x1080, 1536x864 at device scale 1.25, 2560x1440 and 390x844, into `apps/autopsy/test-results/screens/`. The real sample's Moment is saved at 1920x1080 and 390x844 at least.

10.15 THE Autopsy SHALL keep requirements 10.1 to 10.8, 11 and 13 true under the Visual system: the layout, copy meaning, accessible names, keyboard model and existing tests do not change except where this requirement set names the change (the Marker text, the Drawer heading text, the focus ring width, the drawer breakpoint and the URL read in 12.7).

10.16 WHILE the Narrow layout is shown, THE Timeline region SHALL NOT stay pinned to the top of the scroll area, so that it scrolls away with the page and the Drawer under it can use the whole window. The menu button of the narrow top bar SHALL have the accessible name `Menu`, and SHALL NOT share a name with any item in the menu.

10.17 WHILE the Incident is loaded with the Cursor on its Moment at 1920x1080, THE Drawer SHALL (from 1400 px wide, in two columns: the facts and the request details, then the linked events and source records) show the Moment's Arguments, the Linked events and the Source record inside the window, with the Source record's last line not cut by the bottom edge. The vertical spacing of the Drawer is set for that.

10.18 THE smoke test of 13.12 SHALL check 5.13 (the Moment's Marker lies between 30 % and 50 % of the track after `Go to it`, and the Marker 48 ms after it on the real sample is visible), 6.18 (the Drawer shows an Event right after a sample loads), 10.16 and 10.17, and SHALL save the screenshots of 10.14 again.

10.19 THE Drawer, from 1400 px wide, SHALL lay out every Event kind in two columns that start at the same top edge: the second column begins level with the facts list whatever the first column holds (a permission request's details, an outcome's details, a merged text). The two columns are two containers, so that a tall item in one never moves an item of the other, and the DOM order equals the visual order (11.1). The Drawer has no horizontal overflow. The smoke test SHALL check this at 1920x1080 on a tool call, a permission request, a tool result and a hook run from the Bundled samples.

10.20 THE `Autopsy` name in the header SHALL be a link or button with the accessible name `Autopsy`, and activating it SHALL return to the landing screen (the sample picker), closing the open session.

### Requirement 11: Accessibility

**User Story:** As a keyboard or screen reader user, I want to do everything with the keyboard and hear the state, so that the app is usable without a mouse.

#### Acceptance Criteria

11.1 THE Autopsy SHALL make every control reachable and operable with the keyboard, in an order that follows the visual order.

11.2 THE Autopsy SHALL show a visible focus indicator on every focusable element.

11.3 THE Autopsy SHALL give the file picker, the drop target, the sample chooser, the jump controls, each Marker, and each Drawer link a programmatic name.

11.4 WHEN the user cannot drag a file, THE Autopsy SHALL offer the file picker and the sample chooser as the way to load.

11.5 THE Autopsy SHALL expose the Timeline to assistive technology with a role and a name, and SHALL announce Cursor moves (5.9) and load results (counts from 8.1) in a live region.

11.6 THE Autopsy SHALL give text and interactive elements a contrast ratio of at least 4.5:1 against their background, and non-text indicators at least 3:1.

11.7 THE Autopsy SHALL NOT rely on colour alone to carry kind, actor, Decider or unresolved state.

11.8 WHERE the user's system asks for reduced motion, THE Autopsy SHALL not animate Cursor moves or panel changes.

11.9 THE focus ring SHALL be drawn only for `:focus-visible`. A heading that the app focuses with a script for assistive technology, such as the file name heading after a load, SHALL receive focus and SHALL NOT show a ring.

11.10 THE Options popover SHALL close on a click outside it, on Escape (with focus back on its button) and when a sample is chosen.

11.11 WHEN a session has loaded, THE Autopsy SHALL have moved focus to the summary heading by the time the loaded session is on screen, so that no focus move happens afterwards. A key pressed right after a load goes to the element that has focus in the loaded page, and focus never moves away from an element the person has just focused.

### Requirement 12: Static site and deployment

**User Story:** As a maintainer, I want the app to build into a static site that runs under a sub-path, so that it can be published on GitHub Pages.

#### Acceptance Criteria

12.1 THE Autopsy SHALL build with Vite into static files that need no server.

12.2 THE Autopsy SHALL build with the Vite option `base: './'`, so that every asset reference, including Bundled samples, is relative and the built site works when served under a sub-path.

12.3 THE Autopsy SHALL define `test` and `build` scripts in its workspace, so that `npm test` and `npm run build` from the repository root run them (`tech.md`), and SHALL define a separate `e2e:smoke` script for the browser check in 13.12.

12.4 THE Autopsy SHALL import Core only through `@spectertrace/core`, and SHALL NOT import from `packages/core/src/...` or from `apps/wards`.

12.5 THE Autopsy repository checks SHALL fail WHEN a source file in `apps/autopsy` imports a deep path of Core or any path in `apps/wards`.

12.6 THE Autopsy SHALL build and run in the current evergreen versions of Chrome, Firefox and Safari, with no Node-only API in the browser bundle.

12.7 THE Autopsy SHALL use one page URL with no client-side route. It SHALL read the query parameters `sample` (a Bundled sample id) and `event` (a tool call id) once at start, as 10.12 says, and SHALL NOT write the URL, store anything or call the network for them. Links to a user's own file or to a session that is not bundled are out of scope.

12.8 THE Autopsy SHALL add no runtime dependency beyond Core and Preact, and SHALL record Preact in `tech.md` with its justification (small size, component tests with Testing Library, no framework weight). Playwright SHALL be the only browser-test dependency, SHALL be a dev dependency only, and SHALL be recorded in `tech.md` as such.

### Requirement 13: Tests

**User Story:** As a maintainer, I want component, interaction and property tests, so that the app's behaviour stays correct as Core changes.

#### Acceptance Criteria

13.1 THE Autopsy test suite SHALL use Vitest, and SHALL include component and interaction tests that cover Requirements 1, 3, 4, 5, 6, 7, 8 and 9.

13.2 THE Autopsy test suite SHALL include a test for each of Requirements 1.8, 1.9, 1.10, 5.7, 6.6, 6.9, 6.11, 6.12, 8.10, 8.11 and 9.2.

13.3 THE Autopsy test suite SHALL include a test that loads a file by picking, by dropping and by sample choice with equal text and label, and checks that the three results are equal (1.12).

13.4 THE Autopsy test suite SHALL include a test that fails WHEN the app calls `fetch`, `XMLHttpRequest`, `navigator.sendBeacon` or a Storage API while loading and viewing a session (Requirement 2).

13.5 THE Autopsy test suite SHALL include a fast-check property: FOR ALL Event lists and sequences of user navigation actions (click, arrow key, jump, pointer hover), the Cursor is always a valid position, the Decision trail equals the reducer's trail for that Cursor, the selected Event is the Event at the Cursor after every click, key and jump action, a hover action changes neither Cursor nor selection, and running the sequence twice gives equal views (`replay-core` 4.7 to 4.9; `testing.md`: replay is deterministic).

13.6 THE Autopsy test suite SHALL include a fast-check property: FOR ALL text inputs, including malformed and truncated text, loading the text shows no thrown error, and the counts in 8.1, the Markers and the Blank-line entries account for every line (8.8), and every run of consecutive blank lines forms exactly one Blank-line entry with the right range and count (8.14).

13.7 THE Autopsy test suite SHALL include a fast-check property: FOR ALL Event lists, the Decider shown in the Drawer and in the Decision trail equals the Decider of the Event, and is `unknown` whenever the Event's Decider is `unknown` (6.6).

13.8 THE Autopsy test suite SHALL reuse Core's generators for Events and text where Core provides them, and SHALL record each shrunk counterexample as a fixed regression test (`testing.md`).

13.9 THE Autopsy test suite SHALL use synthetic or sanitized fixtures only, SHALL NOT read from `~/.kiro` or the network, and SHALL pass `npm run scan -- --all`.

13.10 THE Autopsy test suite SHALL include a check that every Bundled sample loads through Core with no thrown error and that every Event of the result passes Core's log contract validator.

13.11 THE Autopsy test suite SHALL include tests for keyboard operation of the Timeline, the jump controls and the Drawer links (Requirements 5 and 11), and a check that the Narrow layout and the 1280 px layout expose the same controls.

13.12 THE Autopsy repository SHALL include one Playwright smoke test that loads a Bundled sample at 1280x800 and at 390x844 (and saves the screenshots of 10.14), checks at each size that the page has no horizontal scroll, saves a screenshot at each size, and steps the Cursor with the keyboard and checks that the Drawer shows the Event at each new Cursor.

13.13 THE Autopsy SHALL run the Playwright smoke test only through the `e2e:smoke` script (12.3), and `npm test` SHALL NOT run it.

13.14 THE Autopsy test suite SHALL call Core's `lineAt`, `loadLog` and `coalesceChunks` and SHALL contain no app-local replacement for them, and no app-local `detectFormat`.

13.15 THE Autopsy test suite SHALL include a check over every Bundled sample: WHEN a tool result is linked to a tool call, both name the same tool (3.14).

## Open points

All points are resolved. Each entry gives the maintainer's decision.

1. **Format detection (1.5, 9.3). Resolved.** Detect the Format from content, with a manual override selector (1.5, 1.13). When neither Format fits, read the file as Session JSONL, show the rejected records, and offer to retry as the other Format (1.14, 9.3).
2. **Size limit (1.10). Resolved.** 25 MB as the starting figure, to be measured in the design. Above it, warn and offer "load anyway" (1.10, 1.15).
3. **Hook runs in Session JSONL. Resolved.** Show hook runs wherever Core reports them. When a loaded Session JSONL has none, say quietly that this log format may not record hook runs (8.13). If a real IDE session records hooks, that is a `replay-core` change, not an Autopsy change.
4. **Empty or all-rejected file (Requirement 9). Resolved.** An all-rejected file offers a retry with the other Format (9.3).
5. **Sub-path configuration (12.2). Resolved.** Relative asset paths with Vite `base: './'`. No deep links; bookmark links are out of scope (12.7).
6. **Placing rejected records on the Timeline (5.6). Resolved.** Place each rejected record between the nearest Events by Source pointer. "Next issue" covers rejected records, `unrecognized` Events and warnings (5.6).
7. **UI library (12.8). Resolved.** Preact is the one runtime dependency, recorded in `tech.md` with its justification (small size, component tests with Testing Library, no framework weight). No other runtime dependencies.
8. **Core availability. Resolved.** Autopsy implementation waits for the `replay-core` exports (adapters, reducer, chunk-merging function, validator), which are being built now. The design targets the public entry described in the `replay-core` design. Scaffolding and layout tasks may use the contract types that already exist.
9. **Raw record for merged Markers and diagnostics (4.5, 6.15). Resolved.** Step through merged Events one by one (6.15).
10. **Retaining the raw text. Resolved.** The file text is kept in memory only, and the line is looked up by Source pointer. It is never stored (2.3, 6.3).
11. **Reference device (4.10). Resolved.** Chrome on an Apple-silicon Mac at 1280 px. The design sets the figure from a measurement (4.10).
