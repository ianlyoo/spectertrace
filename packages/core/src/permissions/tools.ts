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
}
