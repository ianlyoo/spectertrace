# Wards: manual checklist

Run before a release, on the built site (`npm run build`, then serve `apps/wards/dist` under a sub-path, for example
`node e2e/serve.mjs` and open `/wards/`). The automated suite and the Chromium smoke test do not cover these.

## Browsers

- [ ] Firefox (current): load the Incident, load a file by picking and by dropping, edit both texts, toggle Headless, use the strip.
- [ ] Safari (current): the same steps.
- [ ] No error in the console of either browser during those steps.
- [ ] The Content-Security-Policy in `index.html` is accepted: the page styles and scripts load and no violation is reported.
- [ ] Copy on Safari and Firefox: a rule with a "checked in Kiro" label copies exactly the snippet shown. If the copy is refused, the snippet appears in a read-only box with "copy failed: select and copy this text".

## Keyboard

- [ ] Tab reaches, in order: skip links, loader, editor A, editor B, the Headless switch, the table controls, the strip.
- [ ] Space toggles Headless. Left and Right move along the strip. Enter on a strip cell moves focus to its row.
- [ ] Every focused control has a visible focus ring.

## Phone

- [ ] At 390 px wide (a real phone, or the device mode of a browser): no horizontal page scroll, editors one above the other, rows shown as cards, the strip reachable.

## Measurements

Generate the logs: `node tools/perf/make-log.mjs` (writes the git-ignored `perf-out/`). Use Chrome on an Apple-silicon Mac at 1280 px width.

1. Open `perf-out/calls-5000.jsonl`. Type a root (`/workspace/project`), paste a rule into editor A, and note the time from the last keystroke to the updated table. Target: 300 ms.
2. Load each `perf-out/size-*mb.jsonl` and note the time until the table shows.
3. Fill the table. Set `MAX_FILE_BYTES` in `src/load/gate.ts` to the largest size that loads in a time you accept.

| Measurement | Result | Date | Notes |
|---|---|---|---|
| Edit to table, 5,000 requests | | | |
| Load 1 MB | | | |
| Load 5 MB | | | |
| Load 10 MB | | | |
| Load 25 MB | | | |
| Load 50 MB | | | |

### Agent-run figures (not the reference device)

Headless Chromium 158 on a shared Mac, 1280 px, the machine busy with other work, so the numbers are noisy. They are an
upper bound for orientation, not the maintainer's measurement.

| Measurement | Result |
|---|---|
| Edit to table, 5,000 requests (includes the 150 ms debounce) | 423 to 533 ms over four edits, so about 270 to 380 ms after the debounce |
| Load to table, 1 MB (1,121 requests) | 1.9 s |
| Load to table, 25 MB (28,011 requests, after "Load anyway") | 3.8 s |
| Load to table, 50 MB (56,021 requests, after "Load anyway") | 9.8 s |
| Load to table, 5 MB and 10 MB | 9 s and 40 s in one run, 26 s and 63 s in another, while other jobs ran. Not trusted; repeat on the reference device. |

`MAX_FILE_BYTES` stays at 25 MB, and `diverge` stays on the main thread, until the reference-device figures are in.

## Visual pass (design 5.1)

- Run `npm run e2e:smoke -w @spectertrace/wards`. It saves screenshots of the empty state, the Incident in both modes and Permission Golf (unsolved and solved) into `apps/wards/test-results/screens/` at 1920x1080, 1536x864 at device scale 1.25, 2560x1440, 390x844 and 1280x800. Look at them: nothing clipped, no horizontal scroll, the accent only on the primary action, the selection, the focus ring and the divergence marker.
- At 1920x1080 with the Incident loaded, both editors and the first three result rows are on the first screen (the smoke test checks it).
- Tab through the page in Firefox and Safari: the segmented mode control, the file picker button and the disclosures show a focus ring.
