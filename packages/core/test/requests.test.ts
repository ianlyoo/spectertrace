import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { Event, PermissionTrigger } from '../src/index.js';
import { PENDING } from '../src/permissions/profile.js';
import { extractRequests, workspaceRootOf } from '../src/permissions/requests.js';
import type { RequestRow } from '../src/permissions/requests.js';
import type { ToolRow } from '../src/permissions/tools.js';
import { arbEventLog } from './support/arbitraries.js';
import { outcomeEv, requestEv, toolCallEv, toolResultEv, messageEv } from './support/builders.js';
import { filled } from './support/syntheticProfile.js';

// This table is invented to test extraction. It is NOT Kiro's tool table (decision P4 is pending).
const TABLE: ToolRow[] = [
  { id: 'SYN-T1', nameSource: 'ide-tool-name', toolName: 'read_file', capability: 'fs_read', argument: { kind: 'path', key: 'path' } },
  { id: 'SYN-T2', nameSource: 'ide-tool-name', toolName: 'write_file', capability: 'fs_write', argument: { kind: 'path', key: 'path' } },
  { id: 'SYN-T3', nameSource: 'acp-title', toolName: 'Write to File', capability: 'fs_write', argument: { kind: 'path', key: 'filePath' } },
  { id: 'SYN-T4', nameSource: 'ide-tool-name', toolName: 'run_command', capability: 'shell', argument: { kind: 'command', key: 'command' } },
  { id: 'SYN-T5', nameSource: 'ide-tool-name', toolName: 'list_files', capability: 'fs_read', argument: null },
  { id: 'SYN-T6', nameSource: 'ide-tool-name', toolName: 'constructor', capability: 'fs_read', argument: { kind: 'path', key: 'constructor' } },
];
const tools = filled(TABLE);

const read = (name: string, nameSource: 'ide-tool-name' | 'acp-title' = 'ide-tool-name') => ({ name, nameSource });
const trig = (workspaceRoot: string | null): PermissionTrigger => ({ capability: null, resource: null, askType: null, scope: null, source: null, matchedRule: null, workspaceRoot });

function okRequest(row: RequestRow) {
  if (!row.result.ok) throw new Error(`expected a request, got ${row.result.code}: ${row.result.reason}`);
  return row.result.request;
}
function failed(row: RequestRow) {
  if (row.result.ok) throw new Error('expected a failure');
  return row.result;
}

describe('extractRequests: the tool table', () => {
  it('[5.17] a call becomes a request with the capability and the path of its table row', () => {
    const rows = extractRequests([toolCallEv(0, { tool: read('read_file'), args: { path: 'a/b.txt' } }), toolCallEv(1, { tool: read('write_file'), args: { path: 'c.txt', content: 'x' } })], tools, { workspaceRoot: '/workspace/project' });
    expect(rows.map(okRequest)).toEqual([
      { capability: 'fs_read', path: 'a/b.txt', command: null, workspaceRoot: '/workspace/project', origin: { toolName: 'read_file', toolCallId: 'call-0', eventOrder: 0 } },
      { capability: 'fs_write', path: 'c.txt', command: null, workspaceRoot: '/workspace/project', origin: { toolName: 'write_file', toolCallId: 'call-1', eventOrder: 1 } },
    ]);
  });

  it('[5.17] a command argument fills `command` and leaves `path` null', () => {
    const [row] = extractRequests([toolCallEv(0, { tool: read('run_command'), args: { command: 'ls' } })], tools);
    expect(okRequest(row as RequestRow)).toMatchObject({ capability: 'shell', path: null, command: 'ls' });
  });

  it('[5.17] the table is looked up by name source and name together', () => {
    const [a] = extractRequests([toolCallEv(0, { tool: read('Write to File', 'acp-title'), args: { filePath: 'x' } })], tools);
    expect(okRequest(a as RequestRow).capability).toBe('fs_write');
    const [b] = extractRequests([toolCallEv(0, { tool: read('Write to File', 'ide-tool-name'), args: { filePath: 'x' } })], tools);
    expect(failed(b as RequestRow).code).toBe('unknown-tool');
    const [c] = extractRequests([toolCallEv(0, { tool: read('write_file', 'acp-title'), args: { path: 'x' } })], tools);
    expect(failed(c as RequestRow).code).toBe('unknown-tool');
  });

  it('[5.17] a tool that is not in the table is cannot-assess unknown-tool, and the reason names it', () => {
    const [row] = extractRequests([toolCallEv(0, { tool: read('teleport'), args: { path: 'a' } })], tools);
    const f = failed(row as RequestRow);
    expect(f.code).toBe('unknown-tool');
    expect(f.reason).toContain('"teleport"');
  });

  it('[5.17] a call with no tool name at all is unknown-tool', () => {
    const [row] = extractRequests([toolCallEv(0, { tool: null, args: { path: 'a' } })], tools);
    const f = failed(row as RequestRow);
    expect(f.code).toBe('unknown-tool');
    expect(f.reason).toMatch(/no tool name/);
  });

  it('[5.10] a pending table is conformance-pending for every call, named P4, and never unknown-tool', () => {
    const events = [toolCallEv(0, { tool: read('read_file') }), toolCallEv(1, { tool: read('teleport') }), toolCallEv(2, { tool: null })];
    const rows = extractRequests(events, PENDING);
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      const f = failed(row);
      expect(f.code).toBe('conformance-pending');
      expect(f.reason).toContain('decision P4');
    }
  });

  it('[5.17] a name that is an inherited object key is looked up as a name, not read from the prototype', () => {
    const [row] = extractRequests([toolCallEv(0, { tool: read('toString'), args: { path: 'a' } })], tools);
    expect(failed(row as RequestRow).code).toBe('unknown-tool');
  });
});

describe('extractRequests: the argument', () => {
  it('[8.5] a call that lacks the path key is missing-argument, naming the key', () => {
    const [row] = extractRequests([toolCallEv(0, { tool: read('read_file'), args: { file: 'a' } })], tools);
    const f = failed(row as RequestRow);
    expect(f.code).toBe('missing-argument');
    expect(f.reason).toContain('"path"');
  });

  it('[8.5] a call with no arguments at all is missing-argument, also when the arguments are an empty object', () => {
    for (const args of [null, {}]) {
      const [row] = extractRequests([toolCallEv(0, { tool: read('read_file'), args })], tools);
      expect(failed(row as RequestRow).code).toBe('missing-argument');
    }
  });

  it('[8.5] an argument that is not a non-empty text is missing-argument', () => {
    for (const value of [5, null, true, ['a'], { a: 1 }, '']) {
      const [row] = extractRequests([toolCallEv(0, { tool: read('read_file'), args: { path: value } as never })], tools);
      const f = failed(row as RequestRow);
      expect(f.code, JSON.stringify(value)).toBe('missing-argument');
      expect(f.reason).toMatch(/non-empty text/);
    }
  });

  it('[8.5] a table row with no argument key is missing-argument, with the reason that the table records none', () => {
    const [row] = extractRequests([toolCallEv(0, { tool: read('list_files'), args: { path: 'a' } })], tools);
    const f = failed(row as RequestRow);
    expect(f.code).toBe('missing-argument');
    expect(f.reason).toMatch(/records no argument key/);
  });

  it('[8.5] only an own property of the arguments is read', () => {
    const [row] = extractRequests([toolCallEv(0, { tool: read('constructor'), args: { other: 'x' } })], tools);
    const f = failed(row as RequestRow);
    expect(f.code).toBe('missing-argument');
    expect(f.reason).toBe('the tool call has no argument "constructor"');
  });
});

describe('extractRequests: calls that arrive in several records (ACP)', () => {
  it('[7.6] the name is read from the start record and the arguments from the last record that has some', () => {
    const events = [
      toolCallEv(0, { toolCallId: 'c1', phase: 'start', tool: read('Write to File', 'acp-title'), args: { filePath: 'partial' } }),
      toolCallEv(1, { toolCallId: 'c1', phase: 'progress', tool: null, args: { filePath: 'full.txt', content: 'x' } }),
      toolCallEv(2, { toolCallId: 'c1', phase: 'progress', tool: null, args: null }),
      toolCallEv(3, { toolCallId: 'c1', phase: 'progress', tool: null, args: {} }),
    ];
    const rows = extractRequests(events, tools, { workspaceRoot: null });
    expect(rows).toHaveLength(1);
    expect(okRequest(rows[0] as RequestRow)).toMatchObject({ capability: 'fs_write', path: 'full.txt', origin: { toolName: 'Write to File', toolCallId: 'c1', eventOrder: 0 } });
    expect(rows[0]?.tool).toEqual({ name: 'Write to File', nameSource: 'acp-title' });
    expect(rows[0]?.eventOrder).toBe(0);
    expect(rows[0]?.source).toEqual(events[0]?.source);
  });

  it('[7.6] a start record with no arguments and a later one with the full ones works', () => {
    const events = [
      toolCallEv(0, { toolCallId: 'c1', tool: read('Write to File', 'acp-title'), args: null }),
      toolCallEv(1, { toolCallId: 'c1', tool: null, args: { filePath: 'x.txt' } }),
    ];
    expect(okRequest(extractRequests(events, tools)[0] as RequestRow).path).toBe('x.txt');
  });

  it('[7.6] a first record with no tool name does not hide the name that a later record has', () => {
    const events = [
      toolCallEv(0, { toolCallId: 'c1', phase: 'progress', tool: null, args: { path: 'a' } }),
      toolCallEv(1, { toolCallId: 'c1', phase: 'start', tool: read('read_file'), args: null }),
    ];
    const rows = extractRequests(events, tools);
    expect(rows[0]?.tool).toEqual({ name: 'read_file', nameSource: 'ide-tool-name' });
    expect(okRequest(rows[0] as RequestRow)).toMatchObject({ capability: 'fs_read', path: 'a', origin: { eventOrder: 0 } });
  });

  it('[7.6] the name is the first one recorded, even if a later record names another tool', () => {
    const events = [
      toolCallEv(0, { toolCallId: 'c1', tool: read('read_file'), args: { path: 'a' } }),
      toolCallEv(1, { toolCallId: 'c1', tool: read('write_file'), args: { path: 'b' } }),
    ];
    expect(okRequest(extractRequests(events, tools)[0] as RequestRow)).toMatchObject({ capability: 'fs_read', path: 'b' });
  });

  it('[8.1] rows are one for each call, in order of first appearance, with interleaved calls and calls with no id', () => {
    const events = [
      toolCallEv(0, { toolCallId: 'a', tool: read('read_file'), args: { path: '1' } }),
      messageEv(1),
      toolCallEv(2, { toolCallId: null, tool: read('read_file'), args: { path: '2' } }),
      toolCallEv(3, { toolCallId: 'b', tool: read('read_file'), args: { path: '3' } }),
      toolCallEv(4, { toolCallId: 'a', phase: 'progress', tool: null, args: { path: '1b' } }),
      toolCallEv(5, { toolCallId: null, tool: read('read_file'), args: { path: '4' } }),
      toolResultEv(6, { toolCallId: 'a' }),
    ];
    const rows = extractRequests(events, tools);
    expect(rows.map((r) => r.eventOrder)).toEqual([0, 2, 3, 5]);
    expect(rows.map((r) => okRequest(r).path)).toEqual(['1b', '2', '3', '4']);
    expect(rows.map((r) => r.toolCallId)).toEqual(['a', null, 'b', null]);
  });

  it('[8.1] a log with no tool call has no rows', () => {
    expect(extractRequests([messageEv(0), toolResultEv(1)], tools)).toEqual([]);
    expect(extractRequests([], PENDING)).toEqual([]);
  });
});

describe('workspaceRootOf and the root of a request (5.18)', () => {
  const withRoots = (...roots: (string | null)[]): Event[] => roots.map((root, i) => requestEv(i, { trigger: trig(root) }));

  it('[5.18] one agreed value, however often it is named', () => {
    expect(workspaceRootOf(withRoots('/workspace/project'))).toBe('/workspace/project');
    expect(workspaceRootOf(withRoots('/workspace/project', null, '/workspace/project'))).toBe('/workspace/project');
  });

  it('[5.18] several different values give null', () => {
    expect(workspaceRootOf(withRoots('/workspace/a', '/workspace/b'))).toBeNull();
    expect(workspaceRootOf(withRoots('/workspace/a', '/workspace/a/'))).toBeNull();
  });

  it('[5.18] none gives null: no requests, no trigger, a trigger with no root, an empty root', () => {
    expect(workspaceRootOf([])).toBeNull();
    expect(workspaceRootOf([requestEv(0, { trigger: null })])).toBeNull();
    expect(workspaceRootOf(withRoots(null, null))).toBeNull();
    expect(workspaceRootOf(withRoots(''))).toBeNull();
    expect(workspaceRootOf(withRoots('', '/workspace/project'))).toBe('/workspace/project');
  });

  it('[5.18] only permission requests name a root', () => {
    expect(workspaceRootOf([toolCallEv(0, { args: { workspaceRoot: '/workspace/x' } }), outcomeEv(1)])).toBeNull();
  });

  it('[5.18] a request carries the root of the log, the override when given, and null when the override is null', () => {
    const call = toolCallEv(1, { tool: read('read_file'), args: { path: 'a' } });
    const log = [requestEv(0, { trigger: trig('/workspace/project') }), call];
    expect(okRequest(extractRequests(log, tools)[0] as RequestRow).workspaceRoot).toBe('/workspace/project');
    expect(okRequest(extractRequests(log, tools, { workspaceRoot: '/other' })[0] as RequestRow).workspaceRoot).toBe('/other');
    expect(okRequest(extractRequests(log, tools, { workspaceRoot: null })[0] as RequestRow).workspaceRoot).toBeNull();
    expect(okRequest(extractRequests(log, tools, {})[0] as RequestRow).workspaceRoot).toBe('/workspace/project');
    const mixed = [requestEv(0, { trigger: trig('/a') }), requestEv(1, { trigger: trig('/b') }), call];
    expect(okRequest(extractRequests(mixed, tools)[0] as RequestRow).workspaceRoot).toBeNull();
  });
});

describe('extractRequests ignores outcomes (8.8)', () => {
  const calls = [toolCallEv(1, { tool: read('write_file'), args: { path: 'a' } }), toolCallEv(3, { tool: read('read_file'), args: { path: 'b' } })];
  const gated = (decision: 'accept' | 'reject') => [
    requestEv(0, { trigger: trig('/workspace/project') }),
    calls[0] as Event,
    outcomeEv(2, { decision, decider: decision === 'accept' ? 'user' : 'policy' }),
    calls[1] as Event,
  ];

  it('[8.8] accept, reject and no outcome at all give the same rows', () => {
    const accepted = extractRequests(gated('accept'), tools);
    expect(extractRequests(gated('reject'), tools)).toEqual(accepted);
    expect(extractRequests(gated('accept').filter((e) => e.kind !== 'permission_outcome'), tools)).toEqual(accepted);
  });

  it('[8.8] what the consent block says (capability, resource, matched rule) is not used to build a request', () => {
    const loud: PermissionTrigger = { ...trig('/workspace/project'), capability: 'fs_read', resource: 'secret.txt', askType: 'explicit', matchedRule: { effect: 'deny' } };
    const a = extractRequests([requestEv(0, { trigger: loud }), calls[0] as Event], tools);
    const b = extractRequests([requestEv(0, { trigger: trig('/workspace/project') }), calls[0] as Event], tools);
    expect(a).toEqual(b);
    expect(okRequest(a[0] as RequestRow)).toMatchObject({ capability: 'fs_write', path: 'a' });
  });
});

describe('extractRequests: properties', () => {
  const groupsOf = (log: readonly Event[]): number => {
    const ids = new Set<string>();
    let alone = 0;
    for (const e of log) {
      if (e.kind !== 'tool_call') continue;
      if (e.data.toolCallId === null) alone++;
      else ids.add(e.data.toolCallId);
    }
    return ids.size + alone;
  };

  it('[8.1] for any log, one row for each tool call group, in order of first appearance, and never a throw', () => {
    fc.assert(
      fc.property(arbEventLog(), fc.constantFrom<'pending' | 'table'>('pending', 'table'), (log, which) => {
        const rows = extractRequests(log, which === 'pending' ? PENDING : tools);
        expect(rows).toHaveLength(groupsOf(log));
        const orders = rows.map((r) => r.eventOrder);
        expect(orders).toEqual([...orders].sort((a, b) => a - b));
        expect(new Set(orders).size).toBe(orders.length);
        const callOrders = new Set(log.filter((e) => e.kind === 'tool_call').map((e) => e.order));
        for (const r of rows) {
          expect(callOrders.has(r.eventOrder)).toBe(true);
          if (which === 'pending') expect(r.result.ok === false && r.result.code === 'conformance-pending').toBe(true);
          if (r.result.ok) expect(r.result.request.origin.eventOrder).toBe(r.eventOrder);
        }
      }),
    );
  });

  it('[8.8] for any log, removing the outcomes changes no row', () => {
    fc.assert(
      fc.property(arbEventLog(), (log) => {
        expect(extractRequests(log.filter((e) => e.kind !== 'permission_outcome'), tools)).toEqual(extractRequests(log, tools));
      }),
    );
  });

  it('[5.18] for any log, every request carries the root of the log', () => {
    fc.assert(
      fc.property(arbEventLog(), (log) => {
        const root = workspaceRootOf(log);
        for (const r of extractRequests(log, tools)) if (r.result.ok) expect(r.result.request.workspaceRoot).toBe(root);
      }),
    );
  });
});
