// Small synthetic logs built from plain objects, for the tests that need a log of a known shape. Every value is invented.

export interface SyntheticCall {
  readonly id: string;
  readonly title: 'Read File' | 'Replace in File' | 'Write File';
  readonly path: string;
  // Absent: a completed call.
  readonly status?: 'completed' | 'failed';
}

const update = (u: Record<string, unknown>): Record<string, unknown> => ({ type: 'sessionUpdate', data: { sessionId: 'sess-test', update: u } });

// A permission request and its answer for a call, with a consent block that names the workspace root (the shape of the
// recorded streams; every value is invented).
function consentRecords(call: SyntheticCall, root: string): Record<string, unknown>[] {
  const info = (kiro: Record<string, unknown>): Record<string, unknown> => update({ sessionUpdate: 'session_info_update', _meta: { kiro } });
  return [
    info({
      kind: 'pending_interaction',
      toolCallId: call.id,
      interactionType: 'tool_approval',
      question: 'Allow this call?',
      options: [{ optionId: 'accept', name: 'Accept', kind: 'allow_once' }, { optionId: 'reject', name: 'Reject', kind: 'reject_once' }],
      consentRound: 1,
      _meta: { kiro: { toolId: 'file', consent: { capability: 'fs_write', resource: call.path, askType: 'implicit', triggeringResource: call.path, workspaceRoot: root, scopes: ['session', 'workspace', 'user'] }, consentRound: 1, askId: `ask-${call.id}`, askKind: 'tool_call_approval', requester: { sessionId: 'sess-test' } } },
    }),
    info({ kind: 'interaction_resolved', toolCallId: call.id, outcome: 'selected', selectedOption: 'accept', consentRound: 1, _meta: { kiro: { consentOutcome: { scope: 'invocation', applied: false }, askId: `ask-${call.id}`, askKind: 'tool_call_approval', requester: { sessionId: 'sess-test' } } } }),
  ];
}

// An ACP stream of file-tool calls. With `consentRoot`, the first call also holds a permission request whose consent block
// names that root; otherwise the log has no permission request.
export function acpLog(calls: readonly SyntheticCall[], consentRoot: string | null = null): string {
  const meta = { kiro: { toolOrigin: 'default' } };
  const records: Record<string, unknown>[] = [{ type: 'runStarted', data: { payloadSchema: 'acp', acpProtocolVersion: 1, engine: 'v3' } }];
  for (const [index, c] of calls.entries()) {
    const kind = c.title === 'Read File' ? 'read' : 'edit';
    const input = c.title === 'Read File' ? { path: c.path } : { path: c.path, oldStr: 'a', newStr: 'b' };
    records.push(
      update({ sessionUpdate: 'tool_call', toolCallId: c.id, title: c.title, kind, status: 'in_progress', rawInput: {}, _meta: meta }),
      ...(index === 0 && consentRoot !== null ? consentRecords(c, consentRoot) : []),
      update({ sessionUpdate: 'tool_call_update', toolCallId: c.id, status: 'in_progress', rawInput: input, _meta: meta }),
      update({ sessionUpdate: 'tool_call_update', toolCallId: c.id, status: c.status ?? 'completed', title: c.title, content: [{ type: 'content', content: { type: 'text', text: 'ok' } }], rawInput: input, rawOutput: { message: 'ok' }, _meta: meta }),
    );
  }
  records.push({ type: 'runFinished', data: { sessionId: 'sess-test', status: 'success', stopReason: 'end_turn', finalText: 'Done.', finalTextTruncated: false } });
  return `${records.map((r) => JSON.stringify(r)).join('\n')}\n`;
}

// A Session JSONL log: one approved read.
export function sessionLog(): string {
  const rec = (n: number, payload: Record<string, unknown>): string => JSON.stringify({ id: `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`, timestamp: `2026-01-02T09:00:0${n}.000Z`, payload });
  return `${[
    rec(1, { type: 'pending_interaction', interactionType: 'tool_approval', toolCallId: 'tool-A', question: 'Read the notes?', options: [{ optionId: 'accept', name: 'Accept', kind: 'allow_once' }], executionId: 'exec-0002', consentRound: 1 }),
    rec(2, { type: 'tool_call', toolCallId: 'tool-A', toolName: 'read_file', args: { path: '/workspace/project/notes.txt' }, status: 'pending', title: 'read_file', executionId: 'exec-0002', turnId: 'turn-0002' }),
    rec(3, { type: 'interaction_resolved', toolCallId: 'tool-A', outcome: 'selected', selectedOption: 'accept', executionId: 'exec-0002', consentRound: 1 }),
  ].join('\n')}\n`;
}

export const ACP_CALLS: readonly SyntheticCall[] = [
  { id: 'call-1', title: 'Read File', path: '/workspace/project/a.txt' },
  { id: 'call-2', title: 'Replace in File', path: '/workspace/project/a.txt' },
  { id: 'call-3', title: 'Write File', path: '/workspace/project/b.txt' },
];
