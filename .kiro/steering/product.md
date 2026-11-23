---
inclusion: always
---

# Product: SpecterTrace

Replay what a Kiro agent actually did, then test a `permissions.yaml` rule against that same run before you trust it. Built for Kiroween 2026, Skeleton Crew category.

## Shape

One lean skeleton, `packages/core`, and two distinct apps built on it.

**`packages/core`** holds everything the apps share:
- A log contract: one normalized event model.
- Adapters that turn Kiro logs into that model. First the session JSONL under `~/.kiro/sessions/.../messages.jsonl` (records: user, assistant, tool_call, tool_result, pending_interaction, interaction_resolved, usage_summary). Then the Agent Client Protocol stream printed by `kiro-cli chat --no-interactive --output-format stream-json`.
- A deterministic reducer from events to timeline state.
- A permission rule evaluator that follows Kiro's documented `permissions.yaml` semantics: each rule has capability, match, exclude and effect. Precedence is deny > ask > allow > evaluate, and the most restrictive effect wins. In headless mode every `ask` is raised and then cancelled because nobody can answer it, so the call does not run: the evaluator reports it as `unanswered`, which is neither a rule's `deny` nor a person's rejection.

**`apps/autopsy`** loads one Kiro session and lets the user scrub to the moment that mattered. Tool calls, approvals and hook firings share one timeline. Each event shows its source record and who decided. Layout: a single-session scrubber with an event drawer.

**`apps/wards`** takes a pasted `permissions.yaml` and two candidate rules, runs both against the same recorded requests (interactive or headless), and shows per request whether each rule would `allow`, `ask` or `deny` (in headless mode, `unanswered` where an `ask` cannot be answered), and where the run first diverges. Layout: rule editor, results table, divergence strip. There is no scrubber.

## Constraints

- Both apps are static sites deployed to GitHub Pages. No server, and no network calls at runtime.
- Public data only: synthetic sessions, or our own sessions after a sanitizer removes paths, emails, keys and account ids. See `data-safety.md`.
- The apps must stay different products. Shared behavior goes in core; layout and interaction do not.
- Specs are written per feature after this setup. Do not add app or library code outside a spec.
