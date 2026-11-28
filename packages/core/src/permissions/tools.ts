// The tool table's row (design 7.6, requirement 5.17). The table itself is `profile.tools`, which is pending until the
// capability map is settled (decision P4); the lookup that uses it is in requests.ts.

import type { ToolNameSource } from '../contract/event.js';

export interface ToolRow {
  // The Conformance row that records it, for example CT-CAPMAP-004.
  readonly id: string;
  readonly nameSource: ToolNameSource;
  readonly toolName: string;
  readonly capability: string;
  // Which argument of the tool call holds the path or the command. null: the row records no argument key (a row that
  // rests on the vendor reference only).
  readonly argument: { readonly kind: 'path' | 'command'; readonly key: string } | null;
  // true: the tool has no path to evaluate (a shell command, a web call, a code query), so the request is made with no path
  // and the evaluator says why it cannot assess it (`shell-deferred`, `unsupported-capability`, `no-path`) instead of
  // `missing-argument`. Absent: the row only lacks the argument key.
  readonly pathless?: true;
  // true: no Kiro recording stands behind the row. An adapter declares it (the approval log, 13.7), and a Verdict built from
  // it says so.
  readonly declared?: true;
}
// The rows that the approval log adapter declares (design 5.10): the actions `read` and `write` of a `submitted` record, with
// the target as the path. They are not in `profile.tools`, which holds recorded rows only.
export const APPROVAL_TOOLS: readonly ToolRow[] = Object.freeze([
  Object.freeze({ id: 'APPROVAL-1', nameSource: 'approval-action', toolName: 'read', capability: 'fs_read', argument: Object.freeze({ kind: 'path', key: 'path' }), declared: true }),
  Object.freeze({ id: 'APPROVAL-2', nameSource: 'approval-action', toolName: 'write', capability: 'fs_write', argument: Object.freeze({ kind: 'path', key: 'path' }), declared: true }),
] as const satisfies readonly ToolRow[]);
