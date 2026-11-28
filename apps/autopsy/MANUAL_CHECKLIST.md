# Autopsy manual checklist

The Playwright smoke test (`npm run e2e:smoke -w apps/autopsy`) covers Chromium only: no horizontal page scroll at 1280 px and 390 px, keyboard stepping, the Content-Security-Policy, and the screenshots of 10.14 (empty state, the Incident on its moment, a permission request selected, at 1920x1080, 1536x864 at 1.25, 2560x1440 and 390x844, in `test-results/screens/`). This list holds what it does not cover. Use synthetic samples only. Do not attach screenshots of anything else.

Before each run: `npm run build`, then serve `apps/autopsy/dist` from any static server under a sub-path.

## Browsers (12.6)

For each of Firefox and Safari, current release:

- [ ] Open the page, choose a synthetic sample from the Sample chooser (at 390 px, open the "Open menu" button first). The Sample chooser then shows that sample. The summary heading shows the sample name and counts.
- [ ] Focus the timeline, press Home and Right Arrow three times. The drawer heading follows the cursor marker.
- [ ] The console shows no error, and no Content-Security-Policy violation.

| Browser | Version | Date | Result |
|---|---|---|---|
| Firefox | | | |
| Safari | | | |

## Look (10.9, 10.10)

- [ ] Firefox and Safari: no control shows the browser's own look (Open, Sample, Options, buttons), the selection colour and the scrollbars follow the theme, and the focus ring is a 2 px accent outline.
- [ ] The Moment: open the Incident, press "Go to it". The cursor ring and the selected underline are both visible on the `write .gitignore` chip, with the `moment` tag.
- [ ] Deep link: `?sample=incident-gitignore&event=tool-0004` opens the Incident with the cursor on that chip.
- [ ] With "Reduce motion" on in the system settings, the cursor and selection change without animation.

## Touch targets at 390 px (10.5)

In DevTools device mode at 390 x 844, with a sample loaded, measure each interactive element: buttons, the file picker, both selects, the jump buttons, each timeline marker, each list row, the skip links. Each must be at least 44 x 44 CSS px.

- [ ] All measured elements are at least 44 x 44.

## Long raw line (10.8)

Load the `session-long-line` sample, open its rejected record from the Issues list, at 390 px and at 1280 px.

- [ ] 390 px: the raw view wraps or scrolls inside its own region, and the page does not scroll sideways.
- [ ] 1280 px: the same.

## Measurements (1.10, 4.10)

Reference device: Chrome on an Apple-silicon Mac, viewport 1280 px. Generate the files first:

```
node apps/autopsy/tools/perf/make-synthetic.mjs
```

The files go to `apps/autopsy/tools/perf/out/` (git-ignored). Delete the folder afterwards.

**Size limit.** For each file, load it with the file picker (choose "Load anyway" above the limit) with a DevTools Performance recording running. Record the time from file chosen to loaded view, the longest main-thread task, and the JS heap after a collection. Budget to confirm: loaded view within 3 s, no task above 3 s, heap under 1 GB. `MAX_FILE_BYTES` in `src/load/gate.ts` is set from the result.

**Cursor move.** Load `session-5000-events.jsonl`. Hold Right Arrow for 30 steps, click 20 distant markers, and press `p` 20 times. Record the Event Timing duration of each interaction. Pass: p95 at most 100 ms over three runs.

**Long line.** Load `single-line-20mb.jsonl`, then open its entry in the Issues list. Record the time until the raw view shows.

Results of the agent-run measurement are in the design, section "Measurement and manual checklist". Replace them with this run when it is done.

| Check | Result | Date | Build |
|---|---|---|---|
| Size limit, session JSONL | | | |
| Size limit, ACP stream | | | |
| 200,000 small lines | | | |
| 20 MB single line, raw view | | | |
| 5,000 events, p95 cursor move | | | |

## Review pass (tasks 34 to 39)

Look at these in a real browser after `npm run e2e:smoke`; the smoke test checks the numbers, not the look.

- Incident at 1920x1080 on its Moment: the Arguments show the `/.kiro/` edit, and Linked events and the two records sit in the right column, all inside the window.
- Real sample on its Moment: the Marker sits about 40 % along the track and the hook run 48 ms later is next to it.
- A long `fs_write` (the real sample, #42): the Arguments stop at 12 lines with `Show all (N lines)`.
- 390x844: the Timeline scrolls away with the page, and the menu button reads `Menu`.
- Choosing a sample by keyboard leaves no ring on the file name heading.
