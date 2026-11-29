# Requirements: site

## Introduction

`site` is the public face of SpecterTrace: a small static landing page and the GitHub Pages deploy that serves it together with the two apps. The repository will be public at `github.com/ianlyoo/spectertrace` and served at `https://ianlyoo.github.io/spectertrace/`:

- `/spectertrace/` the landing page (`site/`),
- `/spectertrace/autopsy/` the Autopsy build,
- `/spectertrace/wards/` the Wards build.

The reader is a hackathon judge, or a developer who arrives from the Devpost entry or the README. They decide in about ten seconds what SpecterTrace is and which app to open. The page persuades, but it is honest and quiet.

This spec adds the landing page, a screenshot script, an assemble script, a browser test over the assembled site, and a deploy workflow. It does not change `packages/core`, `apps/autopsy` or `apps/wards`. Each app keeps its own build; the site step only assembles. It does not edit the README (the README will say later that Pages needs the repository to be public and the source set to "GitHub Actions").

## Glossary

- **Landing page**: `site/index.html` with `site/site.css`.
- **Site root**: the folder `_site/`, the assembled result, git-ignored.
- **Shots**: the two PNG screenshots in `site/img/`, made by the screenshot script.
- **Incident**: Core's bundled synthetic session in which the agent edits the README and the `.gitignore` (sample id `incident-gitignore`).
- **Base path**: `/spectertrace/`, the prefix under which GitHub Pages serves the repository.

## Requirements

### 1. Landing page content

1.1 The Landing page is plain static files: `site/index.html`, `site/site.css` and `site/img/*.png`. It uses no framework and no JavaScript. If a need for JavaScript appears, it is added in a later spec change that names the need.

1.2 The page shows, in this order: the name "SpecterTrace" as the `h1` with one sentence under it; the two apps side by side; one short paragraph about the skeleton; a footer.

1.3 The sentence says what the product does: it replays a Kiro agent's run and tests a permission rule against it before the rule is trusted. Wording: "Replay a Kiro agent's run, then test a permission rule against it before you trust it."

1.4 Each app block has a large screenshot of the real app, its name as an `h2`, one line saying what it is for, and a link with the text "Open Autopsy" or "Open Wards". The links are relative (`autopsy/`, `wards/`) so they work under any base path.

1.4a Each app screenshot is also a link to its app (`./autopsy/`, `./wards/`). The image's `alt` text is the link's accessible name. The "Open Autopsy" and "Open Wards" text links stay. The image link has the same visible focus as other links.

1.4b At 1280x720, both app headings and both "Open" links are above the fold, so a visitor sees what each app is and how to open it without scrolling. The header's spacing is set to allow it. At 390x844 and 1920x1080 the page still reads well, and has no horizontal scroll.

1.5 The Autopsy shot is the light app with the Incident loaded and the Cursor on the moment. The Wards shot is the dark app with the Incident loaded in headless mode. The difference in look between the two is kept; it shows two distinct apps on one skeleton.

1.6 The skeleton paragraph names `packages/core` and says it holds: adapters for the IDE session file and the CLI stream, a deterministic replay, a permissions evaluator checked against Kiro, and a sanitizer. It links to the README section "How we used Kiro" (`README.md#how-we-used-kiro`, on the repository's main branch).

1.7 The footer has a link to the source, the word "MIT", and the text "built with Kiro for Kiroween 2026".

1.7a (n4) The footer, next to the source link, has a plain link to the demo video, `https://youtu.be/XwW8_c_qY5A`, with the text "Demo video". It is an ordinary link: no embed, no script, no remote source. The page's contrast and `:focus-visible` rules apply to it.

1.8 The page has no gradients, glows, glass effects, emoji, eyebrow labels, grids of icon + heading + text cards, or stock imagery. It has no remote font, script or image.

### 2. Look and accessibility

2.1 The page is black with white type at a generous size. One accent colour is used, only for things that can be clicked (links), and links are also underlined.

2.2 Text and links have a contrast ratio of at least 7:1 against the background (checked by computing it from the CSS colours). Focus is visible on every link.

2.3 At the widths 1920, 1280 and 390 px, the page does not scroll horizontally.

2.4 The two app blocks sit side by side from 900 px up and stack below it, Autopsy first.

2.5 The page has `lang="en"`, a `title`, a meta description, one `h1`, and landmarks (`main`, `footer`). The reading order equals the visual order. It respects `prefers-reduced-motion` by having no animation.

2.6 The page carries a Content-Security-Policy meta tag in the style of the apps: `default-src 'self'`, no remote sources, `connect-src 'none'`, `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`.

### 3. Screenshots

3.1 A script, run with `npm run site:shots`, builds nothing itself beyond calling the apps' `build` scripts first. It serves each built `dist` under the Base path, opens it in Chromium (Playwright) at 1920x1080 and device scale 1, and writes `site/img/autopsy.png` and `site/img/wards.png`.

3.2 For Autopsy it opens the Incident and goes to the moment (the Cursor on event order 10, stream index 13), and waits until the page is settled. For Wards it loads the Incident, turns the Headless toggle on, and checks the divergence at the README edit shows `unanswered` before it captures.

3.3 The script fails, and writes no file, if the page logs a console error or the expected state is not reached.

3.4 Each `<img>` has `width` and `height` attributes equal to the PNG's real size (read by a test from the PNG header), and an `alt` that says what is on screen (the app, its theme, and what is selected or shown), not "screenshot".

3.5 The PNGs contain no personal data: the apps show only the synthetic Incident. The screenshots are reviewed by the maintainer after they are regenerated.

3.6 The README "Live links" list gives the demo video as its public URL (https://youtu.be/XwW8_c_qY5A), not a placeholder, and no other file says the link comes later.

3.7 (n1) The README says the site is deployed by the Pages workflow on every push to main, and does not say "once the repository is public".

### 4. Assemble

4.1 `scripts/build-site.mjs`, run with `npm run build:site`, runs each app's `build` script, then writes `_site/` fresh: `apps/autopsy/dist` to `_site/autopsy/`, `apps/wards/dist` to `_site/wards/`, the contents of `site/` to `_site/`, and a `404.html`.

4.2 After copying, the script checks that these files exist and exits with code 1, naming each missing file, if any is missing: `_site/index.html`, `_site/site.css`, `_site/img/autopsy.png`, `_site/img/wards.png`, `_site/404.html`, `_site/autopsy/index.html`, `_site/wards/index.html`, and every asset (`./assets/...`) that either app's `index.html` and the landing page reference.

4.3 `_site/` is listed in `.gitignore`. The script never deletes anything outside `_site/`.

4.4 The `404.html` is a static page in the style of the landing page. It says the page was not found and links to the landing page with a relative path that works from any depth (`/spectertrace/` is used, as Pages serves 404.html for any missing path).

4.5 `npm run build:site` is a root script. `npm run build` is unchanged.

### 5. Test of the assembled site

5.1 A Playwright test serves `_site/` under the Base path with a small static server, in the style of the apps' e2e servers (127.0.0.1, GET and HEAD only, no reads outside `_site/`), and runs in Chromium. It runs only through `npm run e2e:site`, never through `npm test`.

5.2 It checks that the landing page has the two "Open" links, that they resolve (HTTP 200) to `autopsy/` and `wards/`, and that every `href` and `src` on the page resolves to a file in `_site/` or is the external source or README link.

5.3 It checks that Autopsy opens the Incident with the Cursor on the moment, and Wards loads the Incident and shows five result rows, each with no `console` error and no `pageerror`.

5.4 It checks the cross-links: from Autopsy the link to Wards (`../wards/`) reaches Wards, and from Wards the link to Autopsy (`../autopsy/`) reaches Autopsy.

5.5 It checks 2.3 at 1920, 1280 and 390 px for the landing page and for `404.html`, and that a missing path gets the 404 page with status 404.

5.6 It checks that no request leaves the origin (every request URL is on the test server).

### 6. Deploy

6.1 `.github/workflows/pages.yml` runs on push to `main` and on manual dispatch (`workflow_dispatch`).

6.2 Its steps are, in order: `actions/checkout`, `actions/setup-node` with the Node version from `.nvmrc`, `npm ci`, `npm test`, `npm run build:site`, `actions/configure-pages`, `actions/upload-pages-artifact` with path `_site`, and `actions/deploy-pages` in a separate `deploy` job with environment `github-pages`.

6.3 Permissions are `contents: read`, `pages: write` and `id-token: write`. The concurrency group is `pages`, and an earlier run is not cancelled while it deploys (`cancel-in-progress: false`).

6.4 Every action is pinned to a major version tag (for example `actions/checkout@v4`), not to a branch.

6.5 The workflow does not run Playwright (no browser is installed in CI), and does not run `npm run e2e:site`.

6.6 A `.nvmrc` file is added with the Node major version `22`, because `package.json` has a range in `engines` that `setup-node` cannot read as a single version.

### 7. Repository checks

7.1 `npm run scan -- --all` covers `site/`, `scripts/build-site.mjs`, the e2e files and `.github/workflows/pages.yml`. A test in `scripts/` runs the scan on these paths and requires exit code 0 (they exist and are clean), and runs it on a temporary copy with a planted forbidden shape built at run time and requires exit code 1.

7.2 The landing page and the workflow contain no absolute home or volume paths, emails, or tokens.

7.3 `npm test` stays free of a browser and of the network. Its new tests (landing page static checks, the assemble function, the workflow checks) read files only.

7.4 The steering file `tech.md` is updated: `@playwright/test` 1.65.1 is also a root dev dependency, used only by `npm run site:shots` and `npm run e2e:site`.

## Out of scope

- A custom domain, analytics, a sitemap, social preview images, or a README change other than the one in 3.6.
- Changing the apps' UI or build base. If an app's screenshot state needs a change in the app, that is a separate spec.
- Core changes. This spec touches no adapter, reducer or evaluator, so it adds no property-based test over Core's invariants (`testing.md`). The one invariant it owns is that the assembled tree equals its inputs, and it is a property test over generated file trees (task 3).
