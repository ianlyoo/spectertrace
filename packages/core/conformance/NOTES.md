# Conformance notes for the rule reviewer

Short notes for the `rule-reviewer` agent. They summarise what `table.json` records. The table is the evidence; these notes are not.

## What was recorded

- Probes ran in `kiro-cli` 3.5.0, headless (`--no-interactive --output-format stream-json`). The tool names come from the CLI and from Kiro IDE 1.5.11.
- The interactive mode is the same rules with each `ask` asked. It was not recorded.

## Verdict words in the compare output

- `allow`, `ask`, `deny`, `evaluate`: the effect of the winning rule, or of the default when no rule applies. Precedence is deny, then ask, then allow, then evaluate. The most restrictive matching effect wins. Rule order and scope do not matter: in the recordings the more restrictive effect won across the user and workspace files.
- `unanswered`: a headless run raised an `ask` and cancelled it because nobody can answer, so the call did not run. It is not a `deny` by a rule and not a rejection by a person.
- `refused-file`: Kiro refuses the whole file for some defects (for example a bare list at the top level, an unquoted pattern that starts with `*`, broken YAML) and denies every tool call, reads included, until the file is fixed.
- `cannot assess (<code>)`: the tool will not guess. The codes: `shell-deferred` (shell rules are not evaluated yet), `unsupported-capability` (only `fs_read` and `fs_write` are modelled), `unknown-tool`, `missing-argument`, `no-path`, `bad-path`, `no-workspace-root` (an absolute path and no `--root`), `conformance-pending` (no recording covers it), `glob-budget`, `bad-request`.

## Defaults when no rule applies

- `fs_read` inside the workspace: allow. Outside it: ask.
- `fs_write`: ask, inside and outside the workspace.

## Paths and patterns

- A path inside the workspace is matched relative to the root. A path that leaves it with `..` is an absolute path outside.
- Matching a pattern against a path outside the workspace was not recorded. The tool says `conformance-pending` when a rule could apply there.
- An `evaluate` rule is skipped in a headless run.

## Not recorded

- Interactive runs, the session scope and scopes that only the documentation names, the YAML version, some rule and file defects.
- The capability of `grep_search`, `remote_web_search` and `web_fetch`, and the four spec tools.
- Shell commands: shell support is a later requirement, so every shell request is `cannot assess`.
