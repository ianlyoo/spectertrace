# Implementation Plan: site

## Overview

A static landing page in `site/`, a screenshot script, an assemble script, a browser test over the assembled site, and a Pages workflow. Requirement numbers refer to `requirements.md`; "Design: N" names a section of `design.md`. One commit per task, `site task N: ...`, with `npm test` and `npm run scan -- --all` green first. The spec itself is committed alone as `site: spec`.

Rules for every task:

1. No change to `packages/core`, `apps/autopsy` or `apps/wards`.
2. No network in `npm test`, no browser in `npm test`. Browser work runs only through `npm run site:shots` and `npm run e2e:site`.
3. Synthetic data only. Do not write real-looking paths, emails or tokens; build forbidden shapes at run time from fragments.
4. Delete temporary files before finishing a task.

## Tasks

- [x] 1. Shared tooling, root dev dependencies and the screenshots
  - [x] 1.1 Add `scripts/lib/static-server.mjs` (Design: 4) and a node test: serves a file under a prefix, index for a trailing slash, 404 outside the prefix, 403 for a path that escapes, 404 with the `notFound` body, HEAD has no body.
    - _Requirements: 5.1_
  - [x] 1.2 Add root dev dependencies `@playwright/test` 1.65.1 and `fast-check` 4.11.0 (exact), update `package-lock.json`, update `.kiro/steering/tech.md` (7.4), add `.nvmrc` with `22` (6.6).
    - _Requirements: 6.6, 7.4_
  - [x] 1.3 Write `scripts/site-shots.mjs` and the root scripts `site:shots` (Design: 3). Run it once and commit `site/img/autopsy.png` and `site/img/wards.png`. Look at both images before committing: the Autopsy cursor is on the moment, Wards shows the headless Incident, no personal data.
    - _Requirements: 3.1, 3.2, 3.3, 3.5_

- [x] 2. The landing page and the 404 page
  - [x] 2.1 Write `site/index.html`, `site/404.html` and `site/site.css` (Design: 2). Image attributes come from the PNG headers.
    - _Requirements: 1.1 to 1.8, 2.1, 2.4 to 2.6, 3.4, 4.4_
  - [x] 2.2 Write `scripts/site-page.test.mjs`: one `h1`; the order of the sections; the two links and their texts; the footer text and MIT; `img` width, height equal to the PNG header, non-empty alt; CSP string present and with no remote source; no `<script>`, no `http` URL other than the two allowed GitHub links, no emoji, no `gradient` or `box-shadow` or `backdrop-filter` in the CSS; contrast of text, muted text and accent against the background at least 7:1 (computed from the CSS custom properties); `:focus-visible` rule exists.
    - _Requirements: 1.1 to 1.8, 2.1, 2.2, 2.5, 2.6, 3.4_

- [x] 3. Assemble
  - [x] 3.1 Write `scripts/lib/site-assemble.mjs` (`assemble`, `verify`, `referencedFiles`) and `scripts/build-site.mjs`, add `_site/` to `.gitignore` and the root script `build:site` (Design: 5).
    - _Requirements: 4.1 to 4.5_
  - [x] 3.2 Write `scripts/site-assemble.test.mjs`: unit tests (missing file named, refuses an `outDir` not named `_site`, stale file removed, exit code 1 when a file is missing) and the property tests S-P1, S-P2, S-P3 with fast-check over temporary trees, removed afterwards.
    - _Requirements: 4.2, 4.3_
  - [x] 3.3 Run `npm run build:site` for real and check `_site/`.

- [x] 4. Browser test of the assembled site
  - [x] 4.1 Write `e2e/site/playwright.config.ts`, `e2e/site/site.spec.ts` and the root script `e2e:site` (Design: 6). Run it.
    - _Requirements: 5.1 to 5.6, 2.3_

- [x] 5. Deploy workflow and repository checks
  - [x] 5.1 Write `.github/workflows/pages.yml` (Design: 7).
    - _Requirements: 6.1 to 6.5_
  - [x] 5.2 Write `scripts/site-repo.test.mjs`: line checks on the workflow (triggers, permissions, concurrency, step order, every `uses:` pinned to `@vN`, no Playwright); the scan exits 0 on `site/`, the workflow and the new scripts, and exits 1 on a temporary file with a planted shape built at run time.
    - _Requirements: 6.x, 7.1, 7.2, 7.3_
  - [x] 5.3 Final check from a clean state: `npm run build`, `npm test`, `npm run build:site`, `npm run e2e:site`, `npm run scan -- --all`. If `npm test` needs a built core in a fresh clone, add the build step to the workflow (Design: 7).

- [x] 6. Public README and a landing-page wording fix
  - [x] 6.1 Replace `README.md` with the public README: one-sentence summary and the problem, live links and a demo-video placeholder, the two screenshots from `site/img`, repository map, quick start, "How we used Kiro" (the landing page links to `#how-we-used-kiro`), who did what, data and privacy, licence. Compute every count from the repository when writing. No private path, email or token.
  - [x] 6.2 In `site/index.html`, change the Wards line from "two candidate rules" to "two candidate permissions.yaml rule sets". Change nothing else on the page.

- [x] 7. Refresh the screenshots and the README numbers after Wards task 46 and Autopsy tasks 34 to 39
  - [x] 7.1 In `scripts/site-shots.mjs`, blur the active element just before each capture, so no `:focus-visible` ring shows (the apps move focus on load, and a visitor who clicks with a mouse never sees it). The apps' focus behaviour does not change. Run `npm run site:shots` on main and look at both images: the Autopsy Cursor is on the moment, Wards shows the headless Incident, no focus ring in either, no personal data. Commit the new `site/img/autopsy.png` and `site/img/wards.png`.
    - _Requirements: 1.5, 3.1, 3.2, 3.3, 3.5_
  - [x] 7.2 In the README section "Repository numbers", recompute every count from the repository (`npm test` per workspace and for the root scripts, and the top-level tasks in each `.kiro/specs/*/tasks.md`, this task included), and check every other count in the README. Change nothing else in the README.
    - _Requirements: 3.5 (the README shows the same numbers the repository has); task 6.1 (compute every count from the repository)_

- [x] 8. Refresh the screenshots after Autopsy tasks 40 to 44, link the screenshots, fit the fold, update the README
  - [x] 8.1 Run `npm run site:shots` on main and look at both images before committing: the Autopsy Cursor is on the moment (#10 write .gitignore), the expanded source record is the one whose `newStr` holds `/.kiro/`, Wards shows the headless Incident, no focus ring in either, no personal data. Commit the PNGs only if they changed.
    - _Requirements: 1.5, 3.1, 3.2, 3.3, 3.5_
  - [x] 8.2 In `site/index.html`, make each screenshot a link to its app (alt text stays as the accessible name, the "Open" links stay). In `site/site.css`, tighten the header spacing so that at 1280x720 both app headings and Open links are above the fold; check 390x844 and 1920x1080. Keep the page rules (no script, no remote source, contrast, `:focus-visible`). Update `scripts/site-page.test.mjs` and `e2e/site/site.spec.ts` (image links, fold at 1280x720).
    - _Requirements: 1.4, 1.4a, 1.4b, 2.1 to 2.3, 2.5, 2.6_
  - [x] 8.3 In the README, recompute every count in "Repository numbers" (tests from `npm test`, top-level tasks from each `.kiro/specs/*/tasks.md`, this task included). In "Licence", name the demo video's voice (Google Gemini TTS), music (Google Lyria 3.5) and sound effects (synthesised in code for the video), say they carry their own terms and are not MIT. Keep "Demo video: (link added at submission)". Change nothing else.
    - _Requirements: 3.5 (the README shows the same numbers the repository has); task 6.1_

- [x] 9. Demo video link
  - [x] 9.1 In the README, replace the "Demo video" placeholder with `https://youtu.be/XwW8_c_qY5A`; search the repository for any other placeholder for the link and fill it the same way; recompute "Repository numbers" if any count changed (this task and Wards task 47 included). Change nothing else.
    - _Requirements: 3.6, 3.5_

- [ ] 10. Public wording and the video link on the page
  - [ ] 10.1 In the README, say that the Pages workflow deploys main on every push (the repository is public); recompute "Repository numbers" if a count changed. Change nothing else.
    - _Requirements: 3.7, 3.5_
  - [ ] 10.2 In `site/index.html`, add a plain "Demo video" link to `https://youtu.be/XwW8_c_qY5A` near the source link; update `scripts/site-page.test.mjs` and `e2e/site/site.spec.ts` where they pin the links; check contrast and `:focus-visible`.
    - _Requirements: 1.7a, 2.1, 2.2_
