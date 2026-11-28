// Request words and verdict words (design 16.1; requirements 14.3, 14.6). Product-neutral wording that the compare tool
// prints and that Wards can adopt (design 16.3). Paths, commands and tool names come from a log, so they are untrusted
// text: they are returned as plain strings with every control character replaced, never as markup.

import type { Request, Verdict } from '../permissions/evaluate.js';

// C0, DEL and C1 control characters.
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g;
const clean = (text: string): string => text.replace(CONTROL, '?');

// A path written relative to the workspace root when it lies under it. A root with a trailing separator is the same root.
function relativeTo(root: string | null, path: string): string {
  if (root === null || root === '') return path;
  const bare = root.replace(/[\\/]+$/, '');
  // A root of only separators says nothing about the workspace.
  if (bare === '') return path;
  if (path === bare) return '.';
  for (const sep of ['/', '\\']) {
    if (path.startsWith(bare + sep) && path.length > bare.length + 1) return path.slice(bare.length + 1);
  }
  return path;
}

// What a row needs of a DivergenceRow.
export interface WordsRow {
  readonly request: Request | null;
  readonly notComparableReason: string | null;
}

// The verb and the path or command of a request (14.3). `toolName` names the call for a row with no request.
export function requestWords(row: WordsRow, toolName: string | null = null): string {
  const request = row.request;
  if (request === null) {
    return clean(`${toolName === null || toolName === '' ? 'tool' : toolName} call (no request could be built: ${row.notComparableReason ?? 'no reason given'})`);
  }
  const { capability, path, command } = request;
  const where = path === null ? null : clean(relativeTo(request.workspaceRoot, path));
  switch (capability) {
    case 'fs_write':
      return where === null ? 'write to an unknown path' : `write to ${where}`;
    case 'fs_read':
      return where === null ? 'read from an unknown path' : `read ${where}`;
    case 'shell':
      return command === null ? 'run a shell command' : `run ${clean(command)}`;
    default:
      return where === null ? `${clean(capability)} call` : `${clean(capability)} call on ${where}`;
  }
}

// The effect of a Verdict, or `cannot assess (<code>)`.
export function verdictWords(verdict: Verdict): string {
  return verdict.status === 'effect' ? verdict.effect : `cannot assess (${verdict.code})`;
}
