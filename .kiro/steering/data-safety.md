---
inclusion: always
---

# Data safety

The repository is public. Nothing personal is ever committed.

## Never commit
- Absolute home-directory paths (macOS, Linux or Windows user folders).
- Absolute paths under a mounted volume (`/Volumes/<name>/...`), and Windows home paths written with JSON-escaped backslashes. Real sessions contain both.
- Email addresses, except GitHub noreply addresses.
- Credentials: AWS access key ids, GitHub tokens, `sk-` style API keys, private key blocks, long high-entropy values after `key`, `token` or `secret`.
- AWS account ids (12-digit numbers next to the words aws or account).
- Raw, unsanitized Kiro sessions or logs, `.env` files, or anything copied from a real user's `~/.kiro`.

## Allowed test data
- Synthetic sessions written by hand or generated.
- Our own sessions, only after a sanitizer removes paths, emails, keys and account ids. Review the sanitized output before adding it.
- Use placeholders such as `/workspace/project` and `user@noreply` style stand-ins in fixtures and docs. Do not write real-looking examples of the forbidden shapes.

## Sanitizing a real session
- The maintainer, not the agent, runs `packages/core/tools/sanitize-file.mjs` on a real file outside the repository, reads the output, and adds it under `packages/core/fixtures/sanitized/` with a manifest entry. The steps and the manifest fields are in `packages/core/fixtures/README.md`.
- Sanitizing is a safety net. It does not replace reading the output.

## How the scan enforces it
- `scripts/scan.mjs` is dependency-free. It reports `file:line: rule` and never prints the matched value.
- `.githooks/pre-commit` runs it on staged files. Enable it with `npm run hooks`.
- `.kiro/hooks/scan-on-stop.json` runs `npm run scan -- --all` when the agent finishes a turn.
- A finding blocks the commit (exit 1). Fix the file; do not bypass the hook. If a rule has a false positive, change the content or fix the rule in `scripts/scan.mjs`, and say so in the commit.
- If a real secret was ever written to a file, rotate it. Deleting it from the file is not enough.

## For the agent
- Do not read from or copy files out of the user's home directory into the repo.
- Do not paste real paths, emails or tokens into files, specs or commit messages.
- Run `npm run scan -- --all` before reporting work as done.
