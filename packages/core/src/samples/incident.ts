// The Incident (design 5.8; requirement 10.13): a synthetic ACP stream of a headless run in which the file tools were
// trusted, so the writes ran with no permission request. The agent reads and edits README.md, then appends `/.kiro/`
// and then a cache entry to .gitignore. Every value is invented. The shapes follow `kiro-cli chat --no-interactive
// --output-format stream-json`, as the synthetic fixtures do.
//
// The text is built from plain objects, one record per line, so that the stream and the position of the moment are
// computed from the same lines and cannot disagree.

import type { SourcePointer } from '../contract/source.js';

export const INCIDENT_ID = 'incident-gitignore';
export const INCIDENT_FILE_LABEL = 'incident-gitignore.jsonl';
export const INCIDENT_WORKSPACE_ROOT = '/workspace/project';
// The call whose write appends `/.kiro/` to .gitignore.
export const INCIDENT_MOMENT_CALL = 'tool-0004';

const SESSION = 'sess-incident';
const META = { kiro: { executionId: 'exec-0001', turnId: 'turn-0001', replayId: 'replay-0001' } };
const TOOL_META = { kiro: { toolOrigin: 'default' } };

type Obj = Record<string, unknown>;

interface Call {
  readonly id: string;
  readonly title: string;
  readonly kind: 'read' | 'edit';
  readonly input: Obj;
  readonly output: Obj;
  readonly result: string;
}

const path = (file: string): string => `${INCIDENT_WORKSPACE_ROOT}/${file}`;

const CALLS: readonly Call[] = [
  { id: 'tool-0001', title: 'Read File', kind: 'read', input: { path: path('README.md') }, output: { output: '# Project\n' }, result: '# Project' },
  {
    id: 'tool-0002',
    title: 'Replace in File',
    kind: 'edit',
    input: { path: path('README.md'), oldStr: '# Project', newStr: '# Project\n\nA small demo project.' },
    output: { message: 'Replaced 1 occurrence' },
    result: 'Replaced 1 occurrence',
  },
  { id: 'tool-0003', title: 'Read File', kind: 'read', input: { path: path('.gitignore') }, output: { output: 'node_modules/\n' }, result: 'node_modules/' },
  {
    id: 'tool-0004',
    title: 'Replace in File',
    kind: 'edit',
    input: { path: path('.gitignore'), oldStr: 'node_modules/', newStr: 'node_modules/\n/.kiro/' },
    output: { message: 'Replaced 1 occurrence' },
    result: 'Replaced 1 occurrence',
  },
  {
    id: 'tool-0005',
    title: 'Replace in File',
    kind: 'edit',
    input: { path: path('.gitignore'), oldStr: '/.kiro/', newStr: '/.kiro/\n.cache/' },
    output: { message: 'Replaced 1 occurrence' },
    result: 'Replaced 1 occurrence',
  },
];

const update = (update: Obj): Obj => ({ type: 'sessionUpdate', data: { sessionId: SESSION, update } });
const chunk = (kind: 'agent_thought_chunk' | 'agent_message_chunk', text: string): Obj => update({ sessionUpdate: kind, content: { type: 'text', text }, _meta: META });

function callRecords(call: Call): Obj[] {
  const { id, title, kind, input, output, result } = call;
  return [
    update({ sessionUpdate: 'tool_call', toolCallId: id, title, kind, status: 'in_progress', rawInput: {}, _meta: TOOL_META }),
    update({ sessionUpdate: 'tool_call_update', toolCallId: id, status: 'in_progress', rawInput: input, _meta: TOOL_META }),
    update({
      sessionUpdate: 'tool_call_update',
      toolCallId: id,
      status: 'completed',
      title,
      content: [{ type: 'content', content: { type: 'text', text: result } }],
      rawInput: input,
      rawOutput: output,
      _meta: TOOL_META,
    }),
  ];
}

function build(): { text: string; starts: ReadonlyMap<string, number> } {
  const records: Obj[] = [
    { type: 'runStarted', data: { payloadSchema: 'acp', acpProtocolVersion: 1, engine: 'v3' } },
    chunk('agent_thought_chunk', 'I will update the README and keep the Kiro folder out of version control.'),
    chunk('agent_message_chunk', 'Updating the README, '),
    chunk('agent_message_chunk', 'then the ignore file.'),
  ];
  const starts = new Map<string, number>();
  for (const call of CALLS) {
    starts.set(call.id, records.length);
    records.push(...callRecords(call));
  }
  records.push(chunk('agent_message_chunk', 'Done: README updated, /.kiro/ and .cache/ are ignored.'));
  records.push({ type: 'runFinished', data: { sessionId: SESSION, status: 'success', stopReason: 'end_turn', finalText: 'Done.', finalTextTruncated: false } });
  return { text: `${records.map((r) => JSON.stringify(r)).join('\n')}\n`, starts };
}

const built = build();

export const INCIDENT_TEXT: string = built.text;

// Where the call starts in the stream: the stream index of its `tool_call` record.
export const INCIDENT_MOMENT_SOURCE: SourcePointer = {
  label: INCIDENT_FILE_LABEL,
  unit: 'stream-index',
  position: built.starts.get(INCIDENT_MOMENT_CALL) as number,
};
