// Request words (4.3, design 4.3). Paths, commands and tool names come from a log, so they are untrusted text. They are
// returned as plain strings inside the words and never as markup.
import type { DivergenceRow, Event } from '../core';

type JsonObject = NonNullable<Extract<Event, { kind: 'tool_call' }>['data']['args']>;

// A call's arguments often arrive in a later record than the one that starts it. This reads the last arguments that
// any record of the call carries, indexed once for a whole log.
export function indexArgs(events: readonly Event[]): (event: Event | undefined) => JsonObject | null {
  const byId = new Map<string, JsonObject>();
  for (const e of events) {
    if ((e.kind === 'tool_call' || e.kind === 'tool_result') && e.data.toolCallId !== null && e.data.args !== null) byId.set(e.data.toolCallId, e.data.args);
  }
  return (event) => (event === undefined || event.kind !== 'tool_call' || event.data.toolCallId === null ? null : (byId.get(event.data.toolCallId) ?? null));
}

type Row = Pick<DivergenceRow, 'request' | 'notComparableReason'>;

const MAX_ADDED = 40;

// 4.17: what a write adds, when the call carries the text it replaces and the text that replaces it and the second
// begins with the first. Nothing else of the arguments is read, and the record itself is never shown.
export function addedText(event: Event | undefined, later: JsonObject | null = null): string | null {
  if (event === undefined || event.kind !== 'tool_call') return null;
  const args = later ?? event.data.args;
  const before = args?.['oldStr'];
  const after = args?.['newStr'];
  if (typeof before !== 'string' || typeof after !== 'string' || before === '' || !after.startsWith(before)) return null;
  const added = after.slice(before.length).replace(/^\n+|\n+$/g, '');
  if (added === '') return null;
  return added.length > MAX_ADDED ? `${added.slice(0, MAX_ADDED)}…` : added;
}

export function requestWords(row: Row, event: Event | undefined, args: JsonObject | null = null): string {
  const request = row.request;
  if (request === null) {
    const tool = event !== undefined && event.kind === 'tool_call' ? (event.data.tool?.name ?? 'tool') : 'tool';
    return `${tool} call (no request could be built: ${row.notComparableReason ?? 'no reason given'})`;
  }
  const { capability, path, command } = request;
  switch (capability) {
    case 'fs_write':
    {
      if (path === null) return 'write to an unknown path';
      const added = addedText(event, args);
      return added === null ? `write to ${path}` : `write to ${path} (adds ${/\s/.test(added) ? `"${added}"` : added})`;
    }
    case 'fs_read':
      return path === null ? 'read from an unknown path' : `read ${path}`;
    case 'shell':
      return command === null ? 'run a shell command' : `run ${command}`;
    default:
      return path === null ? `${capability} call` : `${capability} call on ${path}`;
  }
}
