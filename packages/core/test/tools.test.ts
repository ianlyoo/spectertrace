import { describe, expect, it } from 'vitest';
import { evaluateWith } from '../src/permissions/evaluate.js';
import { RECORDED_PROFILE } from '../src/permissions/recorded.js';
import { extractRequests } from '../src/permissions/requests.js';
import type { RequestRow } from '../src/permissions/requests.js';
import type { ToolRow } from '../src/permissions/tools.js';
import { toolCallEv } from './support/builders.js';
import { cite, loadTable } from './support/conformance.js';
import type { CapMapRow } from './support/conformance.js';
import { citationProblems } from './support/replay.js';

// The tool table (P4, task 38), one test for each row.
const table = loadTable();
const capRows = table.rows.filter((r): r is CapMapRow => r.area === 'CAPMAP');
const tools = RECORDED_PROFILE.tools;
if (typeof tools !== 'object') throw new Error('the profile has no tool table');
const entries: readonly ToolRow[] = tools.value;
const find = (nameSource: string, toolName: string): ToolRow | undefined => entries.find((e) => e.nameSource === nameSource && e.toolName === toolName);
const rowsOf = (nameSource: string, toolName: string): CapMapRow[] => capRows.filter((r) => r.nameSource === nameSource && r.toolName === toolName);
const one = (rows: RequestRow[]): RequestRow['result'] => (rows[0] as RequestRow).result;
const call = (nameSource: 'ide-tool-name' | 'ide-tool-id' | 'acp-title', name: string, args: Record<string, string>) =>
  extractRequests([toolCallEv(0, { tool: { name, nameSource }, args })], tools, { workspaceRoot: '/workspace/project' });

describe('the recorded tool table', () => {
  it('[5.17] the profile cites rows that exist with the versions that they have, and cites every CAPMAP row', () => {
    expect(citationProblems(RECORDED_PROFILE, table)).toEqual([]);
    expect(tools.rows).toEqual(capRows.map((r) => r.id));
  });

  for (const r of capRows) {
    it(`${cite(r.id)} [5.17] ${r.nameSource} "${r.toolName}" is ${r.capability}${r.argumentKey === null ? ', with no recorded argument key' : `, with the path in "${r.argumentKey}"`}`, () => {
      const e = find(r.nameSource, r.toolName);
      expect(e, 'a table entry').toBeDefined();
      expect(e?.capability).toBe(r.capability);
      expect(tools.rows).toContain(r.id);
      // The entry carries the key that any row for this tool gives (010 has none, 015 gives it).
      const key = rowsOf(r.nameSource, r.toolName).map((x) => x.argumentKey).find((k) => k !== null) ?? null;
      if (key !== null) expect(e?.argument).toEqual({ kind: 'path', key });
      else expect(e?.argument).toBeNull();
    });
  }

  it('[5.17] rows that name the same tool agree on the capability, and the entry has the key that a row gives', () => {
    for (const e of entries) {
      const same = rowsOf(e.nameSource, e.toolName);
      expect(new Set(same.map((r) => r.capability)).size, e.toolName).toBe(1);
      const keys = same.map((r) => r.argumentKey).filter((k) => k !== null);
      expect(new Set(keys).size, e.toolName).toBeLessThanOrEqual(1);
      expect(e.argument?.key ?? null, e.toolName).toBe(keys[0] ?? null);
      expect(same.map((r) => r.id), e.toolName).toContain(e.id);
    }
    expect(entries.length).toBe(new Set(capRows.map((r) => `${r.nameSource}\u0000${r.toolName}`)).size);
  });

  it('[5.17] a call to a tool with a path key becomes a request', () => {
    expect(one(call('acp-title', 'Write File', { path: 'a.txt', text: 'x' }))).toMatchObject({ ok: true, request: { capability: 'fs_write', path: 'a.txt' } });
    expect(one(call('ide-tool-name', 'str_replace', { path: 'b.txt' }))).toMatchObject({ ok: true, request: { capability: 'fs_write', path: 'b.txt' } });
  });

  it('[5.17] a tool whose argument key is not recorded (the IDE read_file) is missing-argument, not a guess', () => {
    expect(one(call('ide-tool-name', 'read_file', { path: 'a.txt' }))).toMatchObject({ ok: false, code: 'missing-argument' });
  });

  it('[5.17] a tool whose capability is not modelled gives a request with no path, and the evaluator says why', () => {
    const shell = one(call('ide-tool-id', 'run_command', { command: 'ls' }));
    expect(shell).toMatchObject({ ok: true, request: { capability: 'shell', path: null, command: null } });
    const code = one(call('acp-title', 'Code Intelligence', {}));
    expect(code).toMatchObject({ ok: true, request: { capability: 'fs_read', path: null } });
    const web = one(call('ide-tool-name', 'web_fetch', { url: 'x' }));
    if (!shell.ok || !web.ok || !code.ok) throw new Error('expected requests');
    const empty = { rules: [], invalid: [], unmodelled: [] };
    expect(evaluateWith(RECORDED_PROFILE, empty, shell.request, 'headless')).toMatchObject({ status: 'cannot-assess', code: 'shell-deferred' });
    expect(evaluateWith(RECORDED_PROFILE, empty, web.request, 'headless')).toMatchObject({ status: 'cannot-assess', code: 'unsupported-capability' });
    expect(evaluateWith(RECORDED_PROFILE, empty, code.request, 'headless')).toMatchObject({ status: 'cannot-assess', code: 'no-path' });
  });

  it('[5.17] a tool name that is not in the table, and each unverified tool, is unknown-tool with the name in the reason', () => {
    for (const [src, name] of [['ide-tool-name', 'something_new'], ...table.unverified.map((u) => [u.nameSource, u.toolName])] as const) {
      const r = one(call(src as 'ide-tool-name', name, { path: 'a.txt' }));
      expect(r, name).toMatchObject({ ok: false, code: 'unknown-tool' });
      if (!r.ok) expect(r.reason).toContain(name);
    }
  });
});
