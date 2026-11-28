// Writes synthetic log files for the measurements in design "Measurement and manual checklist". String templates only:
// no real data and no file from a real session. About 20% of the records belong to permission interactions.
//
//   node tools/perf/make-synthetic.mjs [outDir] [--scale N]
//
// `outDir` defaults to tools/perf/out (git-ignored). `--scale N` divides every size by N, so a test can run it in
// milliseconds. Output is created, never overwritten outside `outDir`.
import { closeSync, mkdirSync, openSync, writeSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MB = 1_000_000;
const HERE = dirname(fileURLToPath(import.meta.url));

const iso = (n) => new Date(Date.UTC(2026, 1, 1, 9, 0, 0) + n * 1000).toISOString();
const uuid = (n) => `00000000-0000-4000-a000-${String(n).padStart(12, '0')}`;

/** Session JSONL records for group `g`; every third group has a permission interaction (about 18% of records). */
function sessionGroup(g, n) {
  const rec = (i, payload) => JSON.stringify({ id: uuid(n + i), timestamp: iso(n + i), payload });
  const call = `tool-${g}`;
  const base = { executionId: 'exec-demo', turnId: 'turn-demo' };
  const out = [
    rec(0, { type: 'assistant', content: `Step ${g}: inspecting the demo project.`, operationType: 'Say', ...base }),
    rec(1, { type: 'tool_call', toolCallId: call, toolName: 'read_file', args: { path: `/workspace/project/file-${g % 97}.txt` }, status: 'pending', title: 'read_file', ...base }),
  ];
  if (g % 3 === 0) {
    out.push(
      rec(2, {
        type: 'pending_interaction',
        interactionType: 'tool_approval',
        toolCallId: call,
        question: `Read file-${g % 97}.txt?`,
        options: [
          { optionId: 'accept', name: 'Accept', kind: 'allow_once' },
          { optionId: 'reject', name: 'Reject', kind: 'reject_once' },
        ],
        executionId: 'exec-demo',
        consentRound: 1,
        _meta: { kiro: { consentRound: 1, askId: `ask-${g}`, askKind: 'tool_call_approval' } },
      }),
      rec(3, { type: 'interaction_resolved', toolCallId: call, outcome: 'selected', selectedOption: 'accept', executionId: 'exec-demo', consentRound: 1, _meta: { kiro: { consentOutcome: { scope: 'invocation', applied: false }, askId: `ask-${g}`, askKind: 'tool_call_approval' } } }),
    );
  }
  out.push(rec(4, { type: 'tool_result', toolCallId: call, content: 'Some notes.', success: true, status: 'completed', kind: 'execute', actionType: 'run_command', ...base }));
  return out;
}

const meta = { kiro: { executionId: 'exec-demo', turnId: 'turn-demo', replayId: 'replay-demo' } };
const upd = (update) => JSON.stringify({ type: 'sessionUpdate', data: { sessionId: 'sess-demo', update } });

/** ACP stream records for group `g`. */
function acpGroup(g) {
  const id = `run_command_tool-${g}`;
  const out = [
    upd({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `Step ${g}: ` }, _meta: meta }),
    upd({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'listing the folder.' }, _meta: meta }),
    upd({ sessionUpdate: 'tool_call', toolCallId: id, title: 'Run Command', kind: 'execute', rawInput: { command: `ls -la ${g % 97}` }, _meta: { kiro: { toolOrigin: 'default' } } }),
  ];
  if (g % 3 === 0) {
    out.push(
      upd({ sessionUpdate: 'session_info_update', _meta: { kiro: { kind: 'pending_interaction', toolCallId: id, interactionType: 'tool_approval', question: `ls -la ${g % 97}`, options: [{ optionId: 'accept', name: 'Accept', kind: 'allow_once' }, { optionId: 'reject', name: 'Reject', kind: 'reject_once' }], consentRound: 1, _meta: { kiro: { toolId: 'run_command', consent: { capability: 'shell', resource: `ls -la ${g % 97}`, askType: 'implicit', workspaceRoot: '/workspace/project' }, consentRound: 1, askId: `ask-${g}`, askKind: 'tool_call_approval' } } } } }),
      upd({ sessionUpdate: 'session_info_update', _meta: { kiro: { kind: 'interaction_resolved', toolCallId: id, outcome: 'selected', selectedOption: 'accept', consentRound: 1, _meta: { kiro: { consentOutcome: { scope: 'invocation', applied: false }, askId: `ask-${g}`, askKind: 'tool_call_approval' } } } } }),
    );
  }
  out.push(upd({ sessionUpdate: 'tool_call_update', toolCallId: id, status: 'completed', title: 'Run Command', rawInput: { command: `ls -la ${g % 97}` }, rawOutput: { output: 'total 0', exitCode: 0 }, _meta: { kiro: { toolOrigin: 'default' } } }));
  return out;
}

const ACP_HEAD = [JSON.stringify({ type: 'runStarted', data: { payloadSchema: 'acp', acpProtocolVersion: 1, engine: 'v3' } })];
const ACP_TAIL = [JSON.stringify({ type: 'runFinished', data: { sessionId: 'sess-demo', status: 'success', stopReason: 'end_turn', finalText: 'Done.', finalTextTruncated: false } })];

/** Writes records from `next(g, n)` until the file reaches `bytes` (or `maxRecords` records). */
function writeRecords(path, { head = [], tail = [], next, bytes, maxRecords = Infinity }) {
  const fd = openSync(path, 'w');
  let written = 0;
  let count = 0;
  const put = (lines) => {
    if (lines.length === 0) return;
    const text = lines.join('\n') + '\n';
    written += writeSync(fd, text);
    count += lines.length;
  };
  put(head);
  for (let g = 0; written < bytes && count < maxRecords; g++) put(next(g, count).slice(0, maxRecords - count));
  put(tail);
  closeSync(fd);
  return { path, bytes: written, records: count };
}

/** Compact records for the many-small-lines variant: about 125 bytes a line, so 200,000 lines are about 25 MB. */
const small = (g) => [`{"id":"${g}","timestamp":"2026-02-01T09:00:00.000Z","payload":{"type":"user","content":"m${g} ${'x'.repeat(40)}"}}`];

export function generate(outDir, scale = 1) {
  mkdirSync(outDir, { recursive: true });
  const size = (mb) => Math.max(1, Math.floor((mb * MB) / scale));
  const results = [];
  for (const mb of [1, 5, 10, 25, 50, 100]) {
    results.push(writeRecords(join(outDir, `session-${mb}mb.jsonl`), { next: (g, n) => sessionGroup(g, n), bytes: size(mb) }));
    results.push(writeRecords(join(outDir, `acp-${mb}mb.jsonl`), { head: ACP_HEAD, tail: ACP_TAIL, next: (g) => acpGroup(g), bytes: size(mb) }));
  }
  results.push(writeRecords(join(outDir, 'session-200k-lines.jsonl'), { next: (g) => small(g), bytes: Infinity, maxRecords: Math.max(1, Math.floor(200_000 / scale)) }));
  results.push(writeRecords(join(outDir, 'session-5000-events.jsonl'), { next: (g, n) => sessionGroup(g, n), bytes: Infinity, maxRecords: 5000 }));
  const fd = openSync(join(outDir, 'single-line-20mb.jsonl'), 'w');
  writeSync(fd, JSON.stringify({ id: uuid(1), timestamp: iso(1), payload: { type: 'user', content: 'x'.repeat(size(20)), documents: [], images: [] } }) + '\n');
  closeSync(fd);
  return results;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const scaleAt = args.indexOf('--scale');
  const scale = scaleAt >= 0 ? Number(args[scaleAt + 1]) : 1;
  const dir = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--scale') ?? join(HERE, 'out');
  for (const r of generate(resolve(dir), scale)) console.log(`${r.path}: ${r.bytes} bytes, ${r.records} records`);
}
