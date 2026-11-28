// The workspace-root field (1.14) and its hint.
import type { Verdict } from '../core';

// `{}` for blank text, `{ workspaceRoot: trimmed }` otherwise. Never `null`: `null` would tell Core that the run has no
// root, which is not what an empty field means.
export function rootOption(text: string): { workspaceRoot?: string } {
  const trimmed = text.trim();
  return trimmed === '' ? {} : { workspaceRoot: trimmed };
}

// True exactly when some verdict says that the request needed a workspace root and had none.
export function rootHint(rows: readonly { readonly a: Verdict; readonly b: Verdict }[]): boolean {
  return rows.some((row) => [row.a, row.b].some((v) => v.status === 'cannot-assess' && v.code === 'no-workspace-root'));
}
