// Test generators (design: "Generators (test/support/)"). Core exports no arbitraries, so these are Autopsy-local.
// Everything is synthetic: invented ids, `/workspace/project` paths, no secret- or path-shaped real values.
import fc from 'fast-check';
import { loadLog } from '../../src/core';
import type { Event, LoadFormat, LoadedLog } from '../../src/core';
import { buildSession } from '../../src/session/build';
import type { BuildResult, SessionModel } from '../../src/session/build';
import type { TimelineState } from '../../src/core';

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

// ---------------------------------------------------------------------------------------------------------------------
// Small building blocks
// ---------------------------------------------------------------------------------------------------------------------

const arbWord = fc.constantFrom('alpha', 'beta', 'notes', 'build', 'check', 'tidy', 'demo', 'run', 'list', 'clean');
const arbSentence = fc.array(arbWord, { minLength: 1, maxLength: 6 }).map((w) => w.join(' '));
const arbId = fc.integer({ min: 1, max: 99 }).map((n) => `id-${n}`);
const arbToolName = fc.constantFrom('read_file', 'execute_bash', 'fs_write', 'grep_search', 'list_directory');
const arbPath = fc.constantFrom('/workspace/project/notes.txt', '/workspace/project/src/a.ts', '/workspace/project');
const arbTime = fc.integer({ min: 0, max: 86_399 }).map((s) => {
  const h = String(Math.floor(s / 3600)).padStart(2, '0');
  const m = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const sec = String(s % 60).padStart(2, '0');
  return `2026-02-01T${h}:${m}:${sec}.000Z`;
});

/** A value of the wrong type for any field: used to replace one field now and then. */
const arbWrong: fc.Arbitrary<Json> = fc.constantFrom<Json>(null, 0, -1, 1.5, true, false, '', 'text', [], [1, 'a'], {}, { a: 1 });

/** With probability about 1 in 8 the value is replaced by a value of the wrong type. */
function maybeWrong<T extends Json>(arb: fc.Arbitrary<T>): fc.Arbitrary<Json> {
  return fc.oneof({ weight: 7, arbitrary: arb as fc.Arbitrary<Json> }, { weight: 1, arbitrary: arbWrong });
}

const APPROVAL_OPTIONS: Json = [
  { optionId: 'accept', name: 'Accept', kind: 'allow_once' },
  { optionId: 'always-accept', name: 'Always accept', kind: 'allow_always' },
  { optionId: 'reject', name: 'Reject', kind: 'reject_once' },
  { optionId: 'always-reject', name: 'Always reject', kind: 'reject_always' },
];
const INPUT_OPTIONS: Json = [
  { title: 'Unit tests', description: 'Fast' },
  { title: 'All checks', description: 'Slow', recommended: true },
];

// ---------------------------------------------------------------------------------------------------------------------
// Corruption of single lines
// ---------------------------------------------------------------------------------------------------------------------

export type Corruption = 'truncate' | 'bom' | 'crlf' | 'broken-quote' | 'garbage';

/** Damages one line in a named way. Pure: the same inputs give the same line. */
export function corrupt(line: string, mode: Corruption, cut = 0.5): string {
  switch (mode) {
    case 'truncate':
      return line.slice(0, Math.floor(line.length * Math.min(Math.max(cut, 0), 1)));
    case 'bom':
      return `\uFEFF${line}`;
    case 'crlf':
      return `${line}\r`;
    case 'broken-quote':
      return line.replace('"', '');
    case 'garbage':
      return 'this line is not a JSON record';
  }
}

const arbCorruption = fc.constantFrom<Corruption>('truncate', 'bom', 'crlf', 'broken-quote', 'garbage');

// ---------------------------------------------------------------------------------------------------------------------
// Record templates: session JSONL (replay-core design section 2)
// ---------------------------------------------------------------------------------------------------------------------

function envelope(n: number, time: Json, payload: Json): string {
  return JSON.stringify({ id: `00000000-0000-4000-a000-${String(n).padStart(12, '0')}`, timestamp: time, payload });
}

const arbSessionPayload = fc.oneof<fc.Arbitrary<Json>[]>(
  fc.record({ type: fc.constant('user'), content: maybeWrong(arbSentence), documents: fc.constant<Json>([]), images: fc.constant<Json>([]) }),
  fc.record({ type: fc.constant('turn_start'), executionId: maybeWrong(fc.constant('exec-demo')), turnId: maybeWrong(fc.constant('turn-demo')), boundarySource: fc.constant('observed') }),
  fc.record({ type: fc.constant('turn_end'), stopReason: maybeWrong(fc.constantFrom('end_turn', 'cancelled', 'max_tokens')), executionId: fc.constant('exec-demo'), turnId: fc.constant('turn-demo'), boundarySource: fc.constant('observed') }),
  fc.record({ type: fc.constant('assistant'), content: maybeWrong(arbSentence), operationType: fc.constantFrom('Say', 'Reasoning'), executionId: fc.constant('exec-demo'), turnId: fc.constant('turn-demo') }),
  fc.record({ type: fc.constant('tool_call'), toolCallId: maybeWrong(arbId), toolName: maybeWrong(arbToolName), args: maybeWrong(arbPath.map((path) => ({ path }))), status: fc.constant('pending'), title: arbToolName }),
  fc.record({ type: fc.constant('tool_result'), toolCallId: maybeWrong(arbId), content: maybeWrong(arbSentence), success: maybeWrong(fc.boolean()), status: fc.constantFrom('completed', 'failed') }),
  fc.record({
    type: fc.constant('pending_interaction'),
    interactionType: maybeWrong(fc.constantFrom('tool_approval', 'user_input')),
    toolCallId: maybeWrong(arbId),
    question: maybeWrong(arbSentence),
    options: fc.oneof(fc.constant(APPROVAL_OPTIONS), fc.constant(INPUT_OPTIONS), arbWrong),
    consentRound: fc.constant(1),
  }),
  fc.record({
    type: fc.constant('interaction_resolved'),
    toolCallId: maybeWrong(arbId),
    outcome: maybeWrong(fc.constantFrom('selected', 'answered', 'cancelled', 'rejected')),
    selectedOption: maybeWrong(fc.constantFrom('accept', 'reject', 'always-accept', 'All checks')),
    consentRound: fc.constant(1),
  }),
  fc.record({ type: fc.constant('usage_summary'), usage: maybeWrong(fc.record({ inputTokens: fc.nat(500), outputTokens: fc.nat(500) })) }),
  fc.record({ type: fc.constant('future_record_type'), note: arbSentence }),
);

/** One session record line (always a single line of JSON text, possibly with wrong-typed fields). */
export const arbSessionRecordLine: fc.Arbitrary<string> = fc
  .tuple(fc.nat(9999), fc.oneof({ weight: 8, arbitrary: arbTime as fc.Arbitrary<Json> }, { weight: 1, arbitrary: arbWrong }), arbSessionPayload)
  .map(([n, t, p]) => envelope(n, t, p));

// ---------------------------------------------------------------------------------------------------------------------
// Record templates: ACP stream (replay-core design section 2)
// ---------------------------------------------------------------------------------------------------------------------

function update(inner: Json, sessionId: Json = 'sess-demo'): string {
  return JSON.stringify({ type: 'sessionUpdate', data: { sessionId, update: inner } });
}
const kiroMeta = (kiro: Json): Json => ({ kiro });

const arbAcpUpdate: fc.Arbitrary<string> = fc.oneof(
  fc.record({ t: maybeWrong(arbSentence) }).map(({ t }) => update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: t }, _meta: kiroMeta({ executionId: 'exec-demo', turnId: 'turn-demo' }) })),
  fc.record({ t: maybeWrong(arbSentence) }).map(({ t }) => update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: t } })),
  fc.record({ id: maybeWrong(arbId), cmd: arbSentence }).map(({ id, cmd }) => update({ sessionUpdate: 'tool_call', toolCallId: id, title: 'Run Command', kind: 'execute', rawInput: { command: cmd } })),
  fc.record({ id: maybeWrong(arbId), status: maybeWrong(fc.constantFrom('completed', 'failed')) }).map(({ id, status }) =>
    update({ sessionUpdate: 'tool_call_update', toolCallId: id, status, rawOutput: { output: 'total 0', exitCode: 0 } }),
  ),
  fc.record({ id: maybeWrong(arbId), q: maybeWrong(arbSentence), opts: fc.oneof(fc.constant(APPROVAL_OPTIONS), arbWrong) }).map(({ id, q, opts }) =>
    update({ sessionUpdate: 'session_info_update', _meta: kiroMeta({ kind: 'pending_interaction', toolCallId: id, interactionType: 'tool_approval', question: q, options: opts, consentRound: 1 }) }),
  ),
  fc.record({ id: maybeWrong(arbId), outcome: maybeWrong(fc.constantFrom('selected', 'cancelled', 'rejected')) }).map(({ id, outcome }) =>
    update({ sessionUpdate: 'session_info_update', _meta: kiroMeta({ kind: 'interaction_resolved', toolCallId: id, outcome, selectedOption: 'accept', consentRound: 1 }) }),
  ),
  fc.record({ status: maybeWrong(fc.constantFrom('started', 'completed', 'failed')), name: maybeWrong(fc.constant('Example hook')) }).map(({ status, name }) =>
    update({ sessionUpdate: 'session_info_update', _meta: kiroMeta({ kind: 'hook_update', hook: { hookId: '.kiro/hooks/example-hook.json', operationId: 'op-1', name, status, actionType: 'runCommand' } }) }),
  ),
  fc.constant(update({ sessionUpdate: 'future_update_kind' })),
);

const arbAcpEnvelopeOther: fc.Arbitrary<string> = fc.oneof(
  fc.constant(JSON.stringify({ type: 'runStarted', data: { payloadSchema: 'acp', acpProtocolVersion: 1, engine: 'v3' } })),
  fc.constantFrom('success', 'error', 'cancelled').map((status) => JSON.stringify({ type: 'runFinished', data: { sessionId: 'sess-demo', status, stopReason: 'end_turn', finalText: 'Done.', finalTextTruncated: false } })),
  arbSentence.map((error) => JSON.stringify({ type: 'runError', data: { sessionId: 'sess-demo', status: 'error', error } })),
  arbWrong.map((data) => JSON.stringify({ type: 'sessionUpdate', data })),
);

/** One ACP stream record line. */
export const arbAcpRecordLine: fc.Arbitrary<string> = fc.oneof({ weight: 6, arbitrary: arbAcpUpdate }, { weight: 1, arbitrary: arbAcpEnvelopeOther });

/** A diagnostic line the CLI prints between records. */
export const arbDiagnosticLine: fc.Arbitrary<string> = fc
  .tuple(fc.constantFrom('INFO', 'WARN', 'ERROR', 'DEBUG'), arbSentence)
  .map(([level, msg]) => `[${level}] [KRS] ${msg}`);

/** A line of 2,000 to 20,000 characters (valid JSON text with one long string field). */
export const arbLongLine = (kind: 'session' | 'acp'): fc.Arbitrary<string> =>
  fc.integer({ min: 2000, max: 20_000 }).map((n) => {
    const text = 'x'.repeat(n);
    return kind === 'session'
      ? envelope(1, '2026-02-01T09:00:00.000Z', { type: 'user', content: text, documents: [], images: [] })
      : update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } });
  });

// ---------------------------------------------------------------------------------------------------------------------
// Text assembly: blank runs, BOM, CRLF, truncation
// ---------------------------------------------------------------------------------------------------------------------

/** A blank or whitespace-only line. */
const arbBlankLine = fc.constantFrom('', '', '', ' ', '\t', '   ', ' \t ');

/** A run of 1 to 8 blank lines (length 1 appears often). */
const arbBlankRun: fc.Arbitrary<string[]> = fc
  .oneof({ weight: 2, arbitrary: fc.constant(1) }, { weight: 3, arbitrary: fc.integer({ min: 1, max: 8 }) })
  .chain((n) => fc.array(arbBlankLine, { minLength: n, maxLength: n }));

type Piece = { kind: 'record'; line: string } | { kind: 'blank'; lines: string[] };

function arbPieces(record: fc.Arbitrary<string>, kind: 'session' | 'acp', withDiagnostics: boolean): fc.Arbitrary<Piece[]> {
  const line: fc.Arbitrary<string> = fc.oneof(
    { weight: 12, arbitrary: record },
    { weight: 2, arbitrary: fc.tuple(record, arbCorruption, fc.double({ min: 0, max: 1, noNaN: true })).map(([l, m, c]) => corrupt(l, m, c)) },
    { weight: 1, arbitrary: arbLongLine(kind) },
    { weight: withDiagnostics ? 2 : 0, arbitrary: arbDiagnosticLine },
    { weight: 1, arbitrary: fc.constantFrom('{}', '[]', '42', 'null', '"text"', '{"payload":') },
  );
  return fc.array(
    fc.oneof({ weight: 6, arbitrary: line.map((l): Piece => ({ kind: 'record', line: l })) }, { weight: 1, arbitrary: arbBlankRun.map((lines): Piece => ({ kind: 'blank', lines })) }),
    { minLength: 0, maxLength: 24 },
  );
}

export interface TextShape {
  /** Line ending used between lines. */
  eol: '\n' | '\r\n';
  /** Add a final line ending. */
  finalEol: boolean;
  /** Cut the text at this fraction of its length (1 keeps all). */
  keep: number;
}

const arbShape: fc.Arbitrary<TextShape> = fc.record({
  eol: fc.constantFrom<'\n' | '\r\n'>('\n', '\n', '\r\n'),
  finalEol: fc.boolean(),
  keep: fc.oneof({ weight: 6, arbitrary: fc.constant(1) }, { weight: 1, arbitrary: fc.double({ min: 0, max: 1, noNaN: true }) }),
});

function assemble(pieces: readonly Piece[], shape: TextShape, bom: boolean): string {
  const lines: string[] = [];
  for (const p of pieces) {
    if (p.kind === 'record') lines.push(p.line);
    else lines.push(...p.lines);
  }
  let text = lines.join(shape.eol) + (shape.finalEol && lines.length > 0 ? shape.eol : '');
  if (shape.keep < 1) text = text.slice(0, Math.floor(text.length * shape.keep));
  return (bom ? '\uFEFF' : '') + text;
}

function arbText(record: fc.Arbitrary<string>, kind: 'session' | 'acp', withDiagnostics: boolean): fc.Arbitrary<string> {
  return fc.tuple(arbPieces(record, kind, withDiagnostics), arbShape, fc.boolean()).map(([pieces, shape, bom]) => assemble(pieces, shape, bom));
}

/** Session JSONL text: records, wrong types, truncation, BOM, CRLF, blank runs, whitespace-only lines, long lines. */
export const arbSessionText: fc.Arbitrary<string> = arbText(arbSessionRecordLine, 'session', false);

/** ACP stream text: as above, plus diagnostic lines between records. */
export const arbAcpText: fc.Arbitrary<string> = arbText(arbAcpRecordLine, 'acp', true);

/** Text of either format, with the format a caller can pass to `loadLog`. */
export const arbLogText: fc.Arbitrary<{ text: string; format: LoadFormat }> = fc.oneof(
  arbSessionText.map((text) => ({ text, format: 'session-jsonl' as LoadFormat })),
  arbAcpText.map((text) => ({ text, format: 'acp-stream' as LoadFormat })),
);

/** Text made only of blank and whitespace-only lines (including the empty text). */
export const arbBlankOnlyText: fc.Arbitrary<string> = fc.array(arbBlankRun, { maxLength: 4 }).map((runs) => runs.flat().join('\n'));

// ---------------------------------------------------------------------------------------------------------------------
// Labels and hostile strings
// ---------------------------------------------------------------------------------------------------------------------

/** File names with spaces, non-ASCII characters and path-like parts. No real paths. */
export const arbLabel: fc.Arbitrary<string> = fc.oneof(
  fc.constantFrom('session.jsonl', 'messages.jsonl', 'my session (1).jsonl', 'run log.txt', 'journal-éè.jsonl', '会话.jsonl', 'a/b/c.jsonl', '..\\up\\x.jsonl', '/workspace/project/messages.jsonl', 'C:\\workspace\\project\\log.jsonl', '.hidden', 'no-extension'),
  fc
    .array(fc.constantFrom('a', 'b', 'Z', '7', ' ', '-', '_', '.', 'é', 'ß', '日', '/', '\\'), { minLength: 1, maxLength: 24 })
    .map((c) => c.join(''))
    .filter((s) => s.trim().length > 0),
);

const HOSTILE_FRAGMENTS = [
  '<script>alert(1)</script>',
  '<img src=x onerror=alert(1)>',
  '</pre><b>bold</b>',
  '"><svg onload=alert(1)>',
  "'; DROP TABLE events; --",
  '<a href="javascript:alert(1)">x</a>',
  '&lt;b&gt; &amp; &#x3C;',
  '{{constructor.constructor("x")()}}',
  '${1+1}',
  '\u0000\u0007\u001b[31m',
  '\u202Eevil\u202C',
  '\u2028\u2029',
  '\uD800',
  '\uDC00',
  'a\uD800b',
  '\r\n',
];

/** Strings with markup, quotes, script text, control characters and lone surrogates. */
export const arbHostile: fc.Arbitrary<string> = fc
  .array(fc.oneof(fc.constantFrom(...HOSTILE_FRAGMENTS), arbWord, fc.string({ maxLength: 8 })), { minLength: 1, maxLength: 5 })
  .map((parts) => parts.join(''));

// ---------------------------------------------------------------------------------------------------------------------
// Builders that run the real adapters
// ---------------------------------------------------------------------------------------------------------------------

/** Runs Core's `loadLog`. Events come from the real adapters. */
export function loadEvents(text: string, label = 'test.jsonl', format?: LoadFormat): LoadedLog {
  return loadLog(text, label, format);
}

/** Events of a text, in order. */
export function eventsOf(text: string, label = 'test.jsonl', format?: LoadFormat): readonly Event[] {
  return loadEvents(text, label, format).events;
}

type OkBuild = Extract<BuildResult, { ok: true }>;

/** Builds a session the way the app does; throws if the build fails (test code only). */
export function buildOk(text: string, label = 'test.jsonl', choice: 'auto' | LoadFormat = 'auto'): { session: SessionModel; timeline: TimelineState } {
  const r = buildSession({ text, label, choice, sample: null });
  if (!r.ok) throw new Error(`buildSession failed: ${r.failure.stage}`);
  return { session: r.session, timeline: r.timeline };
}

export interface ArbSessionValue {
  text: string;
  label: string;
  choice: 'auto' | LoadFormat;
  session: SessionModel;
  timeline: TimelineState;
}

/** `buildSession` over generated session or ACP text, filtered to ok results. */
export const arbSession: fc.Arbitrary<ArbSessionValue> = fc
  .tuple(fc.oneof(arbSessionText, arbAcpText), arbLabel, fc.constantFrom<'auto' | LoadFormat>('auto', 'auto', 'session-jsonl', 'acp-stream'))
  .map(([text, label, choice]) => ({ text, label, choice, result: buildSession({ text, label, choice, sample: null }) }))
  .filter((v): v is typeof v & { result: OkBuild } => v.result.ok)
  .map((v) => ({ text: v.text, label: v.label, choice: v.choice, session: v.result.session, timeline: v.result.timeline }));
