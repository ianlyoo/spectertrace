// Request words (4.3, design 4.3). Paths, commands and tool names come from a log, so they are untrusted text. They are
// returned as plain strings inside the words and never as markup.
import type { DivergenceRow, Event } from '../core';

type Row = Pick<DivergenceRow, 'request' | 'notComparableReason'>;

export function requestWords(row: Row, event: Event | undefined): string {
  const request = row.request;
  if (request === null) {
    const tool = event !== undefined && event.kind === 'tool_call' ? (event.data.tool?.name ?? 'tool') : 'tool';
    return `${tool} call (no request could be built: ${row.notComparableReason ?? 'no reason given'})`;
  }
  const { capability, path, command } = request;
  switch (capability) {
    case 'fs_write':
      return path === null ? 'write to an unknown path' : `write to ${path}`;
    case 'fs_read':
      return path === null ? 'read from an unknown path' : `read ${path}`;
    case 'shell':
      return command === null ? 'run a shell command' : `run ${command}`;
    default:
      return path === null ? `${capability} call` : `${capability} call on ${path}`;
  }
}
