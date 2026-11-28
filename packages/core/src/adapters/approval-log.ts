// Approval log adapter (design 5.10; requirement 13): a neutral JSONL format for a human review workflow. One record
// per line, three record types, one Event per record, so every Event has its own source line.
//   submitted        -> tool_call          (the requested action; the requester is the agent)
//   review_requested -> permission_request (interaction tool_approval)
//   decided          -> permission_outcome (approve, reject or no_answer)
// The link pass (5.5) pairs requests with tool calls and outcomes with requests, on `itemId`.
import type { Event, PermissionDecision } from '../contract/event.js';
import type { JsonObject } from '../contract/json.js';
import type { SourcePointer } from '../contract/source.js';
import { parseIsoTimestamp } from '../contract/time.js';
import type { Time } from '../contract/time.js';
import { link } from './link.js';
import { readLines } from './lines.js';
import type { ParseResult, Rejected, Warning } from './lines.js';
const DECISIONS: Readonly<Record<string, PermissionDecision>> = { approve: 'accept', reject: 'reject', no_answer: 'unknown' };
// The records are fresh results of JSON.parse, so an own key named `__proto__` is only a key; hasOwn keeps an
// inherited name (`constructor`, `toString`) from counting as a field.
const own = (record: JsonObject, key: string): unknown => (Object.hasOwn(record, key) ? record[key] : undefined);
const str = (record: JsonObject, key: string): string | undefined => {
  const v = own(record, key);
  return typeof v === 'string' ? v : undefined;
};
// A field that may be missing but, when present, must be a string.
const optionalStr = (record: JsonObject, key: string): boolean => !Object.hasOwn(record, key) || typeof record[key] === 'string';
// Why a record is not usable, or null when it is. 13.1, 13.5.
function problemWith(record: JsonObject): string | null {
  const type = str(record, 'type');
  if (type !== 'submitted' && type !== 'review_requested' && type !== 'decided') return 'type is not submitted, review_requested or decided';
  for (const key of ['itemId', 'at']) if (str(record, key) === undefined) return `${key} is not a string`;
  const required = type === 'submitted' ? ['requestedBy', 'action', 'target'] : ['reviewer'];
  for (const key of required) if (str(record, key) === undefined) return `${key} is not a string`;
  if (type === 'submitted' && !optionalStr(record, 'summary')) return 'summary is not a string';
  if (type === 'decided') {
    const decision = str(record, 'decision');
    if (decision === undefined || !Object.hasOwn(DECISIONS, decision)) return 'decision is not approve, reject or no_answer';
    if (!optionalStr(record, 'note')) return 'note is not a string';
  }
  return null;
}
// Reads the text of an approval log. Never throws, whatever the text is (13.5).
//  - `events`: one Event per accepted line, in file order, orders 0..n-1, requests linked to the tool call of their
//    item and outcomes linked to their request;
//  - `rejected`: every line that gave no Event (not JSON, not an object, an unknown `type`, a field of the wrong type);
//  - `warnings`: a bad timestamp, and a request or outcome that links to nothing;
//  - `recordsRead`: the number of lines read, so events + rejected always equals it.
// `label` names the file in every source pointer.
export function parseApprovalLog(text: string, label: string): ParseResult {
  const read = readLines(text, label, { unit: 'line', diagnostics: false });
  const events: Event[] = [];
  const warnings: Warning[] = [];
  const rejected: Rejected[] = [...read.rejected];
  // The items that have a `submitted` record so far. A request or an outcome of any other item links to no tool call (13.5).
  const submitted = new Set<string>();
  for (const line of read.parsed) {
    const record = line.record;
    const problem = problemWith(record);
    if (problem !== null) {
      rejected.push({ source: line.source, reason: 'bad-envelope', class: 'malformed', excerpt: line.excerpt });
      continue;
    }
    const type = str(record, 'type') as string;
    const itemId = str(record, 'itemId') as string;
    const time: Time = parseIsoTimestamp(str(record, 'at') as string);
    const source: SourcePointer = line.source;
    if (!time.known) warnings.push({ source, code: 'bad-timestamp', message: 'the timestamp is not a UTC ISO-8601 time; the event has no time' });
    const base = { order: events.length, time, source, origin: 'approval-log', raw: record } as const;
    if (type === 'submitted') {
      const action = str(record, 'action') as string;
      const target = str(record, 'target') as string;
      const path = action === 'read' || action === 'write';
      submitted.add(itemId);
      events.push({
        ...base,
        kind: 'tool_call',
        actor: 'agent',
        data: {
          toolCallId: itemId,
          tool: { name: action, nameSource: 'approval-action' },
          args: path ? { path: target } : { target },
          phase: 'start',
          status: null,
          toolKind: null,
          updates: [],
        },
      });
    } else if (type === 'review_requested') {
      events.push({
        ...base,
        kind: 'permission_request',
        actor: 'policy',
        data: {
          interaction: 'tool_approval',
          askId: itemId,
          toolCallId: submitted.has(itemId) ? itemId : null,
          modelToolUseId: null,
          consentRound: null,
          question: null,
          tool: null,
          args: null,
          options: [],
          gatesOrder: null,
          resolved: false,
          trigger: null,
        },
      });
    } else {
      const decision = str(record, 'decision') as string;
      const named = decision !== 'no_answer';
      events.push({
        ...base,
        kind: 'permission_outcome',
        actor: named ? 'user' : 'policy',
        data: {
          decision: DECISIONS[decision] as PermissionDecision,
          selectedOption: null,
          optionKind: null,
          appliesTo: null,
          decider: named ? 'user' : 'unknown',
          deciderBasis: named ? 'approval-reviewer-recorded' : 'approval-no-answer',
          requestOrder: null,
          gatesOrder: null,
          askId: itemId,
          toolCallId: submitted.has(itemId) ? itemId : null,
          modelToolUseId: null,
          consentRound: null,
        },
      });
    }
  }
  rejected.sort((a, b) => a.source.position - b.source.position);
  const linked = link(events);
  const all = [...warnings, ...linked.warnings].sort((a, b) => a.source.position - b.source.position);
  return { events: linked.events, rejected, warnings: all, recordsRead: read.recordsRead };
}
