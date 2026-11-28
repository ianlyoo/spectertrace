import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bundledSamples, createTimeline, detectFormat, loadLog, loadSampleText, reduceTimeline, sanitize, validateEvents } from '../src/index.js';
import type { BundledSample } from '../src/index.js';
import { TEXT as MODULE_TEXT } from '../src/samples/real/real-t45-approval-log.js';
import { readText } from './support/files.js';
import { entryProblems } from './support/fixtureManifest.js';
import { readFileSync } from 'node:fs';

// Requirements 10.14 to 10.17. The real sample: Kiro building this repository's approval-log adapter.

const root = fileURLToPath(new URL('..', import.meta.url));
const fixtureFile = join(root, 'fixtures', 'sanitized', 'real-t45-approval-log.jsonl');
// The digest of the file as the person approved it (the request of this task).
const APPROVED_SHA256 = 'ecafb5bdd884c26e1a5031b7f78ee6cd77e9fdd9524ad9489c5af69f04a86641';
const MOMENT_CALL = 'toolu_bdrk_013bdZ7cW9xFFJUYGxk15twA';

const sample = bundledSamples.find((s) => s.id === 'real-t45-approval-log') as BundledSample;
const text = await loadSampleText(sample);
const loaded = loadLog(text, sample.fileLabel);
const sha = (b: Buffer | string): string => createHash('sha256').update(b).digest('hex');

interface ManifestEntry {
  path: string;
  kind: string;
  sha256?: string;
}
const manifest = JSON.parse(readText(join(root, 'fixtures', 'manifest.json'))) as { files: ManifestEntry[] };
const entry = manifest.files.find((f) => f.path === 'sanitized/real-t45-approval-log.jsonl') as ManifestEntry;

describe('the real sample: the file', () => {
  it('[10.15] the sample is in the list, labelled sanitized, and its description starts with the provenance', () => {
    expect(sample).toBeDefined();
    expect(sample.label).toBe('sanitized');
    expect(sample.format).toBe('session-jsonl');
    expect(sample.description.startsWith("sanitized from a real Kiro IDE session: Kiro building this repository's approval-log adapter")).toBe(true);
    expect(`${sample.title} ${sample.description}`.toLowerCase()).not.toContain('synthetic');
  });

  it('[10.15] the file is byte-identical to the approved file: its sha256 equals the approved value and the manifest entry', () => {
    const bytes = readFileSync(fixtureFile);
    expect(bytes.length).toBe(337857);
    expect(sha(bytes)).toBe(APPROVED_SHA256);
    expect(entry.kind).toBe('sanitized');
    expect(entry.sha256).toBe(APPROVED_SHA256);
    expect(entryProblems(entry)).toEqual([]);
  });

  it('[10.15] the text that the sample carries equals the bytes of the file, and the module holds nothing else', () => {
    expect(sha(text)).toBe(APPROVED_SHA256);
    expect(MODULE_TEXT).toBe(readFileSync(fixtureFile, 'utf8'));
    expect(text).toBe(MODULE_TEXT);
  });

  it('[10.17] the folder of the module holds data only: each file is one line, one string constant, and no code', () => {
    const dir = join(root, 'src', 'samples', 'real');
    const names = readdirSync(dir);
    expect(names).toEqual(['real-t45-approval-log.ts']);
    for (const name of names) {
      const source = readText(join(dir, name));
      const lines = source.split('\n');
      expect(lines.length, name).toBe(2);
      expect(lines[1]).toBe('');
      const m = /^export const TEXT: string = (".*");$/.exec(lines[0] as string);
      expect(m, name).not.toBeNull();
      expect(typeof JSON.parse((m as RegExpExecArray)[1] as string)).toBe('string');
    }
  });
});

describe('the real sample: loading', () => {
  it('[10.17] the list holds no text for it, and the text is large', () => {
    expect(sample.lazy).toBe(true);
    expect(sample.text).toBe('');
    expect(text.length).toBeGreaterThan(300_000);
  });

  it('[10.17] loadSampleText gives the same string every time, gives an eager item its own text, and rejects an item that is not in the list', async () => {
    expect(await loadSampleText(sample)).toBe(text);
    const eager = bundledSamples.filter((s) => !s.lazy);
    expect(eager.length).toBeGreaterThan(0);
    for (const s of eager) expect(await loadSampleText(s)).toBe(s.text);
    await expect(loadSampleText({ ...sample, id: 'other' })).rejects.toThrow();
  });

  it('[10.16] it is detected as a session JSONL and loads with no rejected record, no warning and no fallback: 132 records, all read', () => {
    expect(detectFormat(text)).toBe('session-jsonl');
    expect(loaded.format).toBe('session-jsonl');
    expect(loaded.fellBack).toBe(false);
    expect(loaded.rejected).toEqual([]);
    expect(loaded.warnings).toEqual([]);
    expect(loaded.recordsRead).toBe(132);
    expect(loaded.events.length).toBe(132);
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
});

describe('the real sample: the moment and the hook', () => {
  const at = loaded.events.findIndex((e) => e.kind === 'tool_call' && e.data.toolCallId === MOMENT_CALL);

  it('[10.16] the moment names the fs_write tool_call at line 43, at the Source pointer of the Event that loadLog returns', () => {
    expect(sample.moment.toolCallId).toBe(MOMENT_CALL);
    expect(sample.moment.source).toEqual({ label: sample.fileLabel, unit: 'line', position: 43 });
    const e = loaded.events[at];
    expect(e?.kind).toBe('tool_call');
    expect(e?.source).toEqual(sample.moment.source);
    if (e?.kind === 'tool_call') {
      expect(e.data.tool?.name).toBe('fs_write');
      expect(String(e.data.args?.['path'])).toMatch(/\/adapters\/approval-log\.ts$/);
    }
    expect(loaded.events.filter((x) => x.kind === 'tool_call' && x.data.toolCallId === MOMENT_CALL)).toHaveLength(1);
  });

  it('[10.16] exactly one hook_run, from a contextual hook, and it follows the call: tool_call, its tool_result, then the hook, 48 ms after the call', () => {
    const hooks = loaded.events.filter((e) => e.kind === 'hook_run');
    expect(hooks).toHaveLength(1);
    const hook = hooks[0];
    expect(hook?.actor).toBe('hook');
    expect(hook?.source).toEqual({ label: sample.fileLabel, unit: 'line', position: 45 });
    expect(hook?.kind === 'hook_run' && (hook.raw as { payload?: { type?: unknown } }).payload?.type).toBe('ContextualHookInvoked');
    expect(loaded.events[at + 1]?.kind).toBe('tool_result');
    expect((loaded.events[at + 1] as { data: { toolCallId?: unknown } }).data.toolCallId).toBe(MOMENT_CALL);
    expect(loaded.events[at + 2]).toBe(hook);
    const t = (i: number) => {
      const time = loaded.events[i]?.time;
      return time?.known ? time.epochMs : NaN;
    };
    expect(t(at + 2) - t(at)).toBe(48);
    if (hook?.kind === 'hook_run') expect(hook.data.hookId).toBe('new-adapter-contract.json#hook-0');
  });
});

describe('the real sample: data safety', () => {
  it('[10.16] the sanitizer finds nothing more to change, and no absolute path is outside the workspace root', () => {
    const r = sanitize(text);
    expect(r.text).toBe(text);
    expect(r.report.linesChanged).toBe(0);
    for (const [category, n] of Object.entries(r.report.categories)) expect(n, category).toBe(0);
    const paths = text.match(/(?<![\w:.])\/[A-Za-z][\w.-]*(?:\/[\w.@-]+)+/g) ?? [];
    for (const p of paths) {
      if (p.startsWith(sample.workspaceRoot + '/')) continue;
      // Not a path: a fraction, a URL tail, or a relative path in prose. The scan is the net for real paths.
      expect(p.startsWith('/Users') || p.startsWith('/home') || p.startsWith('/Volumes'), p).toBe(false);
    }
  });
});
