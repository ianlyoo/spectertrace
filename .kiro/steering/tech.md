---
inclusion: always
---

# Tech

## Stack
- TypeScript everywhere, strict mode.
- Node 22.12 or newer (22 LTS and 24 are tested; vitest 5 sets the floor). npm workspaces: `packages/core`, `apps/autopsy`, `apps/wards`.
- Vite for the two apps (static output, GitHub Pages).
- Vitest for tests, fast-check for property-based tests.
- No runtime dependencies in `packages/core` unless a spec justifies one. The root scripts have none. Accepted exceptions are listed under "Runtime dependency exceptions".

## Runtime dependency exceptions
- `yaml` in `packages/core`, pinned to the exact version 2.9.1 (ISC licence, no dependencies of its own, runs in a browser). Accepted in `replay-core` (design 7.2) because Kiro reads real YAML, and a hand-written subset parser would silently disagree on files that use YAML features outside the subset. Use it only in `packages/core/src/permissions/parse.ts` (the parser and `formatRules`), with custom tags off. Aliases are on, at most 100 in one file, because Kiro accepts them (CT-FILE-011); the parser walks the document and never converts it. Pin it without a range (`"yaml": "2.9.1"`), and do not upgrade it without checking the Conformance table still passes.
- `@playwright/test` in `apps/autopsy`, **dev dependency only**, pinned to the exact version 1.65.1. It is the only browser-test dependency. Autopsy needs one real-browser smoke test for layout (no horizontal page scroll at 1280 px and 390 px), screenshots and keyboard stepping, which jsdom cannot show. It runs only through `npm run e2e:smoke`, never through `npm test`. It never ships in `dist/`, and it needs a one-time `npx playwright install chromium` that is not part of `npm install`. Use it for no other test, and add no other browser-test package.
- `preact` in `apps/autopsy`, pinned to the exact version 11.2.0 (no range). Accepted in `autopsy` (design, Vite build section). Autopsy needs a component model for a timeline, a drawer and two lists, and hand-written DOM code would be harder to test and to make accessible. Preact is about 4 KB gzipped, has no dependencies of its own, and works with `@testing-library/preact` for component and interaction tests. It is used with `preact/hooks` only. Use no other runtime package in `apps/autopsy` besides `@spectertrace/core`. Do not add a router, state library or CSS-in-JS package. The "No runtime dependencies in `packages/core`" rule above is unchanged; this exception covers the app workspace only.

- `@playwright/test` and `fast-check` at the repository root, **dev dependencies only**, pinned to the exact versions 1.65.1 and 4.11.0 (the same as the workspaces, so there is one copy). Playwright is used only by `npm run site:shots` (the landing-page screenshots) and `npm run e2e:site` (the test over the assembled `_site/`), never by `npm test`. fast-check is used by the root node tests in `scripts/`. Both are accepted in the `site` spec.

## App dependencies
- `apps/wards` has two runtime dependencies: `@spectertrace/core` and `preact` (11.2.0, exact). Preact is small, has no dependencies of its own and renders the static page. Autopsy uses the same version; if Autopsy's entry lands, this one is the same entry.
- `apps/wards` dev dependencies, exact versions: `vite` 8.3.8, `typescript` 7.0.2, `vitest` 5.1.1, `jsdom` 31.0.1, `fast-check` 4.11.0, `@testing-library/preact` 3.2.6, `@testing-library/user-event` 14.6.13, `@types/node` 24.19.2 and `@playwright/test` 1.65.1. Playwright is for the one smoke test (`npm run e2e:smoke -w apps/wards`) only. Do not run `npx playwright install` as part of `npm test`.

## Commands (run from the repo root)
- `npm test`: runs each workspace's `test` script, then the Node tests in `scripts/` (`node --test`).
- `npm run build`: runs each workspace's `build` script. Core builds first (`packages/*` is listed before `apps/*`).
- `npm run scan`: secret and path scan of staged files. `npm run scan -- --all` scans every tracked and untracked, non-ignored file. `npm run scan -- <paths>` scans given paths.
- `npm run hooks`: sets `core.hooksPath` to `.githooks` so the pre-commit scan runs. Run once per clone.
- `npm run compare -- <log> --a <rules.yaml> [--b <rules.yaml>] [--headless] [--root <dir>] [--json]`: checks a rule change against a recorded run (`--sample <id>` names a bundled sample instead of a log). Needs `npm run build` first. Exit 0 no difference, 3 A and B differ, 1 a file cannot be used, 2 usage.

## Conventions
- Each workspace defines its own `test` and `build` scripts so the root commands work.
- ES modules only. Pure functions and plain data in core. No clock, randomness or I/O inside the reducer or evaluator; pass them in.
- No network access at runtime in the apps: no fetch to remote URLs, no CDN scripts or fonts. Bundle everything.
- Parse untrusted input (logs, YAML) at the boundary into the log contract types, and reject or flag malformed records instead of guessing.
- Commit one task at a time when the developer's instruction for the build says so (one commit per task, tests green, scan clean). The maintainer still reviews the history.
