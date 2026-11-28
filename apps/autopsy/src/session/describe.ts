// Text and shape tables for markers and the drawer (4.2, 4.3, 6.1, 6.2). The tables are total over Core's kinds, so a
// new kind is a compile error. `explainEvent` ends in a `never` check for the same reason.
import type { Actor, Event, EventKind, SourcePointer, ToolRef } from '../core';

export const KIND_LABEL: Record<EventKind, string> = {
  prompt: 'prompt',
  message: 'say',
  tool_call: 'call',
  tool_result: 'result',
  permission_request: 'ask',
  permission_outcome: 'answer',
  hook_run: 'hook',
  usage: 'usage',
  turn_boundary: 'turn',
  unrecognized: 'unrec.',
};

// The CSS shape of the kind glyph. One distinct name per kind (4.3).
export const KIND_SHAPE: Record<EventKind, string> = {
  prompt: 'square',
  message: 'circle',
  tool_call: 'triangle',
  tool_result: 'triangle-down',
  permission_request: 'diamond',
  permission_outcome: 'diamond-filled',
  hook_run: 'hexagon',
  usage: 'bar',
  turn_boundary: 'line',
  unrecognized: 'dashed-question',
};

// Plain-words kind names for sentences and accessible names.
export const KIND_WORDS: Record<EventKind, string> = {
  prompt: 'prompt',
  message: 'message',
  tool_call: 'tool call',
  tool_result: 'tool result',
  permission_request: 'permission request',
  permission_outcome: 'permission outcome',
  hook_run: 'hook run',
  usage: 'usage record',
  turn_boundary: 'turn boundary',
  unrecognized: 'unrecognized record',
};

// Actors, including the `unknown` that only `unrecognized` events may have.
export const ACTOR_LETTER: Record<Actor | 'unknown', string> = {
  user: 'U',
  agent: 'A',
  hook: 'H',
  policy: 'P',
  unknown: '?',
};

export const ACTOR_WORD: Record<Actor | 'unknown', string> = {
  user: 'user',
  agent: 'agent',
  hook: 'hook',
  policy: 'policy',
  unknown: 'unknown',
};

// The label a marker shows. A reasoning message reads `think`; the other message channel reads `say`.
export function kindLabelOf(event: Event): string {
  return event.kind === 'message' && event.data.channel === 'reasoning' ? 'think' : KIND_LABEL[event.kind];
}

// The tool name as recorded. Where it came from is `describeNameSource`, shown under the Event's details (6.2, 6.19).
export function describeToolName(tool: ToolRef | null): string {
  return tool === null ? 'no tool name recorded' : tool.name;
}

// Where a tool name came from. `acp-title` is named because an ACP title is not a tool id.
export function describeNameSource(tool: ToolRef | null): string {
  return tool === null ? 'none, the record has no tool name' : tool.nameSource;
}

function toolName(tool: ToolRef | null): string {
  return tool === null ? 'a tool with no recorded name' : tool.name;
}

// A cancelled outcome is stored with actor `policy` by Core, but nobody answered it and no rule decided it. Show that.
export function isCancelledOutcome(event: Event): boolean {
  return event.kind === 'permission_outcome' && event.data.decision === 'cancelled';
}

export function actorWordOf(event: Event): string {
  return isCancelledOutcome(event) ? 'nobody' : ACTOR_WORD[event.actor];
}

export function actorLetterOf(event: Event): string {
  return isCancelledOutcome(event) ? '–' : ACTOR_LETTER[event.actor];
}

function actorWord(event: Event): string {
  return actorWordOf(event);
}

// One plain-words sentence that uses only fields of the event (6.1).
export function explainEvent(event: Event): string {
  const who = actorWord(event);
  switch (event.kind) {
    case 'prompt':
      return `The ${who} sent a prompt.`;
    case 'message':
      return event.data.channel === 'reasoning'
        ? `The ${who} recorded reasoning${event.data.partial ? ' (a fragment)' : ''}.`
        : `The ${who} said something${event.data.partial ? ' (a fragment)' : ''}.`;
    case 'tool_call':
      return `The ${who} called ${toolName(event.data.tool)}.`;
    case 'tool_result': {
      const ok = event.data.success === null ? 'with no success flag recorded' : event.data.success ? 'successfully' : 'with a failure';
      return `${toolName(event.data.tool)} returned ${ok}.`;
    }
    case 'permission_request': {
      const what = event.data.tool ? ` to run ${event.data.tool.name}` : '';
      return `Kiro asked for permission${what}${event.data.resolved ? '' : '. No answer was recorded'}.`;
    }
    case 'permission_outcome': {
      const d = event.data.decision;
      if (d === 'cancelled') return 'A permission request was cancelled: nobody could answer it.';
      return d === 'unknown' ? 'A permission request got an answer that the log does not classify.' : `A permission request was answered: ${d}.`;
    }
    case 'hook_run':
      return `Hook fired: ${event.data.hookName ?? 'no recorded name'}.`;
    case 'usage':
      return `Kiro recorded ${event.data.category} usage.`;
    case 'turn_boundary':
      return `The log marks ${event.data.boundary.replace(/_/g, ' ')}.`;
    case 'unrecognized':
      return `The log has a record of type ${event.data.recordType} that Autopsy does not interpret.`;
    default: {
      const unreachable: never = event;
      return unreachable;
    }
  }
}

export interface DescribeItemOptions {
  // 1-based position among the markers, and the number of events.
  readonly position: number;
  readonly total: number;
  // Number of merged events, when the item merges more than one.
  readonly mergedCount?: number;
  // Number of issue entries placed straight after this marker.
  readonly issueCount?: number;
}

// The accessible name of a marker: "Event 12 of 340, tool call by agent, read_file".
export function describeItem(event: Event, options: DescribeItemOptions): string {
  const parts = [`Event ${options.position} of ${options.total}`, `${KIND_WORDS[event.kind]} by ${actorWord(event)}`];
  if (event.kind === 'tool_call' || event.kind === 'tool_result') {
    if (event.data.tool) parts.push(event.data.tool.name);
  } else if (event.kind === 'permission_request') {
    if (event.data.tool) parts.push(event.data.tool.name);
    if (!event.data.resolved) parts.push('no answer recorded');
  }
  if (options.mergedCount !== undefined && options.mergedCount > 1) parts.push(`merged ${options.mergedCount} events`);
  if (options.issueCount !== undefined && options.issueCount > 0) {
    parts.push(`followed by ${options.issueCount} issue ${options.issueCount === 1 ? 'entry' : 'entries'}`);
  }
  return parts.join(', ');
}

// The Source pointer as the drawer and issue rows show it (6.4). It names the unit: a 1-based line for Session JSONL,
// a 0-based stream index for an ACP stream. One helper serves the drawer, the Issues list and the tests.
export function describeSource(source: SourcePointer): string {
  return source.unit === 'line'
    ? `${source.label}, line ${source.position}`
    : `${source.label}, stream index ${source.position} (0-based)`;
}

// The visible text of a marker (4.2, 4.5, 4.7), part by part so the component and the tests read the same values.
export interface MarkerText {
  readonly order: string; // `#12`
  readonly merged: string | null; // `×17` when the item merges more than one Event
  readonly kind: string;
  readonly actorLetter: string;
  readonly actorWord: string;
  readonly open: boolean; // an unresolved permission request shows `open`
}

// `first` is the first Event of the display item and `eventCount` the number of Events the item holds.
export function describeMarker(first: Event, eventCount: number): MarkerText {
  return {
    order: `#${first.order}`,
    merged: eventCount > 1 ? `×${eventCount}` : null,
    kind: kindLabelOf(first),
    actorLetter: actorLetterOf(first),
    actorWord: actorWordOf(first),
    open: first.kind === 'permission_request' && !first.data.resolved,
  };
}

// The same parts as one line of text: "#12 ×17 say A open".
export function markerText(first: Event, eventCount: number): string {
  const m = describeMarker(first, eventCount);
  return [m.order, m.merged, m.kind, m.actorLetter, m.open ? 'open' : null].filter((x): x is string => x !== null).join(' ');
}
