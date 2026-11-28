# Design: site

## 1. Layout of the new files

```
site/
  index.html          landing page
  site.css            one stylesheet, plain CSS with custom properties
  404.html            not-found page, same stylesheet
  img/autopsy.png     1920x1080, from scripts/site-shots.mjs
  img/wards.png       1920x1080, from scripts/site-shots.mjs
scripts/
  lib/static-server.mjs    serves one or more folders under path prefixes (shared by the shots and the e2e)
  lib/site-assemble.mjs    pure-ish assemble and verify functions (take paths, no globals)
  build-site.mjs           CLI: builds the apps, calls assemble, verifies
  site-shots.mjs           CLI: screenshots
  *.test.mjs               node:test tests (no browser)
e2e/site/
  playwright.config.ts
  site.spec.ts             the browser test over _site/
.github/workflows/pages.yml
.nvmrc
```

`404.html` lives in `site/` and is copied to `_site/` with everything else, so there is one copy rule and 4.1 "adds a 404.html" is met by the file being part of `site/`. The check in 4.2 still requires it in `_site/`.

The folder `e2e/site/` is outside `site/`, so the deployed tree holds no test code. Playwright is imported there and in `scripts/site-shots.mjs` from the root `node_modules`.

## 2. Landing page

Plain HTML, one `<main>`:

```
<header>   h1 SpecterTrace, p.lede (the sentence)
<main>
  <section aria-labelledby="autopsy-h">  img, h2 Autopsy, p, a "Open Autopsy"
  <section aria-labelledby="wards-h">    img, h2 Wards,   p, a "Open Wards"
  <section aria-labelledby="core-h">     h2 "One skeleton" , p (packages/core ...), a to README
<footer>   source link, MIT, built with Kiro for Kiroween 2026
```

The skeleton section has a heading so landmarks and the outline are complete. Heading text is plain ("The skeleton"). The apps block is a flex/grid of two columns from 900 px, one column below. Images are `width:100%; height:auto` with the `width` and `height` attributes in HTML, so the layout does not shift as they load.

App one-liners (draft, final wording in the task):

- Autopsy: "Scrub through one recorded session to the moment that mattered. Every tool call, approval and hook is on one timeline, with its source record and who decided."
- Wards: "Paste a permissions.yaml and two candidate rules. See what each would have done to the same recorded requests, and where the run first diverges."

Colours (CSS custom properties): background `#000`, text `#fff`, muted text `#c8c8c8` (at least 7:1 on black), accent `#7db7ff` for links. Accent contrast on black is above 7:1; a test computes it. Type: the system font stack (no remote fonts), a base size of 1.25rem and the `h1` at clamp(3rem, 8vw, 6rem). The content column is capped at 1760 px with side padding, so at 1920 the images are about 860 px wide and at 390 px the single column is full width.

Links: underlined, accent colour, `:focus-visible` outline of 3 px in the accent colour with an offset. No hover animation. No transition at all, so reduced motion needs no override.

The CSP meta is the same string as in the apps, except that `script-src 'self'` stays (no script is used, so nothing can run).

The README link is `https://github.com/ianlyoo/spectertrace#how-we-used-kiro`. GitHub resolves that heading id from the README's `## How we used Kiro` heading. That section does not exist yet (the README is a later step), and the report names this.

## 3. Screenshot script

`scripts/site-shots.mjs`:

1. Checks that `apps/autopsy/dist/index.html` and `apps/wards/dist/index.html` exist, or exits with 1 and the text "run npm run build first". The npm script `site:shots` is `npm run build && node scripts/site-shots.mjs`, so the apps are built from the current source.
2. Starts the static server with two prefixes: `/spectertrace/autopsy/` to `apps/autopsy/dist` and `/spectertrace/wards/` to `apps/wards/dist`, on port 0 (a free port).
3. Launches Chromium, one context per app at 1920x1080, `deviceScaleFactor: 1`, `reducedMotion: 'reduce'`, `colorScheme` left default. Collects `pageerror` and console errors.
4. Autopsy: click "Open the Incident", wait for `.marker`, click "Go to it", wait for `#drawer-heading[data-event-order="13"]` and `.marker.is-cursor[data-event-order="13"]`, wait 250 ms for the lane to scroll (the same wait as the app's smoke test), check no horizontal scroll.
5. Wards: open, click "Load the Incident", wait for five `tr.result-row`, focus the Headless switch and press Space, wait for it to be checked, check `tr.point-row` has `[data-word="unanswered"]` first and `allow` second, wait for finite animations to end (the same helper as the Wards smoke test).
6. If there were no errors, writes both PNGs to a temporary name and renames them, so a failed run leaves the old files alone.

Selectors and button names are the ones the apps' own smoke tests use; if the apps change them, the script fails loudly rather than shooting the wrong state. PNG output is not byte-identical across Chromium versions; the maintainer reviews the images, and the test only checks size and header.

## 4. Static server

`scripts/lib/static-server.mjs` exports `createStaticServer(mounts, { notFound })`, where `mounts` is `[{ prefix, dir }]`. For GET and HEAD it maps a path under a prefix to a file in `dir` (a trailing slash means `index.html`), refuses a resolved path outside `dir` with 403, and sends content types for `.html .js .css .json .svg .png`. A missing file gets the content of `notFound` (a file path), when given, with status 404 as Pages does, otherwise plain text. A path outside every prefix gets 404.

The apps' own `e2e/serve.mjs` stay as they are (no change to the apps).

## 5. Assemble

`scripts/lib/site-assemble.mjs`:

```
assemble({ siteDir, autopsyDist, wardsDist, outDir }): Promise<void>
   removes outDir (only if its basename is "_site"), makes it, copies the three trees.
verify(outDir): Promise<string[]>    returns the missing files, sorted; empty means complete
referencedFiles(html, base): string[]   local src/href values of an HTML text
```

`verify` has a fixed list (4.2) and adds each local `src`, `href` (not starting with `http`, `#`, `mailto:`) found in the three `index.html` files and `404.html`, resolved against that file's folder. The `./assets/...` files of the apps are found this way. A reference that resolves outside `_site/` is reported as missing.

`build-site.mjs` resolves paths from its own location (so it works from any cwd), runs `npm run build` through `child_process` with `execFileSync('npm', ['run', 'build', '-w', ...])` for core, autopsy and wards (the apps need core's `dist`), calls `assemble` and `verify`, prints the missing files and exits 1, or prints the file count and exits 0. It accepts `--no-build` so the node test and a fast re-run can reuse existing dists.

Safety: `assemble` refuses an `outDir` whose basename is not `_site`, so a wrong argument cannot delete other folders.

## 6. Browser test

`e2e/site/playwright.config.ts`: one project (Chromium). The server is started inside the spec in `test.beforeAll`, using `createStaticServer([{ prefix: '/spectertrace/', dir: '_site' }], { notFound: '_site/404.html' })` on port 0, so no config `webServer` and no fixed port. The script `e2e:site` is `npm run build:site && playwright test -c e2e/site`.

The spec follows requirements 5.1 to 5.6. Console and request listeners are attached before navigation. For the apps it uses the same selectors as in section 3. The cross-link check clicks the real link ("Wards" link in Autopsy's `LoadControls`, with the name read from the app) and waits for the URL `/spectertrace/wards/`.

## 7. Workflow

Two jobs.

```
build:  runs-on ubuntu-latest
        checkout@v4, setup-node@v4 (node-version-file .nvmrc, cache npm), npm ci, npm test,
        npm run build:site, configure-pages@v5, upload-pages-artifact@v3 (path _site)
deploy: needs build, environment github-pages (url from the deploy step output), deploy-pages@v4
```

Top-level `permissions` are the three in 6.3 (the deploy job needs `pages` and `id-token`; the build job gets them too, which is the documented starter shape). `concurrency: { group: pages, cancel-in-progress: false }`.

A test in `scripts/` reads the YAML text with line checks (the root has no YAML dependency; the root scripts must have none): triggers, permissions, concurrency, the list of `uses:` with `@vN`, no `@main`, no `playwright`, steps in order. Core's `parsePermissions` is not used; a line-based check is enough for a file this small and the test says so.

`npm test` in CI runs the workspaces' tests and the root node tests; none needs a browser, so CI needs no Playwright install. (Autopsy's `check:dist` is not part of `npm test`.) If a workspace test needs `packages/core/dist`, `npm test` order is unchanged from today and is already what a fresh clone does; task 5 verifies this on a clean build by running `npm run build` first in the workflow if it turns out to be required, and the workflow gets that step then.

## 8. Correctness properties

- **S-P1 Assemble is a faithful union.** For generated trees of `siteDir`, `autopsyDist` and `wardsDist` with distinct paths, `assemble` gives an `outDir` that contains exactly the files of `siteDir` at the root, those of `autopsyDist` under `autopsy/` and those of `wardsDist` under `wards/`, with equal bytes, and running it twice gives the same tree (idempotent; a stale file from an earlier run does not survive).
- **S-P2 Verify finds what is missing.** Removing any one required file from a complete `outDir` makes `verify` return exactly that path.
- **S-P3 Local references are found.** For generated HTML with local and remote references, `referencedFiles` returns the local ones and none of the remote, fragment or `mailto:` ones.

These use fast-check, which the repository already has as a dev dependency in the workspaces; the root imports it from `node_modules` (hoisted) and declares it as a root dev dependency with the same exact version (4.11.0).

## 9. Risks

- The screenshot state depends on the apps' button names. Mitigation: the script checks each step and fails with a clear message.
- The README anchor does not exist until the README is written. The link is still correct once it is.
- GitHub Pages serves `404.html` for the whole site, and the file is served from `/spectertrace/404.html` with relative links broken at depth; hence the absolute `/spectertrace/` href in it (4.4).
- Pages cannot be exercised before the repository is public. The workflow is checked statically only; it is not run in this session.
