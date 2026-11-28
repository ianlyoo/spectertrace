---
inclusion: always
---

# Structure

```
.kiro/
  steering/      project guidance (this folder)
  agents/        Kiro custom agents (rule-reviewer); one agent per file, nothing else in this folder
  hooks/         Kiro hooks (scan on Stop)
  specs/         one folder per feature spec
.githooks/       git hooks, enabled by `npm run hooks`
scripts/         dependency-free repo tooling (scan.mjs)
packages/
  core/          log contract, adapters, reducer, rule evaluator
apps/
  autopsy/       single-session scrubber with event drawer
  wards/         rule editor, results table, divergence strip
```

## Import rule
- Apps import from `packages/core` only through its public entry (the package name, e.g. `@spectertrace/core`). No deep imports such as `core/src/...`.
- Apps never import from each other. If both need something, move it into core through its public entry.
- Core imports nothing from the apps.
- Core's public entry (`packages/core/src/index.ts`) is the single export surface. Anything not exported there is private.

## Fixtures
Sample sessions and rule files live next to the tests that use them, under a `fixtures/` folder in the owning workspace. They must be synthetic or sanitized (see `data-safety.md`).
