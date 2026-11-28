# Autopsy manual checklist

The Playwright smoke test (`npm run e2e:smoke -w apps/autopsy`) covers Chromium only: no horizontal page scroll at 1280 px and 390 px, screenshots, keyboard stepping and the Content-Security-Policy. This list holds what it does not cover. Use synthetic samples only. Do not attach screenshots of anything else.

Before each run: `npm run build`, then serve `apps/autopsy/dist` from any static server under a sub-path.

## Browsers (12.6)

For each of Firefox and Safari, current release:

- [ ] Open the page, choose a synthetic sample from the Sample chooser. The summary heading shows the sample name and counts.
- [ ] Focus the timeline, press Home and Right Arrow three times. The drawer heading follows the cursor marker.
- [ ] The console shows no error, and no Content-Security-Policy violation.

| Browser | Version | Date | Result |
|---|---|---|---|
| Firefox | | | |
| Safari | | | |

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
