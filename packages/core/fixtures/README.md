# Fixtures

Every file in this folder is listed in `manifest.json`. There are two kinds.

- **`synthetic/`**: written by hand, with invented values. Most of the fixtures are of this kind.
- **`sanitized/`**: a real Kiro session or stream, run through the sanitizer, read by the maintainer, and only then added.
  One: `sanitized/real-t45-approval-log.jsonl`, Kiro building this repository's approval-log adapter. It is also a bundled
  sample (see below).

## Sanitizing is a safety net

The sanitizer (`sanitize` in `packages/core`) is pattern-based. It replaces paths, email addresses, credentials and the
other shapes that `scripts/scan.mjs` looks for. It cannot know a person's name, a company or project name, or text in a
prompt or a tool result that matches no pattern. **A person reads the sanitized output, line by line, before it is added
to the repository.** The repository scan (`npm run scan -- --all`) is a second net, not a review.

The agent does not read real session files and does not run the tool on them. The maintainer does.

## Adding a sanitized fixture

1. Copy nothing from your home folder into this repository. Work outside it.
2. Build the package: `npm run build` in `packages/core` (`npm test` does it too).
3. Run the tool on the real file. Give an output path that does not exist yet (the tool refuses to overwrite):

   ```
   node packages/core/tools/sanitize-file.mjs <input> <output> [--root <workspace root>]...
   ```

   Add one `--root` for each workspace root of the run that the file does not name in a `workspaceRoot` field. The tool
   prints numbers only: the version and the report of counts. Keep that output for the manifest.
4. Read the output file. Cut it to the excerpt that the test needs. If something personal is left, fix the file by hand
   (and tell the maintainer of the sanitizer which shape it missed).
5. Put the file under `fixtures/sanitized/` and list it in `manifest.json`:

   ```json
   {
     "path": "sanitized/<name>.jsonl",
     "kind": "sanitized",
     "description": "What the file shows, in one sentence.",
     "sanitizedWith": "<the version the tool printed>",
     "report": { "linesTotal": 0, "linesChanged": 0, "categories": {}, "distinctValues": {} },
     "reviewer": { "note": "What was checked, in one sentence.", "reviewedOn": "YYYY-MM-DD" }
   }
   ```

   `report` is the object that the tool printed, taken again if you cut the file. Entries are in sorted order by path.
6. Run `npm test` and `npm run scan -- --all`. Both must pass before you commit.

Synthetic entries have no `sanitizedWith`, `report` or `reviewer`.

## A sanitized file that a bundled sample carries

A sanitized entry that a bundled sample carries also has `sha256`, the digest of the file as the person approved it. The
test compares it with the file. The file in the repository is a byte-for-byte copy of the approved one: do not edit it.

Core cannot read a file at run time, so the text is also in a generated module, `src/samples/real/<name>.ts`, which the
app loads lazily with a dynamic import. The module is one line. A test checks that its text equals the fixture file. To
generate it again from `packages/core`:

```
node -e 'const fs=require("fs");const n="real-t45-approval-log";fs.writeFileSync(`src/samples/real/${n}.ts`,"export const TEXT: string = "+JSON.stringify(fs.readFileSync(`fixtures/sanitized/${n}.jsonl`,"utf8"))+";\n")'
```
