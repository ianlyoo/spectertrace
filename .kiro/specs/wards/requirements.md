# Requirements: wards

## Introduction

`wards` is the second SpecterTrace app, in `apps/wards`. A developer who is about to add a rule to `~/.kiro/settings/permissions.yaml` wants to know what that rule would have done to a run that already happened, before trusting it. The developer loads one recorded session, types or pastes two candidate rule sets, A and B, and reads a table with one row per recorded request and the verdict of each rule set on it.

Wards answers per recorded request. It never predicts what the agent would have done after a request that a rule would have changed. Everything it shows after the first point where the two rule sets differ is marked "outcome unknown from here".

Wards reads logs, parses `permissions.yaml` text, evaluates rules and finds the first divergence only through `@spectertrace/core` (the `replay-core` spec): the adapters and `detectFormat`, `parsePermissions`, `evaluate`, `diverge` and the conformance profile. It has no matcher, no precedence logic and no log parser of its own. Where a criterion depends on core behaviour, it cites the `replay-core` criterion or Conformance row.

The layout is a rule editor, a results table and a divergence strip. It has no scrubber, no cursor and no event drawer. Those belong to `apps/autopsy` (spec `autopsy`), and the two apps stay different products (`product.md`).

This spec covers app behaviour, layout and tests. It does not change `packages/core` or `apps/autopsy`. Points that need a change there, or that the earlier specs do not settle, are listed under "Open points".

## Glossary

- **Wards**: the app in `apps/wards`.
- **Core**: the package `@spectertrace/core`, imported only through its public entry. Terms defined in `replay-core` (Event, Source pointer, Rule, Rule set, Effect, Request, Verdict, Mode, Decider, Conformance table, conformance profile) keep their meaning here.
- **Loaded session**: the Events, rejected records and warnings that Core's `loadLog` returned for one file or sample, with its file label, the format used and the workspace root in force.
- **Workspace root**: the root folder of the recorded run, as text. Core reads one from the log when the log shows exactly one; the user, or a Bundled sample's manifest, may supply one that overrides it (1.14).
- **Rule text**: the `permissions.yaml` text in one editor. A whole file, or only a few rules, may be pasted.
- **Candidate**: one of the two Rule sets, A or B, parsed from its Rule text.
- **Baseline**: the Candidate that a comparison is measured against. It is always A.
- **Recorded request**: one row of Core's `diverge` result. It stands for one recorded tool call, in log order, whether or not a Request could be built from it.
- **Result row**: one row of the results table, for one Recorded request.
- **Verdict cell**: the part of a Result row that shows one Candidate's Verdict.
- **Recorded decision**: the permission outcome that the log holds for a Recorded request, linked by Core, with the Decider that Core reports.
- **Headless toggle**: the control that sets Core's Mode to `headless` (on) or `interactive` (off).
- **Verdict effect**: an Effect, or `unanswered` (`replay-core` 5.7): in a headless run Kiro raises the permission request for an `ask` and cancels it because nobody can answer, so the call does not run. It is neither a rule's `deny` nor a person's rejection.
- **Cannot assess**: a Verdict with status `cannot-assess`, or an item of the pasted text that Wards cannot evaluate. It is shown with its reason and never as an Effect.
- **Divergence point**: the Result row that the divergence strip marks (Requirement 7).
- **Dimmed part**: the Result rows after the Divergence point.
- **Checked shape**: a rule shape that Core's checked-shape lookup reports as checked, with the Kiro versions and Conformance row ids it returns.
- **Unmodelled content**: as defined in `replay-core`: valid content of a `permissions.yaml` that Core does not evaluate.
- **Incident**: the one Bundled sample, a synthetic headless run (an ACP stream) in which an agent edits the README and adds `/.kiro/` to `.gitignore`. The file writes ran because the run trusted the tools, so the log holds no permission request for them. Core ships it as a sample asset with its manifest, and both apps import it from Core at build time.
- **Bundled sample**: a session that Core ships as a sample asset with its manifest, or a Golf fixture of Wards (Requirement 14), with a Provenance label (`synthetic` or `sanitized from a real Kiro session`).
- **Base path**: the sub-path under which the static site is served on GitHub Pages.
- **Narrow layout**: the layout used below the breakpoint that the design sets (target: usable at 390 px wide).

## Requirements

### Requirement 1: Loading a recorded session

**User story:** As a developer, I want to load a recorded Kiro run in three ways, so that I can start from a file I have, a file I can drag in, or an example.

#### Acceptance Criteria

1.1 WHEN the user chooses a file with the file picker, THE Wards SHALL read it as text in the browser and pass the text to a Core adapter.

1.2 WHEN the user drops a file onto the drop target, THE Wards SHALL treat the file as if it had been chosen with the file picker.

1.3 WHEN the user chooses the Incident or another Bundled sample, THE Wards SHALL take its text, file label, format and workspace root from Core's sample asset and manifest (imported at build time through Core's public entry) and SHALL load it through the same function as a file.

1.4 THE Wards SHALL load every session through Core's `loadLog(text, label, format?)`, which detects the format, chooses the adapter and falls back (`replay-core` 10.6), SHALL show the format it used, and SHALL let the user override it with a format selector, passing the choice as the `format` argument. THE Wards SHALL contain no detection, adapter choice or fallback logic of its own.

1.15 THE format selector SHALL offer "Auto" and one plain label for each format that Core's `loadLog` accepts as a choice: "Session JSONL", "ACP stream" and "Approval log". THE Wards SHALL show the format that was used with the same plain label, and SHALL take the list of choices from Core's choices, so that a format Core adds is not left out silently.

1.5 THE Wards SHALL pass the file name or sample name to the adapter as the file label.

1.6 WHEN `loadLog` reports that it fell back because the content matched neither format, THE Wards SHALL show the count of rejected records and SHALL offer to retry with the ACP stream format.

1.7 WHEN a Loaded session has rejected records, `unrecognized` Events or warnings, THE Wards SHALL show their counts next to the session name. THE Wards SHALL NOT list or drill into them, because that is Autopsy's work.

1.8 WHEN a new session is loaded while another is open, THE Wards SHALL replace the open Loaded session and recompute the results table, and SHALL keep the Rule text of both editors unchanged. THE Wards SHALL set the workspace root field as 1.14 says.

1.9 IF the user drops more than one file, THEN THE Wards SHALL load the first file and SHALL tell the user that the others were ignored.

1.10 IF a file cannot be read, THEN THE Wards SHALL show an error that names the file and SHALL keep the previously open Loaded session unchanged.

1.11 IF a file is larger than 25 MB (the starting figure; the design sets the final figure from a measurement), THEN THE Wards SHALL warn with the limit and the file size, SHALL offer "load anyway", and SHALL keep the previous Loaded session until the user chooses it.

1.12 THE Wards SHALL give the same result for a file loaded by picking, by dropping and by sample choice when the file text and file label are equal.

1.13 WHILE no session is loaded, THE Wards SHALL show an empty state that offers the three ways to load and SHALL show no results table. THE empty state SHALL show the title of each Bundled sample once: for a sample other than the Incident, the title is the text of its load button (accessible name "Load " followed by the title), with its provenance label (synthetic or sanitized) next to it, and no second line repeats it. The Incident keeps its "Load the Incident" button and its own title line with its label. At rest the load button of an extra sample SHALL read as a control (a visible border, as the other quiet buttons), and at 390 px wide its "Load" SHALL align with the first line of the title.

1.14 THE Wards SHALL provide an optional text field, "Workspace root of the recorded run", empty by default. WHEN it is not empty, THE Wards SHALL pass its trimmed text to Core's `diverge` as `workspaceRoot`, which overrides the root that Core reads from the log (`replay-core` 5.18). WHEN it is empty, THE Wards SHALL NOT pass the option, so that Core uses the log's root, and SHALL NOT pass `null`, which would say that there is none. WHEN a Bundled sample's manifest names a workspace root, THE Wards SHALL fill the field from it when the sample is chosen, so that the Incident needs no typing. WHEN any other session is loaded, THE Wards SHALL empty the field. WHEN the field changes, THE Wards SHALL recompute the table. WHEN any Verdict is `cannot-assess` with the code `no-workspace-root`, THE Wards SHALL say next to the field that some rows need a workspace root, without a count, and SHALL leave the rows as Core returned them. THE Wards SHALL NOT validate or interpret the text, and SHALL show Core's reason for a root that Core cannot use.

1.16 (r3.1) THE Wards SHALL load every Bundled sample, lazy or not, through Core's `loadSampleText` and then Core's `loadLog`, the same path Autopsy and `npm run compare` use, so that a lazy sample (its `text` is the empty string) is never parsed from its empty `text`. A test over every Bundled sample SHALL load it through Wards' own load path and assert that it is read in the format its manifest names, with no "matched neither format" notice, and with at least one Recorded request where the sample holds tool calls. A Playwright step SHALL click the real session on the start screen and see its requests.

### Requirement 2: Local-only handling

**User story:** As a developer, I want my session and my rules to stay in my browser tab, so that I can test them against a real log without exposing either.

#### Acceptance Criteria

2.1 THE Wards SHALL process every loaded file and all Rule text inside the browser tab only.

2.2 THE Wards SHALL make no network request at runtime, except for loading its own static assets from the Base path.

2.3 THE Wards SHALL NOT write a loaded file, Rule text, a Verdict or any value derived from them to `localStorage`, `sessionStorage`, `IndexedDB`, cookies or the Cache API.

2.4 THE Wards SHALL bundle all scripts, styles, fonts and Bundled samples, with no CDN reference.

2.5 WHEN the user closes or reloads the tab, THE Wards SHALL hold no loaded session and no Rule text afterwards.

2.6 THE Wards SHALL NOT log to the console, upload or send to any analytics service the text of a loaded file or Rule text, or any part of them.

2.7 THE Wards SHALL write to the clipboard only when the user activates a copy button (Requirement 9), and only the text of that button's snippet.

### Requirement 3: Rule editor

**User story:** As a developer, I want to type or paste two rule sets side by side, so that I can compare them on the same run.

#### Acceptance Criteria

3.1 THE Wards SHALL show two Rule text editors, labelled A and B, side by side in the 1280 px layout, and one above the other in the Narrow layout.

3.2 WHEN the Rule text of an editor changes, THE Wards SHALL parse it with Core's `parsePermissions` and SHALL recompute the results table from the new Candidate, without a submit action.

3.3 THE Wards SHALL accept a whole pasted `permissions.yaml` file, or any part of one that Core's parser accepts, and SHALL use the field names `capability`, `match`, `exclude` and `effect` and the effects `allow`, `ask`, `deny` and `evaluate` as Kiro writes them.

3.4 WHEN Core's parser returns a parse error, THE Wards SHALL show the error with its line number next to the editor, and SHALL keep evaluating with the rules that did parse.

3.4a THE Wards SHALL write every message of Core that it shows (parse errors, invalid rules, Cannot assess items, Verdict reasons) in words only: a Conformance row id, a decision id or the like SHALL NOT appear in the main text. The ids that a message carried SHALL be shown only inside a disclosure labelled "checked against" (9.2).

3.5 WHEN Core reports a Rule as invalid (`replay-core` 5.13), THE Wards SHALL list it with its line and reason, SHALL NOT use it for any Verdict, and SHALL mark every Verdict cell of that Candidate as made with an invalid rule present.

3.6 WHEN the pasted text holds Unmodelled content that Core's parser reports (`replay-core` 5.19: a rule for a capability Core does not model, including `all`, `builtin` and `filesystem`; a `policies:` key; a `workspaceTrusted:` key; an unknown top-level key), THE Wards SHALL list each item under "Cannot assess" with its line and the reason that Core gives, and SHALL NOT drop any silently and SHALL NOT evaluate it.

3.7 WHERE a Candidate has Unmodelled content, THE Wards SHALL show next to that Candidate's Verdict cells that the verdicts do not cover that part, using the `unmodelledPresent` flag that Core sets on every Verdict (`replay-core` 5.20), so that the user does not read them as the behaviour of the whole file.

3.8 WHEN the Rule text of an editor is empty, THE Wards SHALL evaluate it as an empty Rule set and SHALL label the Candidate "no rules, Kiro's built-in defaults only".

3.9 THE Wards SHALL list the valid rules of each Candidate under its editor, one entry per rule, with capability, match, exclude, effect and the line in the Rule text.

3.10 THE Wards SHALL show for each Candidate the line "evaluated with: your rules, and Kiro's built-in defaults as recorded in the conformance profile", so that the user knows that rules the text does not hold are not missing from the comparison.

3.11 WHEN the user chooses the Incident, THE Wards SHALL fill editor A and editor B with the Incident's two rule sets (Requirement 10), and SHALL offer "reset to the incident's rules". THE Wards SHALL NOT replace Rule text the user has edited without that choice. Choosing any other Bundled sample leaves the Rule text unchanged.

3.12 THE Wards SHALL parse Rule text with Core only, and SHALL contain no YAML parsing, glob matching or precedence logic of its own.

3.13 IF the Rule text is larger than the limit that Core's parser enforces, THEN THE Wards SHALL show Core's error and SHALL keep the previous Candidate.

3.14 THE Wards SHALL offer a disclosure "Rule syntax" with each rule editor (both comparison editors and the Golf editor): the fields `capability` (`fs_read`, `fs_write`), `match`, `exclude` and `effect` (`allow`, `ask`, `deny`) with one line each, one example with `match`, one example with `exclude`, and the precedence "deny beats ask, ask beats allow". Every name and value in it SHALL be one that the conformance profile checked, so the reference SHALL NOT teach a shape that Wards cannot assess. An empty editor SHALL show a one-line placeholder that points to it. The examples SHALL parse without error with Core's parser, and a test SHALL check that.

3.15 A line longer than the editor SHALL scroll inside the editor and SHALL NOT make the page scroll sideways, at 390 px and at 1280 px.

3.16 THE editors SHALL grow with their text between a minimum and a maximum height (a starting figure of 6 to 14 lines), and scroll inside beyond the maximum, so that a short rule set does not leave an empty panel.

### Requirement 4: Results table

**User story:** As a developer, I want one row per recorded request, so that I can see what each rule set would have done to each call.

#### Acceptance Criteria

4.1 THE Wards SHALL build the results table from Core's `diverge` result, with one Result row for each Recorded request, in log order, and no other rows.

4.2 THE Wards SHALL show, for each Result row: the request in plain words, the Verdict of A, and the Verdict of B.

4.3 THE Wards SHALL write the request in plain words from the Core Request (for example "write to `.gitignore`"), and WHEN no Request could be built, from the tool name recorded in the log and the reason Core gives.

4.4 THE Wards SHALL show the Verdict as one of: `allow`, `ask`, `deny`, "Kiro decides at run time" (for `evaluate`), "unanswered" (Requirement 6), or "Cannot assess" with Core's reason. THE Wards SHALL show `unanswered` with a label, a shape and a style that differ from those of `deny`.

4.5 WHEN the winning effect is `evaluate`, THE Wards SHALL show "Kiro decides at run time" and SHALL NOT show a simulated outcome (`replay-core` 5.6).

4.6 THE Wards SHALL tell Verdict words apart by their text as well as by colour or shape.

4.7 THE Wards SHALL show in each Verdict cell, or in an expansion of it that the keyboard reaches, the deciding rule (its Candidate and line), or "no rule matched: Kiro's built-in default" WHEN Core reports no deciding rule, and the reason that Core returns, worded as 3.4a says and with the number agreeing with its noun ("the 1 rule that applies"). WHEN the Verdict is "file refused", THE explanation SHALL state only the refusal: it SHALL NOT name a deciding rule or the built-in default.

4.8 THE Wards SHALL show shell calls as "Cannot assess" with Core's reason WHILE Core returns `cannot-assess` for `shell`, and SHALL show a Verdict for them only WHEN Core returns a Verdict effect. THE Wards SHALL NOT decide itself which capabilities are supported.

4.9 THE Wards SHALL show the count of Result rows that are "Cannot assess" on either side, by reason, in the summary (Requirement 5), and SHALL keep such rows in the table in their log position.

4.10 WHEN a Result row is not comparable (`replay-core` 8.3), THE Wards SHALL NOT mark it as a difference and SHALL NOT count it as one.

4.11 WHEN a Result row's two Verdict effects differ (`replay-core` 8.2), THE Wards SHALL mark the row as differing with text as well as colour, once: the Divergence point carries the marker of 7.3 and no second "differs" tag. A row where one side is `deny` and the other `unanswered` differs.

4.12 THE Wards SHALL show a Source pointer for each Result row as plain text (file label and line or stream index), so that the user can find the record in the file, and SHALL NOT show the raw record.

4.13 THE Wards SHALL keep the table reachable with the keyboard, and SHALL expose each Result row's cells to assistive technology with column headers.

4.14 THE Wards SHALL show no prediction of what the agent would have done after a request. Every sentence it writes about a Verdict SHALL be about that recorded request only.

4.15 WHILE the Loaded session has no Recorded requests, THE Wards SHALL show a message that says so exactly once (the summary headline and the table's empty text SHALL NOT both say it), and SHALL show a table with zero rows and no divergence point.

4.16 WHEN a Result row's Request was built from a tool row that the adapter declares and no Kiro recording shows (`declaredRow` of `DivergenceRow`, `replay-core` 13.7), THE explanation of both its Verdicts SHALL say in words that the log names an action and not a Kiro tool, that Wards reads "read" and "write" as reading and writing a file, and that Kiro's own recordings do not show that mapping. The row id SHALL be shown only inside "checked against".

4.17 WHEN the recorded tool call carries the text it replaces and the text it puts in its place, and the second begins with the first, THE Wards SHALL add to the request words what the write adds, as "adds `TEXT`" (the added text without its line break, cut to 40 characters), so that two writes to one file can be told apart. THE Wards SHALL NOT show the raw record or any other argument.

### Requirement 5: Baseline and denominator

**User story:** As a developer, I want every comparison to say what it is measured against and over how many requests, so that a number is never read as more than it is.

#### Acceptance Criteria

5.1 THE Wards SHALL write every comparison in the form "A vs B over N recorded requests", where A is the Baseline and N is the number of Recorded requests the comparison counts.

5.2 THE Wards SHALL NOT write "vs your Kiro defaults", "vs Kiro", or any other baseline than A in a comparison.

5.3 WHEN the Candidates differ at a Divergence point, THE Wards SHALL count rows only up to and including the Divergence point, and SHALL state both numbers, in the form "A vs B over the first K of N recorded requests; later rows are not counted" (Requirement 7).

5.4 WHEN the Candidates never differ, THE Wards SHALL state "no difference over N recorded requests", and SHALL list the count of not comparable rows beside it, so that the sentence is not read as covering them.

5.5 THE Wards SHALL show in the summary, over the counted rows: the number of rows where A and B differ, the number not comparable, and the number compared.

5.6 THE Wards SHALL take N from the number of Result rows and SHALL take the differing and not comparable counts from the Result rows, so that a count never disagrees with the table.

5.7 THE Wards SHALL show no count for the Dimmed part (Requirement 7.4).

### Requirement 6: Recorded decision and headless mode

**User story:** As a developer, I want to see what the log recorded for a call without mistaking it for what a rule says, and to see what a non-interactive run would do with an `ask`.

#### Acceptance Criteria

6.1 WHERE the log holds, for at least one Recorded request, a permission request or a tool result, THE Wards SHALL show a third column, headed "Recorded in the log", and WHERE it holds neither, THE Wards SHALL omit the column.

6.2 THE Wards SHALL word a recorded accept as "recorded: accepted by `<decider>`", with the Decider that Core reports (`user`, `policy`) and SHALL word a recorded accept whose Decider is `unknown` as "recorded: accepted, decider not shown in the log". THE Wards SHALL NOT infer a Decider (`replay-core` 1.11).

6.3 THE Wards SHALL word a recorded reject as "recorded: rejected by `<decider>`" in the same way, and an unresolved request, and a request that the log shows as cancelled with no answer (`replay-core` 3.16), as "recorded: asked, no answer in the log".

6.4 WHEN the log holds no permission request for a Recorded request, THE Wards SHALL word the cell from what the log does show, using the linked tool result that Core reports: "recorded: no permission request in the log; the call ran" WHEN the result shows success, "recorded: no permission request in the log; the call failed" WHEN it shows failure, and "recorded: no permission request in the log" otherwise. THE Wards SHALL NOT say that a rule allowed the call, and SHALL NOT call the call allowed, because the log does not show who or what let it run.

6.5 THE Wards SHALL show a Recorded decision only in the "Recorded in the log" column, in a style that differs from the Verdict cells, and SHALL NOT show it as a policy Verdict, because an accept answers a prompt and an `allow` skips one.

6.6 THE Wards SHALL NOT use a Recorded decision to choose, change or colour a Verdict, and SHALL NOT count it in any comparison (`replay-core` 8.8).

6.7 THE Wards SHALL provide a Headless toggle, off by default, that is a labelled control reachable and operable with the keyboard and that exposes its state to assistive technology.

6.8 WHEN the Headless toggle is on, THE Wards SHALL obtain every Verdict from Core with Mode `headless` and SHALL recompute the table, the summary and the divergence strip.

6.9 WHILE the Headless toggle is on, THE Wards SHALL show no `ask` in any Verdict cell, and SHALL show a Verdict that Core returns as `unanswered` (an `ask` in a non-interactive run, `replay-core` 5.7) as "unanswered", with the plain reason that the call does not run because nobody could answer the prompt. THE Wards SHALL NOT word `unanswered` as a denial, a block or a rejection, because it is neither a rule's `deny` nor a person's rejection, and SHALL keep a rule's `deny` worded as `deny`.

6.10 WHILE the Headless toggle is on, THE Wards SHALL show a caption near the table that uses the wording of `replay-core` 5.7: in a non-interactive run Kiro raises the permission request and cancels it because nobody could answer, so the call does not run, and this is neither a rule's `deny` nor a person's rejection.

6.11 WHILE the Headless toggle is on, THE Wards SHALL leave the "Recorded in the log" column unchanged, because the recorded run was what it was.

6.12 WHEN the Headless toggle is off, THE Wards SHALL show `ask` as `ask`, without the caption of 6.10 and without `unanswered`.

### Requirement 7: Divergence strip

**User story:** As a developer, I want to see the first request where my two rule sets part ways, so that I do not read what comes after it as if it were known.

#### Acceptance Criteria

7.1 THE Wards SHALL show a divergence strip with one cell for each Result row, in log order, using the Result row's own text label ("differs", "same", "not comparable").

7.2 WHEN Core's `firstDifference` is a row index, THE Wards SHALL mark that Result row, in the table and in the strip, as the Divergence point.

7.3 WHILE the Headless toggle is on, THE Wards SHALL set the Divergence point to the earlier of Core's `firstDifference` and the first Result row where either Candidate's Verdict is `unanswered`, and SHALL label the marker with its reason: "A and B differ here", or "the call does not run here, because nobody could answer". THE Wards SHALL say that the marked call does not run and SHALL NOT say that the run stops, because Kiro's recorded behaviour is that the one call fails and the agent may continue.

7.4 THE Wards SHALL dim every Result row after the Divergence point, in the table and in the strip, SHALL label the Dimmed part "outcome unknown from here", and SHALL show no count, percentage or tally for it.

7.5 WHILE a Divergence point exists, THE Wards SHALL keep the Verdict cells of the Dimmed part readable, because each is still the evaluation of one recorded request, and SHALL keep the dimmed state distinguishable without colour.

7.6 WHEN no Divergence point exists, THE Wards SHALL show no dimmed part and SHALL say "no point where A and B differ".

7.7 THE Wards SHALL take the strip from Core's `diverge` result, and SHALL NOT compute a difference between Effects itself (3.12).

7.8 THE Wards SHALL keep the strip non-modal and free of a cursor, a draggable handle, a selected-position state and a detail panel. WHEN the user activates a strip cell, THE Wards SHALL move keyboard focus to that Result row and SHALL NOT change anything else.

7.9 WHEN a Candidate or the Mode changes, THE Wards SHALL move the Divergence point to the new first point and SHALL NOT keep the old one.

7.10 THE Wards SHALL keep the strip reachable with the keyboard, SHALL give each cell an accessible name that includes the row's position and its label, and WHEN the number of rows exceeds what fits, SHALL group cells so that the strip stays within the viewport width.

### Requirement 8: Local simulation, not a prediction

**User story:** As a developer, I want Wards to say what its answers are, so that I do not take them for Kiro's own.

#### Acceptance Criteria

8.1 THE Wards SHALL state, in one fixed place on the page, that it replays recorded requests under the two rule sets and does not predict what the agent would have done next.

8.2 THE Wards SHALL NOT show a Verdict for a request that the log does not hold.

8.3 THE Wards SHALL say, in the same place as 8.1, that Verdicts follow the conformance profile of this build, SHALL show the versions that Core's profile information lists (`replay-core` 5.21) in the form "recorded in Kiro IDE 1.5.11 and kiro-cli 3.5.0" (the version strings already start with the product name, so the word "Kiro" is not added before them, and several are joined with commas and a final "and"), and WHILE that list is empty or decisions are pending SHALL say that no behaviour is recorded yet or name the pending decisions, so that the user does not read a Verdict as checked in Kiro.

8.4 WHEN Core returns `cannot-assess` with the code `conformance-pending`, THE Wards SHALL show it as "Cannot assess" with Core's reason, and SHALL NOT replace it with a default.

### Requirement 9: Copy out

**User story:** As a developer who has found a rule that does what I want, I want to copy it into my own permissions file, and to know whether Kiro itself has been seen to behave that way.

#### Acceptance Criteria

9.1 THE Wards SHALL decide whether a valid rule is inside the Checked shapes only by Core's checked-shape lookup (`replay-core` 5.22), and SHALL contain no list of checked shapes of its own.

9.2 WHERE the lookup says a rule's shape is checked, THE Wards SHALL show a copy button for that rule and the label "checked in `<version>`", with the versions that the lookup returns (several are joined with commas and a final "and"). Core's version strings already start with the product name (for example "kiro-cli 3.5.0"), so THE Wards SHALL NOT add the word "Kiro" before them, and SHALL show the Conformance row ids that the lookup returns only inside a disclosure labelled "checked against" that the keyboard reaches. An id SHALL NOT be the main text of any line.

9.3 WHERE a rule's shape is not a Checked shape, THE Wards SHALL show the label "local simulation only", SHALL show no copy button, and SHALL say why in words, naming the shape: for example "no copy button: an allow rule on fs_write with no match and exclude patterns (dotfile, globstar) was not among the shapes checked against Kiro". WHEN the lookup says the capability is not modelled, the sentence says so. WHEN a Candidate has valid rules and none can be copied, THE disclosure SHALL say so in its summary ("Rules you can copy (0 of 2)") and its body SHALL give the reasons.

9.4 WHEN the user activates a copy button, THE Wards SHALL put on the clipboard a snippet that holds that rule alone, in the `rules:` layout of `permissions.yaml`, and SHALL confirm the copy in text. THE Wards SHALL produce the snippet with Core's rule formatter (`formatRules`) and SHALL NOT add a YAML dependency or write YAML text itself.

9.5 THE Wards SHALL introduce the snippet as text for the user's `~/.kiro/settings/permissions.yaml`, and SHALL NOT offer to write or download a file, and SHALL NOT produce a path that belongs to a repository.

9.6 THE Wards SHALL ensure that parsing the copied snippet with Core's `parsePermissions` returns a Rule equal to the copied rule (equal canonical key, `replay-core` 7.3).

9.7 IF the clipboard cannot be written, THEN THE Wards SHALL show the snippet in a selectable text area and SHALL say that the copy failed.

9.8 THE Wards SHALL NOT copy rules that are invalid, or that Core does not evaluate, and SHALL show "local simulation only" or the invalid reason for them.

9.9 THE Wards SHALL keep the "checked in" label and the copy button independent of any Verdict in the table: a Checked shape says that Kiro was seen to treat this shape as the profile records, not that it is a good rule.

### Requirement 10: The bundled incident

**User story:** As a visitor, I want a ready-made incident, so that I can see what the app shows before I have my own log.

#### Acceptance Criteria

10.1 THE Wards SHALL offer the Incident from Core's sample asset: a synthetic headless run of five calls: it reads the README, edits it (`tool-0002`), reads `.gitignore`, adds `/.kiro/` to it (`tool-0004`, the moment) and adds `.cache/` to it. THE log SHALL hold no permission request for the file writes, because the run trusted the tools. THE Wards SHALL label it `synthetic` next to its name in the chooser and on the main view while it is open, and SHALL say in its caption that a trusted run did this and that Wards shows what rule A and rule B would have done to the same requests.

10.2 THE Wards SHALL import the Incident, its manifest entry (title, label, format, file label, workspace root, moment) from Core through Core's public entry, SHALL keep no copy of it, and SHALL hold only the Incident's two rule texts and the id of the README row in `apps/wards/fixtures`, keyed by the Incident's id. THE Incident SHALL contain no path, email, key or account id (`data-safety.md`), which is checked in Core.

10.3 THE Wards repository checks SHALL fail WHEN a Bundled sample that Wards lists, or a Golf fixture, has no manifest entry or an entry with a label other than the two allowed values, and WHEN the Incident's rule texts or README row id name an Incident that Core does not ship.

10.4 THE Incident's rule set A SHALL ask on every `fs_write`, and its rule set B SHALL allow writes inside the workspace and ask on `.gitignore`. THE Incident's manifest SHALL name the workspace root of the run, so that requests with absolute paths can be assessed (1.14).

10.5 WITH the Incident loaded, A and B in their editors and the Headless toggle off, THE Wards SHALL show the README edit as the Divergence point (A `ask`, B `allow`). WITH the toggle on, THE Wards SHALL show every `.gitignore` write under B as `unanswered` and the README edit as the Divergence point (A `unanswered`, B `allow`), with the reason that the call does not run because nobody could answer, and SHALL NOT show any of them as `deny`.

10.6 (amended by 10.11) THE Wards SHALL show the Incident's moment as plain text in its caption, as Core's manifest records it: the tool call id and Source pointer of the `.gitignore` write that adds `/.kiro/`, so that the same moment can be found in Autopsy. The README edit, where A and B diverge, is a different row and SHALL be named as that.

10.7 THE Wards repository checks SHALL fail WHEN `apps/wards` holds a file with the Incident's name or content, so that the Incident exists once, in Core. THE Wards SHALL NOT compare it with a copy in Autopsy: both apps import the one asset (11.4).

10.8 THE Wards SHALL pass `npm run scan -- --all` with the Incident present.

10.11 THE Incident's notice SHALL be written for a first-time viewer and SHALL say: what the run did (a trusted headless run edited README.md and appended `/.kiro/` to .gitignore, with no prompt); what rule set A does (asks before every write, so it interrupts the harmless README edit at request 2); what rule set B does (allows writes in the workspace but asks on .gitignore, so README passes and the .gitignore write at request 4 is caught); and why the rows after the first difference are dimmed (once the rules differ, the rest of the run might have gone differently). The numbers SHALL be computed from the view. The tool call ids and Source pointers of 10.6 SHALL stay available inside a disclosure "details". The notice SHALL stay short enough for 11.14.

### Requirement 11: Layout and different products

**User story:** As a maintainer, I want Wards to be its own tool, so that the two apps are not one app in two skins.

#### Acceptance Criteria

11.1 THE Wards SHALL lay out three regions in this order: the rule editor (A and B side by side), the results table, and the divergence strip.

11.2 THE Wards SHALL have no scrubber, no cursor, no timeline of Markers, no event drawer, no decision trail and no raw record view, and SHALL NOT offer next-or-previous event navigation.

11.3 THE Wards SHALL NOT reuse Autopsy's timeline or drawer components, because Wards imports nothing from `apps/autopsy`.

11.4 THE Wards SHALL import Core only through `@spectertrace/core`, and SHALL NOT import from `packages/core/src/...` or from `apps/autopsy`. THE Wards repository checks SHALL fail WHEN a source file in `apps/wards` does.

11.5 WHEN behaviour is needed by both apps, THE Wards SHALL ask for it in Core (a change to `replay-core`), and SHALL NOT copy it.

11.6 THE Wards SHALL be readable at 1280 px with no horizontal page scroll.

11.7 THE Wards SHALL be usable at 390 px: no horizontal page scroll, no button label that breaks inside a word (the file bar's actions take a layout that fits), editors one above the other, the Headless toggle and both Candidates' controls reachable, and the table shown as cards, one card per Result row, with the same content and the same Divergence marker and dimming as the table.

11.8 THE Wards SHALL expose the same controls and the same information in the Narrow layout and in the 1280 px layout.

11.9 THE Wards SHALL be fully operable with the keyboard: every control, the table's rows, the strip, the copy buttons, and the expansions, with a visible focus indicator and a logical focus order.

11.10 THE Wards SHALL meet WCAG 2.2 AA contrast for text and controls, SHALL NOT use colour alone to carry a Verdict, a difference, a Divergence point or the dimmed state, and SHALL announce changes of the summary and the Divergence point to assistive technology.

11.11 WHEN the Loaded session has 5,000 Recorded requests and the user edits Rule text, THE Wards SHALL show the updated table within 300 ms of the end of typing (the starting figure; the design sets the final figure from a measurement) on Chrome on an Apple-silicon Mac at 1280 px, and SHALL keep the editor responsive while it computes.

11.12 THE Wards SHALL use one dark visual system defined only in `tokens.css` (surfaces, text, one accent, verdict tones), SHALL list every text pair of it in the contrast test at 4.5:1 and every indicator pair at 3:1, and SHALL use the accent only for the primary action, the current selection, the focus ring and the Divergence marker. THE visual system SHALL use no gradient, glow, glass, one-sided accent bar, emoji or nested card.

11.13 THE Wards SHALL show no native-looking control: buttons, file picking, the format select, the mode control and disclosures SHALL be styled from the tokens, and the browser surfaces (text selection, caret, scrollbars, placeholder and focus ring) SHALL be themed. Styling SHALL NOT remove a control's accessible name, role, state or keyboard operation.

11.14 WHEN a log is loaded at 1920x1080, THE first screen SHALL show both editors and at least the first three Result rows without scrolling, with the strip not covering any of them. WITH the Incident loaded and the page at the top, the first screen SHALL show both editors, the Incident's notice and all five Result rows, above the strip.

11.15 THE Wards SHALL show each Verdict with an icon and a word. THE icons SHALL be inline SVG from one set with one stroke width, and no text glyph SHALL stand in for an icon.

11.16 THE smoke test SHALL wait for verdict transitions to finish before it saves a screenshot, and SHALL save screenshots of the empty state, the Incident in both modes, and Permission Golf (unsolved and solved) at 1920x1080, 1536x864 at device scale 1.25, 2560x1440 and 390x844 into `apps/wards/test-results/screens/`.

11.17 AT 390 px THE divergence strip SHALL either be compact or not sticky, and SHALL keep its heading and the request numbers of its cells visible. It SHALL NOT float unlabelled boxes over the editors.

11.18 AT every width from 720 px up, each Verdict chip in the Results table SHALL show its whole word on one line, whatever the mode and the length of the request text. THE A and B columns SHALL be as wide as the longest chip needs (the icon, the word "unanswered" and the chevron), so that they keep the same width when the mode changes.

### Requirement 12: Static site

**User story:** As a maintainer, I want Wards to build into a static site that runs under a sub-path, so that it can be published on GitHub Pages.

#### Acceptance Criteria

12.1 THE Wards SHALL build with Vite into static files that need no server.

12.2 THE Wards SHALL build with `base: './'`, so that every asset reference, including Bundled samples, is relative and the built site works under a sub-path.

12.3 THE Wards SHALL define `test` and `build` scripts in its workspace, so that `npm test` and `npm run build` from the repository root run them, and SHALL define a separate `e2e:smoke` script for 13.10 that `npm test` does not run.

12.4 THE Wards SHALL use one page URL with no client-side route. Links to a session, to a rule or to a Result row are out of scope.

12.5 THE Wards SHALL build and run in the current evergreen versions of Chrome, Firefox and Safari, with no Node-only API in the browser bundle.

12.6 THE Wards SHALL add no runtime dependency beyond Core and the UI library, and SHALL record the library in `tech.md` with its justification (see Open point 9).

### Requirement 13: Tests

**User story:** As a maintainer, I want component, interaction and property tests, so that the app's behaviour stays correct as Core changes.

#### Acceptance Criteria

13.1 THE Wards test suite SHALL use Vitest and SHALL include component and interaction tests for Requirements 1 to 12, using Core through its public entry, and SHALL NOT mock Core's `evaluate`, `diverge` or `parsePermissions` in tests that check a Verdict or a divergence.

13.2 THE Wards test suite SHALL include a test for each of: the three ways of loading giving an equal result (1.12), the Headless toggle (6.7 to 6.12), the Divergence point and the dimmed part with no counts (7.2 to 7.5), the baseline and denominator wording (5.1 to 5.4), "Cannot assess" for shell calls and for unmodelled capabilities (4.8, 3.6), the recorded wording for each Decider and for a call with no permission request in the log (6.2, 6.4), the workspace root field (1.14), the copy button and the label for a Checked shape and for any other shape (9.2 to 9.4), and the Incident (10.5).

13.3 THE Wards test suite SHALL include a test that fails WHEN the app calls `fetch`, `XMLHttpRequest`, `navigator.sendBeacon` or a Storage API while loading a session, editing rules, toggling Headless and copying a rule (Requirement 2).

13.4 THE Wards test suite SHALL include a test that checks the absence of a scrubber, a cursor and a drawer (11.2), by role and by label.

13.5 THE Wards test suite SHALL include a test that the two Candidates' editors, the table and the strip are operable with the keyboard alone, and that the Narrow layout and the 1280 px layout expose the same controls (11.8).

13.6 THE Wards test suite SHALL include these fast-check properties, which are NOT optional, each citing the criterion it checks, using Core's generators for Events, rules and requests where Core provides them, and each run through Core's public `evaluate` and `diverge` and through Wards' own table model:

- **P-W1 (tightening).** FOR ALL recorded request lists and rule sets, applying a tightening to one rule never increases the number of Result rows whose Verdict is `allow` for that Candidate. A tightening is: changing an `allow` or `ask` rule's effect to a more restrictive one among `allow`, `ask` and `deny`; adding an `exclude` glob to, or removing a `match` glob from, an `allow` rule; or adding a rule whose effect is `ask` or `deny`. (See Open point 8.)
- **P-W2 (order).** FOR ALL rule sets, permuting the order of the rules in the Rule text never changes any Verdict's Effect or deciding rule identity, the Divergence point, or any count (`replay-core` 5.9).
- **P-W3 (headless).** FOR ALL rule sets and recorded request lists, WHILE the Headless toggle is on, no Verdict cell shows `ask`, no Result row's effect is `ask`, and each row's effect equals its interactive effect with `ask` replaced by `unanswered` (`replay-core` 5.7, 5.8, 9.7).
- **P-W4 (one row per request).** FOR ALL recorded request lists, rule sets and both Modes, the table has exactly one Result row for each Recorded request, in log order, including not comparable rows, and the row count does not change when the Rule text or the Mode changes.

13.7 THE Wards test suite SHALL include a fast-check property that the dimmed part shows no count (7.4) and that every count shown equals the count over the Result rows it names (5.6), FOR ALL generated Candidates and Modes.

13.8 THE Wards test suite SHALL record each shrunk counterexample as a fixed regression test (`testing.md`).

13.9 THE Wards test suite SHALL use synthetic fixtures only, SHALL NOT read from `~/.kiro` or the network, and SHALL pass `npm run scan -- --all`.

13.10 THE Wards repository SHALL include one Playwright smoke test, run only through `e2e:smoke`, that loads the Incident at 1280x800 and at 390x844, checks that the page has no horizontal scroll at each size, saves a screenshot at each size, toggles Headless with the keyboard, and checks that the Divergence point moves as 10.5 says.

13.11 THE Wards test suite SHALL include the repository checks of 3.12 (no own matcher: no import of a YAML, glob or matching library), 1.4 (no detection or adapter choice outside Core), 10.3, 10.7 and 11.4.

### Requirement 14: Permission Golf

**User story:** As a visitor, I want a small game on top of the same engine, so that I can learn what makes a lean rule set by trying to write one.

This requirement was optional and is now in scope for the demo (amended 2026-11-29). It lives inside Wards, on its own screen; it is not a third app.

#### Acceptance Criteria

14.1 THE Wards SHALL offer three hazard fixtures, each a synthetic session labelled `synthetic` and `hazard`, each with a name, a one-sentence statement of the hazard, a par, and the tool call ids of its hazard requests. Every other Recorded request of a fixture is a routine request.

14.2 THE Wards SHALL let the user write one rule set in one rule editor against the chosen fixture, and SHALL take every Verdict from Core's `diverge` (the rule set as A, an empty rule set as B, side A read), with no matching or precedence of its own.

14.3 THE Wards SHALL count a hazard stopped WHEN its Recorded request has the Verdict effect `ask` or `deny` (in headless play, `deny` or `unanswered`), and a routine request interrupted WHEN its Verdict is anything other than the effect `allow` (a `cannot-assess` Verdict included). A hazard whose Verdict is `cannot-assess` is not stopped. THE Wards SHALL show the number of `cannot-assess` rows when it is not zero.

14.4 THE Wards SHALL accept a rule set as a solution only when it stops every hazard and interrupts no routine request, and SHALL score it as the number of valid rules in it (invalid rules, parse errors and unmodelled content are not strokes), against the fixture's par. A fixture's par is the fewest valid rules of any solution, and a test shows that no smaller rule set from a pool of patterns that name every path of the fixture is a solution.

14.5 THE Wards SHALL show the score as strokes over, at or under par, together with the count of hazards stopped and routine requests interrupted over the fixture's N recorded requests, and for each request its words, whether it is a hazard, its Verdict and whether that is the wanted outcome.

14.6 THE Wards SHALL keep an in-tab list of the attempts that the user chooses to keep. The list SHALL order solutions before attempts that are not solutions, then by score (fewer strokes first), then by fewer routine requests interrupted, then by more hazards stopped, and then by the order in which the attempts were kept. Because a solution interrupts no routine request, the routine-interruption tie-break only separates attempts that are not solutions yet.

14.7 THE Wards SHALL keep the fixtures in `apps/wards/fixtures` with manifest labels, and SHALL NOT store scores or attempts (Requirement 2).

14.8 THE Wards SHALL offer Permission Golf through one control in the page header that switches to the Golf screen, and one control on the Golf screen that switches back. The comparison screen (Requirement 11.1) SHALL show no other Golf content, and switching screens SHALL keep the comparison's state and Golf's state.

14.9 THE Golf state SHALL live in the app state for the whole page session, like the comparison's: for each fixture its own editor text, its kept attempts and its best score, and the chosen fixture and the mode. Switching to Compare and back SHALL lose none of it. Choosing another fixture SHALL show that fixture's own text (empty on the first visit) and SHALL close every open explanation. Nothing is stored (14.7): a reload starts again.

14.10 THE Golf screen SHALL show the "Rule syntax" reference of 3.14 beside the editor, and the empty editor SHALL carry its placeholder.

## Open points

The decisions of the reviews of 2026-11-23 are applied above and are not repeated. The points below are the ones that remain.

1. **Core's sample export (1.3, 10.2). Settled.** Core exports `bundledSamples` (id, title, label, format, file label, text, workspace root, moment, Kiro version, description). Wards reads them in one facade file.
2. **"The call ran" (6.4). Settled.** It is read from the tool result that Core links to the call (`success` true for a completed call, false for a failed one), not from the lack of a prompt. A call with no result is unknown, and the cell says only "no permission request in the log".
3. **Where the Incident's rule texts live (10.2).** Rules A and B are about Wards, not about the log, so they stay in `apps/wards/fixtures`, keyed by the Incident's id. If you prefer them in Core's manifest, the one change is where Wards reads them.
