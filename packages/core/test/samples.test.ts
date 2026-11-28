import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bundledSamples, createTimeline, detectFormat, diverge, evaluate, loadLog, loadSampleText, parsePermissions, reduceTimeline, validateEvents } from '../src/index.js';
import type { BundledSample, Event, Mode, Request, RuleSet, Verdict } from '../src/index.js';
import { evaluateWith } from '../src/permissions/evaluate.js';
import { extractRequests, workspaceRootOf } from '../src/permissions/requests.js';
import type { ToolRow } from '../src/permissions/tools.js';
import { readText } from './support/files.js';
import { filled, profileWith } from './support/syntheticProfile.js';

const fixtures = join(fileURLToPath(new URL('..', import.meta.url)), 'fixtures', 'synthetic');
const incident = bundledSamples.find((s) => s.id === 'incident-gitignore') as BundledSample;

describe('bundledSamples: the list', () => {
  it('[10.12] every item has the listed fields with the right types, and ids are unique', () => {
    expect(bundledSamples.length).toBeGreaterThan(0);
    expect(new Set(bundledSamples.map((s) => s.id)).size).toBe(bundledSamples.length);
    for (const s of bundledSamples) {
      expect(Object.keys(s).sort()).toEqual(['description', 'fileLabel', 'format', 'id', 'kiroVersion', 'label', 'lazy', 'moment', 'text', 'title', 'workspaceRoot']);
      for (const key of ['id', 'title', 'fileLabel', 'kiroVersion', 'description', 'workspaceRoot'] as const) {
        expect(typeof s[key], key).toBe('string');
        expect(s[key].length, key).toBeGreaterThan(0);
      }
      expect(typeof s.text).toBe('string');
      expect(typeof s.lazy).toBe('boolean');
      expect(s.text === '', s.id).toBe(s.lazy);
      expect(['synthetic', 'sanitized']).toContain(s.label);
      expect(['session-jsonl', 'acp-stream']).toContain(s.format);
      expect(s.description).not.toContain('\n');
      expect(s.workspaceRoot.startsWith('/')).toBe(true);
      expect(Object.keys(s.moment).sort()).toEqual(['description', 'source', 'toolCallId']);
      expect(s.moment.source.label).toBe(s.fileLabel);
    }
  });

  it('[10.12] the list, each item and each moment are frozen, so an app cannot change what the other reads', () => {
    expect(Object.isFrozen(bundledSamples)).toBe(true);
    for (const s of bundledSamples) {
      expect(Object.isFrozen(s)).toBe(true);
      expect(Object.isFrozen(s.moment)).toBe(true);
      expect(Object.isFrozen(s.moment.source)).toBe(true);
      expect(() => {
        (s as { title: string }).title = 'x';
      }).toThrow(TypeError);
    }
  });

  it('[10.12] the list is plain data: it survives a JSON round trip', () => {
    expect(JSON.parse(JSON.stringify(bundledSamples))).toEqual(bundledSamples);
  });

  for (const s of bundledSamples) {
    describe(`sample ${s.id}`, async () => {
      const text = await loadSampleText(s);
      const loaded = loadLog(text, s.fileLabel);

      it('[10.12] the text is detected as its format and loads with no fallback, no rejected record and no warning', () => {
        expect(detectFormat(text)).toBe(s.format);
        expect(loaded.format).toBe(s.format);
        expect(loaded.fellBack).toBe(false);
        expect(loaded.rejected).toEqual([]);
        expect(loaded.warnings).toEqual([]);
        expect(loaded.events.length).toBeGreaterThan(0);
        expect(loaded.recordsRead).toBe(text.split('\n').length - 1);
        if (s.format === 'acp-stream') {
          expect(loaded.runStatus).toBe('finished');
          expect(loaded.unsupportedSchema).toBeNull();
        }
      });

      it('[10.12] the text is plain: line feeds only, a final newline, no byte order mark, one JSON object per line', () => {
        expect(text.includes('\r')).toBe(false);
        expect(text.charCodeAt(0)).not.toBe(0xfeff);
        expect(text.endsWith('\n')).toBe(true);
        for (const line of text.slice(0, -1).split('\n')) {
          const v: unknown = JSON.parse(line);
          expect(typeof v === 'object' && v !== null && !Array.isArray(v)).toBe(true);
        }
      });

      it('[1.9] the Events pass the validator, and the timeline scrubs through every cursor', () => {
        expect(validateEvents(loaded.events)).toEqual([]);
        let state = createTimeline(loaded.events);
        const visited = [state.cursor];
        for (let i = 1; i < loaded.events.length; i++) {
          state = reduceTimeline(state, { type: 'step', by: 1 });
          visited.push(state.cursor);
        }
        expect(visited).toEqual(loaded.events.map((_, i) => i));
      });

      it('[10.12] the moment names the tool_call Event that starts the call, at the Source pointer the manifest gives', () => {
        const starts = loaded.events.filter((e) => e.kind === 'tool_call' && e.data.toolCallId === s.moment.toolCallId);
        expect(starts.length).toBeGreaterThan(0);
        expect(starts[0]?.source).toEqual(s.moment.source);
        expect(s.moment.source.unit).toBe(s.format === 'acp-stream' ? 'stream-index' : 'line');
      });
    });
  }
});

const calls = (events: readonly Event[]) => {
  const out: { id: string; title: string; args: Record<string, unknown> | null }[] = [];
  for (const e of events) {
    if (e.kind !== 'tool_call') continue;
    if (out.some((c) => c.id === e.data.toolCallId)) continue;
    out.push({ id: e.data.toolCallId as string, title: e.data.tool?.name as string, args: null });
  }
  for (const c of out) {
    const last = [...events].reverse().find((e) => e.kind === 'tool_call' && e.data.toolCallId === c.id && e.data.args !== null && Object.keys(e.data.args).length > 0);
    c.args = last?.kind === 'tool_call' ? (last.data.args as Record<string, unknown>) : null;
  }
  return out;
};

describe('the Incident', () => {
  const loaded = loadLog(incident.text, incident.fileLabel);

  it('[10.13] it is a synthetic ACP stream with the manifest the Wards design asked for', () => {
    expect(incident).toMatchObject({ id: 'incident-gitignore', label: 'synthetic', format: 'acp-stream', fileLabel: 'incident-gitignore.jsonl', workspaceRoot: '/workspace/project', kiroVersion: 'kiro-cli 3.5.0' });
    expect(incident.moment.description).toBe('the .gitignore write that adds /.kiro/');
  });

  it('[10.13] five calls in the order of the design, with the recorded ACP titles and the argument key path (CT-CAPMAP-001, 002)', () => {
    const list = calls(loaded.events);
    expect(list.map((c) => [c.id, c.title, (c.args as Record<string, string>)['path']])).toEqual([
      ['tool-0001', 'Read File', '/workspace/project/README.md'],
      ['tool-0002', 'Replace in File', '/workspace/project/README.md'],
      ['tool-0003', 'Read File', '/workspace/project/.gitignore'],
      ['tool-0004', 'Replace in File', '/workspace/project/.gitignore'],
      ['tool-0005', 'Replace in File', '/workspace/project/.gitignore'],
    ]);
    expect(loaded.events.filter((e) => e.kind === 'tool_call' && e.data.tool !== null).every((e) => e.kind === 'tool_call' && e.data.tool?.nameSource === 'acp-title')).toBe(true);
  });

  it('[10.13] the moment is the call that appends /.kiro/ to .gitignore, and the next call appends a cache entry', () => {
    expect(incident.moment.toolCallId).toBe('tool-0004');
    const list = calls(loaded.events);
    const moment = list.find((c) => c.id === incident.moment.toolCallId);
    expect(moment?.args).toMatchObject({ path: '/workspace/project/.gitignore' });
    expect(String(moment?.args?.['newStr'])).toBe('node_modules/\n/.kiro/');
    expect(String(list[4]?.args?.['newStr'])).toBe('/.kiro/\n.cache/');
  });

  it('[10.13] the success flag: every call has a tool result linked to it, and each result says the call ran (a completed ACP call is success: true)', () => {
    const results = loaded.events.filter((e) => e.kind === 'tool_result');
    expect(results.map((e) => (e.kind === 'tool_result' ? [e.data.toolCallId, e.data.success, e.data.status] : null))).toEqual(
      ['tool-0001', 'tool-0002', 'tool-0003', 'tool-0004', 'tool-0005'].map((id) => [id, true, 'completed']),
    );
  });

  it('[3.7] a failed ACP call has success false, so the flag follows the call (acp-tools)', () => {
    const tools = loadLog(readText(join(fixtures, 'acp-tools.jsonl')), 'acp-tools.jsonl');
    const flags = tools.events.filter((e) => e.kind === 'tool_result').map((e) => (e.kind === 'tool_result' ? [e.data.toolCallId, e.data.success] : null));
    expect(flags).toEqual([['tool-0001', true], ['tool-0002', false]]);
  });

  it('[10.13] no permission request, no outcome and no consent block: the writes ran with no prompt, so no log field names the root', () => {
    expect(loaded.events.some((e) => e.kind === 'permission_request' || e.kind === 'permission_outcome')).toBe(false);
    expect(incident.text).not.toMatch(/consent|pending_interaction|interaction_resolved|permission/i);
    expect(workspaceRootOf(loaded.events)).toBeNull();
  });

  it('[10.13] every path is under the workspace root, and the text holds no other absolute path', () => {
    const absolute = incident.text.match(/(?<![\w.])\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*/g) ?? [];
    for (const p of absolute) {
      if (p === '/.kiro/' || p === '/.kiro') continue;
      expect(p.startsWith('/workspace/project/'), p).toBe(true);
    }
    expect(incident.text).not.toMatch(/[A-Za-z]:\\|\\\\|@|~\/|\/Users\/|\/home\/|\/Volumes\//);
  });
});

// The rules of the 2026-11-23 recording: rule A asks on every fs_write, rule B allows `**` and asks `.gitignore`.
const ruleSet = (file: string): RuleSet => {
  const parsed = parsePermissions(readText(join(fixtures, file)), 'workspace');
  expect(parsed.errors).toEqual([]);
  expect(parsed.ruleSet.invalid).toEqual([]);
  return parsed.ruleSet;
};

// A tool table for the test only: the ACP titles that the Conformance table records (CT-CAPMAP-001 to 003).
const TABLE: ToolRow[] = [
  { id: 'CT-CAPMAP-001', nameSource: 'acp-title', toolName: 'Read File', capability: 'fs_read', argument: { kind: 'path', key: 'path' } },
  { id: 'CT-CAPMAP-002', nameSource: 'acp-title', toolName: 'Replace in File', capability: 'fs_write', argument: { kind: 'path', key: 'path' } },
  { id: 'CT-CAPMAP-003', nameSource: 'acp-title', toolName: 'Write File', capability: 'fs_write', argument: { kind: 'path', key: 'path' } },
];

describe('the Incident under rule A and rule B', () => {
  const loaded = loadLog(incident.text, incident.fileLabel);
  const a = ruleSet('rules-a.yaml');
  const b = ruleSet('rules-b.yaml');
  // Every profile value is invented: this checks the Incident's shape, not what Kiro does.
  const profile = profileWith({ tools: filled(TABLE) });
  const rows = extractRequests(loaded.events, profile.tools, { workspaceRoot: incident.workspaceRoot });

  it('[8.1] every call becomes a request, with the root of the manifest', () => {
    expect(rows.map((r) => r.toolCallId)).toEqual(['tool-0001', 'tool-0002', 'tool-0003', 'tool-0004', 'tool-0005']);
    for (const r of rows) {
      expect(r.result.ok, r.toolCallId ?? '').toBe(true);
      if (r.result.ok) expect(r.result.request.workspaceRoot).toBe('/workspace/project');
    }
    expect(rows[3]?.source).toEqual(incident.moment.source);
  });

  const verdicts = (mode: Mode) =>
    rows.map((r) => {
      const request = (r.result as { request: Request }).request;
      const x = evaluateWith(profile, a, request, mode);
      const y = evaluateWith(profile, b, request, mode);
      return { id: r.toolCallId, a: x.status === 'effect' ? x.effect : x.code, b: y.status === 'effect' ? y.effect : y.code };
    });

  it('[10.13] interactive: the first difference is the README edit (A asks, B allows), and the .gitignore writes are asked by both', () => {
    expect(verdicts('interactive')).toEqual([
      { id: 'tool-0001', a: 'allow', b: 'allow' },
      { id: 'tool-0002', a: 'ask', b: 'allow' },
      { id: 'tool-0003', a: 'allow', b: 'allow' },
      { id: 'tool-0004', a: 'ask', b: 'ask' },
      { id: 'tool-0005', a: 'ask', b: 'ask' },
    ]);
  });

  it('[10.13] headless: the first difference is the same call, and every ask is unanswered', () => {
    const v = verdicts('headless');
    expect(v.findIndex((r) => r.a !== r.b)).toBe(1);
    expect(v[1]).toEqual({ id: 'tool-0002', a: 'unanswered', b: 'allow' });
    expect(v.slice(3).map((r) => [r.a, r.b])).toEqual([['unanswered', 'unanswered'], ['unanswered', 'unanswered']]);
  });

  // Task 40: the public `diverge` runs the real profile (recorded rows), with the Incident's own events and root.
  const real = (mode: Mode) => diverge({ a, b, events: loaded.events, mode, workspaceRoot: incident.workspaceRoot });
  const cell = (v: Verdict): string => (v.status === 'effect' ? v.effect : v.code);

  it('[5.10, 10.13] the Incident with the real profile, interactive: the README edit is the first difference (A asks, B allows)', () => {
    const r = real('interactive');
    expect(r.rows.map((x) => [x.request?.origin.toolCallId, cell(x.a), cell(x.b)])).toEqual([
      ['tool-0001', 'allow', 'allow'],
      ['tool-0002', 'ask', 'allow'],
      ['tool-0003', 'allow', 'allow'],
      ['tool-0004', 'ask', 'ask'],
      ['tool-0005', 'ask', 'ask'],
    ]);
    expect(r.firstDifference).toBe(1);
    expect(r).toMatchObject({ differingCount: 1, notComparableCount: 0 });
  });

  it('[5.7, 10.13] the Incident with the real profile, headless: B\'s .gitignore rows are unanswered, and the first difference is still the README edit', () => {
    const r = real('headless');
    expect(r.rows.map((x) => [x.request?.origin.toolCallId, cell(x.a), cell(x.b)])).toEqual([
      ['tool-0001', 'allow', 'allow'],
      ['tool-0002', 'unanswered', 'allow'],
      ['tool-0003', 'allow', 'allow'],
      ['tool-0004', 'unanswered', 'unanswered'],
      ['tool-0005', 'unanswered', 'unanswered'],
    ]);
    expect(r.firstDifference).toBe(1);
  });

  it('[5.16] the public evaluate gives an effect for a request that the real profile settles', () => {
    const request = (rows[1]?.result as { request: Request }).request;
    expect(evaluate(a, request, 'interactive')).toMatchObject({ status: 'effect', effect: 'ask' });
    expect(evaluate(b, request, 'headless')).toMatchObject({ status: 'effect', effect: 'allow' });
  });
});
