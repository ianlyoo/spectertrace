# SpecterTrace

SpecterTrace replays what a Kiro agent actually did, then tests a `permissions.yaml` rule against that same run before you trust it.

A permissions rule is normally tested by writing it and waiting for the next run. There was no way to ask what a rule would have decided in a run that already happened.

## Live links

- Landing page: https://ianlyoo.github.io/spectertrace/
- Autopsy: https://ianlyoo.github.io/spectertrace/autopsy/
- Wards: https://ianlyoo.github.io/spectertrace/wards/
- Demo video: https://youtu.be/XwW8_c_qY5A

The site is deployed by the Pages workflow (`.github/workflows/pages.yml`), which deploys main on every push. The repository is public.

## Screenshots

![Autopsy, the light app, with the Incident loaded: a timeline of tool calls with the cursor on the .gitignore write, and its source record in the drawer.](site/img/autopsy.png)

![Wards, the dark app, with the Incident loaded in headless mode: two rule editors above a table of recorded requests, with the first point where the rules differ.](site/img/wards.png)

## What is in the repository

- `packages/core`: the shared skeleton.
  - Adapters for the Kiro IDE session file, the `kiro-cli` stream (`--output-format stream-json`) and the approval log.
  - A deterministic replay from events to timeline state.
  - The permissions evaluator and its conformance profile, checked against recorded `kiro-cli` behaviour.
  - The sanitizer, and the compare report.
- `apps/autopsy`: a single-session scrubber.
  - Load one session and move a cursor to the moment that mattered.
  - Tool calls, approvals and hook firings share one timeline. Each event shows its source record and who decided.
- `apps/wards`: a rule tester.
  - Write two candidate `permissions.yaml` rule sets, run both against the same recorded requests (interactive or headless), and see `allow`, `ask`, `deny` or `unanswered` for each request.
  - A divergence strip shows where the run first differs. There is no scrubber. Wards also has a small game, Permission Golf.
- `site/`: the landing page, with the two screenshots.
- `.kiro/`: specs (`replay-core`, `autopsy`, `wards`, `site`), steering, hooks and the custom agent.

The two apps are separate folders and never import from each other. Shared behaviour lives in core, which is the form the Skeleton Crew category asks for.

## Quick start

Node 22 (see `.nvmrc`; 22.12 or newer, or 24).

```
npm ci
npm test
```

Run an app locally. The apps have no dev script, so build and preview with Vite:

```
npm run build
cd apps/autopsy && npx vite preview
cd apps/wards && npx vite preview
```

Assemble the site as it is deployed (output in `_site/`):

```
npm run build:site
```

Compare two rule sets against a bundled recorded run (needs `npm run build` first):

```
npm run compare -- --sample incident-gitignore \
  --a packages/core/fixtures/synthetic/rules-a.yaml \
  --b packages/core/fixtures/synthetic/rules-b.yaml --headless
```

In this run, request 2 (a write to README.md) is `unanswered` under A and `allow` under B, so the two differ there. Exit code 3 means A and B differ.

## How we used Kiro

**Specs.** Four specs, each with requirements, design and tasks, are in `.kiro/specs/`: `replay-core`, `autopsy`, `wards` and `site`. They were committed before the code they describe, and each code commit names its task (for example `replay-core task 45: approval-log adapter`). `git log` shows the order.

**Steering.** `.kiro/steering/` holds `product` (the two apps must stay different products; shared behaviour goes in core), `structure`, `tech`, `testing` (property tests are never optional) and `data-safety` (no personal data, synthetic samples, a real sample only after sanitizing and a human read).

**Hooks.**
- A pre-commit scan for secrets and personal paths, from the first commits, never bypassed. It caught fixtures Kiro wrote that contained home-path literals, and Kiro rebuilt them.
- `.kiro/hooks/scan-on-stop.json` runs the scan when the agent finishes a turn.
- `.kiro/hooks/new-adapter-contract.json` (v1, `PostFileCreate`): when Kiro creates a new adapter, the hook has it write the contract test, a synthetic fixture and the registration.

**The hook story.** The first adapter hook was in Kiro's 0.x format on a file-edited trigger and never fired. Kiro rewrote it from the current docs as v1 on File Create (`5d180a7`). In the next spec task the person watching saw no hook card and called it a failure. Kiro's own session log had a `ContextualHookInvoked` record 48 ms after the adapter write, and Kiro's next words were "The hook fired." Inside a spec task, an agent hook on a file trigger is delivered into the running agent's own context. That session, sanitized, is the bundled real sample `real-t45-approval-log` (`a286635`). Autopsy shows the write and then the hook.

**Custom agent.** `.kiro/agents/rule-reviewer.md` reviews a proposed permissions change by running the compare tool on a recorded run. A test evaluates the agent's own permission rules with this repository's evaluator.

**IDE and CLI.** Specs and tasks ran in the Kiro IDE (spec mode, "Start task") and in `kiro-cli` headless (`chat --no-interactive`), one fresh session per batch of tasks.

**Kiro tested Kiro.** Kiro listed 30 probes, each one permissions file and one request, to settle its open questions. They were run as written against `kiro-cli` 3.5.0 and became conformance rows (`bbee3c0`). Findings:
- `ask` beats `allow`, and `deny` beats `ask`.
- A user-scope `deny` beats a workspace `allow`.
- Globs are case-insensitive, and a pattern without a slash matches at any depth.
- One invalid rule makes Kiro refuse the whole file.

Wards offers to copy rule shapes only inside that checked set.

**The `unanswered` verdict.** The docs say a headless `ask` is treated as a deny. The recordings showed something else: the request is raised, nobody can answer it, it is cancelled, and the call does not run ("the user did not reject it"). Kiro proposed a separate verdict, `unanswered`, which is neither a rule's `deny` nor a person's rejection.

**What Kiro caught.**
- In Autopsy task 4, with tests green, Kiro found that the virtual window could exceed the design's bound and reworked it into two segments.
- It removed a rule change it had made without approval (replay-core task 15).
- It mutation-tested every module (5 to 50 mutants each) and listed the survivors.
- For Permission Golf it proved each par minimal with a property test: 400 random rule sets below par never solve a hazard.

**Credits tip.** Resuming one long CLI session re-sent its whole history on every request and used most of a month's credits in one session. After that every run was a fresh session with the specs as Kiro's memory, and a task cost a few credits.

## Who did what

| Who | What |
| --- | --- |
| Youngin Lyoo | Chose the problem and the concept, and made the product decisions. |
| Kiro | Wrote every spec, steering file, hook, test and line of product code, through the Kiro IDE and `kiro-cli` headless. |
| A Claude agent at the keyboard, under his direction | Wrote the prompts, read the diffs, accepted or rejected work, ran the probes Kiro designed against `kiro-cli`, and sent reviewers' findings back to Kiro as prompts, never as patches. It wrote no product code. |
| A cross-model-family reviewer | Used the apps like a judge. Its findings went back to Kiro as prompts. |

Exceptions, stated plainly: branch merges and their conflict resolutions were done at the keyboard (a conflict in the tech steering file resolved by keeping both sides, and a regenerated lockfile). Sanitizing the real sample was run with Kiro's own tool and read by a person before Kiro added it.

## Data and privacy

- Samples are synthetic, except one sanitized real session: Kiro building this repository's approval-log adapter. A count-only scan checked it before it was added, and its sha256 is tested.
- `npm run scan -- --all` checks every file for paths, emails and credentials, and the pre-commit hook runs it on staged files.
- The apps read a log only in the browser tab. They make no network calls and store nothing; the Content Security Policy sets `connect-src 'none'`.

## Licence

Code: MIT (see `LICENSE`). The demo video's voice (Google Gemini TTS), music (Google Lyria 3.5) and sound effects (synthesised in code for the video) carry their own terms and are not MIT.

Built for Kiroween 2026, Skeleton Crew.

## Repository numbers

Tests passing (`npm test`): core 1626, autopsy 448, wards 350, root scripts 44. Top-level tasks: replay-core 56, autopsy 46, wards 48, site 10.
