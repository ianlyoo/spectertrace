// Request extraction (design 7.6; requirements 5.17, 5.18, 8.1, 8.5, 8.8).
//
// A recorded log holds tool calls. To test a rule against them, each call becomes a `Request`: the capability it falls
// under, and the path (or command) it touches. The mapping from a tool to a capability is the tool table, which is
// recorded Kiro behaviour (decision P4) and so is a profile field: until it is filled, no call can be turned into a
// request, and the row says so instead of guessing.
//
// Extraction reads tool calls only. It never reads a permission outcome (8.8), because a recorded outcome is the thing
// a rule is being compared with, not an input to it. The one thing it takes from a permission request is the workspace
// root, which is a fact about the run.

import type { Event, ToolRef } from '../contract/event.js';
import type { JsonObject } from '../contract/json.js';
import type { SourcePointer } from '../contract/source.js';
import type { CannotAssessCode, Request } from './evaluate.js';
import { PENDING, pendingReason } from './profile.js';
import type { Field } from './profile.js';
import type { ToolRow } from './tools.js';

export interface RequestRow {
  // The first tool_call Event of the call, where it starts.
  readonly eventOrder: number;
  readonly source: SourcePointer;
  readonly toolCallId: string | null;
  readonly tool: ToolRef | null;
  // The id of the declared row that built the Request (design 5.10), or null.
  readonly declaredRow: string | null;
  readonly result: { readonly ok: true; readonly request: Request } | { readonly ok: false; readonly code: CannotAssessCode; readonly reason: string };
}

export interface ExtractOptions {
  // Overrides the root of the log. `null` says that there is none to use.
  readonly workspaceRoot?: string | null;
  // Rows that an adapter declares. Tried after the recorded table, so a recorded row always wins. Default none.
  readonly declared?: readonly ToolRow[];
}

// The one workspace root that every consent block of the log agrees on, or null when none names one or they differ (a
// log that mixes runs). An empty text names nothing.
export function workspaceRootOf(events: readonly Event[]): string | null {
  const roots = new Set<string>();
  for (const e of events) {
    if (e.kind !== 'permission_request') continue;
    const root = e.data.trigger?.workspaceRoot;
    if (typeof root === 'string' && root !== '') roots.add(root);
  }
  if (roots.size !== 1) return null;
  return [...roots][0] as string;
}

type CallEvent = Extract<Event, { kind: 'tool_call' }>;

// The tool calls, grouped by id in order of first appearance. A call with no id is a group of its own.
function groupCalls(events: readonly Event[]): CallEvent[][] {
  const groups: CallEvent[][] = [];
  const byId = new Map<string, CallEvent[]>();
  for (const e of events) {
    if (e.kind !== 'tool_call') continue;
    const id = e.data.toolCallId;
    if (id === null) {
      groups.push([e]);
      continue;
    }
    const known = byId.get(id);
    if (known === undefined) {
      const group = [e];
      byId.set(id, group);
      groups.push(group);
    } else known.push(e);
  }
  return groups;
}

const nonEmpty = (a: JsonObject | null): a is JsonObject => a !== null && Object.keys(a).length > 0;

function lookup(table: readonly ToolRow[], tool: ToolRef): ToolRow | undefined {
  return table.find((row) => row.nameSource === tool.nameSource && row.toolName === tool.name);
}

export function extractRequests(events: readonly Event[], tools: Field<readonly ToolRow[]>, options: ExtractOptions = {}): RequestRow[] {
  const root = options.workspaceRoot !== undefined ? options.workspaceRoot : workspaceRootOf(events);
  return groupCalls(events).map((group): RequestRow => {
    const first = group[0] as CallEvent;
    // The name is on the start record (an ACP progress record carries none); the arguments are on the last record that has some.
    const named = group.find((e) => e.data.tool !== null);
    const tool = named === undefined ? null : (named.data.tool as ToolRef);
    const withArgs = [...group].reverse().find((e) => nonEmpty(e.data.args));
    const args = withArgs === undefined ? null : (withArgs.data.args as JsonObject);
    let declaredRow: string | null = null;
    const row = (result: RequestRow['result']): RequestRow => ({ eventOrder: first.order, source: first.source, toolCallId: first.data.toolCallId, tool, declaredRow, result });
    const no = (code: CannotAssessCode, reason: string): RequestRow => row({ ok: false, code, reason });

    if (tools === PENDING) return no('conformance-pending', pendingReason(['tools']));
    if (tool === null) return no('unknown-tool', 'the tool call records no tool name, so it cannot be looked up in the tool table');
    const recorded = lookup(tools.value, tool);
    const entry = recorded ?? lookup(options.declared ?? [], tool);
    if (recorded === undefined && entry !== undefined && entry.declared === true) declaredRow = entry.id;
    if (entry === undefined) return no('unknown-tool', `the tool "${tool.name}" (${tool.nameSource}) is not in the tool table`);
    if (entry.argument === null && entry.pathless === true) {
      return row({ ok: true, request: { capability: entry.capability, path: null, command: null, workspaceRoot: root, origin: { toolName: tool.name, toolCallId: first.data.toolCallId, eventOrder: first.order } } });
    }
    if (entry.argument === null) return no('missing-argument', `the tool table records no argument key for the tool "${tool.name}" (${tool.nameSource})`);
    const key = entry.argument.key;
    const value = args !== null && Object.hasOwn(args, key) ? args[key] : undefined;
    if (value === undefined) return no('missing-argument', `the tool call has no argument "${key}"`);
    if (typeof value !== 'string' || value === '') return no('missing-argument', `the argument "${key}" of the tool call is not a non-empty text`);
    const request: Request = {
      capability: entry.capability,
      path: entry.argument.kind === 'path' ? value : null,
      command: entry.argument.kind === 'command' ? value : null,
      workspaceRoot: root,
      origin: { toolName: tool.name, toolCallId: first.data.toolCallId, eventOrder: first.order },
    };
    return row({ ok: true, request });
  });
}

