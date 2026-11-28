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

## App dependencies
- `apps/wards` has two runtime dependencies: `@spectertrace/core` and `preact` (11.2.0, exact). Preact is small, has no dependencies of its own and renders the static page. Autopsy uses the same version; if Autopsy's entry lands, this one is the same entry.
- `apps/wards` dev dependencies, exact versions: `vite` 8.3.8, `typescript` 7.0.2, `vitest` 5.1.1, `jsdom` 31.0.1, `fast-check` 4.11.0, `@testing-library/preact` 3.2.6, `@testing-library/user-event` 14.6.13, `@types/node` 24.19.2 and `@playwright/test` 1.65.1. Playwright is for the one smoke test (`npm run e2e:smoke -w apps/wards`) only. Do not run `npx playwright install` as part of `npm test`.

## Commands (run from the repo root)
- `npm test`: runs each workspace's `test` script, then the Node tests in `scripts/` (`node --test`).
- `npm run build`: runs each workspace's `build` script. Core builds first (`packages/*` is listed before `apps/*`).
- `npm run scan`: secret and path scan of staged files. `npm run scan -- --all` scans every tracked and untracked, non-ignored file. `npm run scan -- <paths>` scans given paths.
- `npm run hooks`: sets `core.hooksPath` to `.githooks` so the pre-commit scan runs. Run once per clone.

## Conventions
- Each workspace defines its own `test` and `build` scripts so the root commands work.
- ES modules only. Pure functions and plain data in core. No clock, randomness or I/O inside the reducer or evaluator; pass them in.
- No network access at runtime in the apps: no fetch to remote URLs, no CDN scripts or fonts. Bundle everything.
- Parse untrusted input (logs, YAML) at the boundary into the log contract types, and reject or flag malformed records instead of guessing.
- Commit one task at a time when the developer's instruction for the build says so (one commit per task, tests green, scan clean). The maintainer still reviews the history.
