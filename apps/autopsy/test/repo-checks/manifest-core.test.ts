// Core-dependent manifest checks (task 20.1). Tests may import Core directly (design: import boundary).
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundledSamples, coalesceChunks, loadLog, loadSampleText as loadCoreText, sanitize, validateEvents } from '@spectertrace/core';
import type { LoadedLog } from '@spectertrace/core';
import { describe, expect, it } from 'vitest';
import type { CoverTag, SampleEntry } from '../../src/load/samples';
import { SAMPLES } from '../../src/load/samples';
import { buildLinks } from '../../src/session/links';

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'fixtures');
const textOf = (file: string): string => readFileSync(join(FIXTURES, file), 'utf8');
const LONG_LINE = 10_000;

/** What is true of a loaded log, as manifest tags. Read from Core's result. */
export function factsOf(text: string, loaded: LoadedLog): Set<CoverTag> {
  const facts = new Set<CoverTag>();
  const ev = loaded.events;
  if (ev.some((e) => e.kind === 'permission_outcome' && e.data.decider === 'user' && e.data.requestOrder !== null)) facts.add('user-answered-request');
  if (ev.some((e) => e.kind === 'permission_request' && !e.data.resolved)) facts.add('unresolved-request');
  if (ev.some((e) => e.kind === 'permission_outcome' && e.data.decider === 'unknown')) facts.add('decider-unknown');
  if (loaded.rejected.some((r) => r.class !== 'blank')) facts.add('rejected-record');
  if (ev.some((e) => e.kind === 'unrecognized')) facts.add('unrecognized-event');
  if (ev.some((e) => e.kind === 'hook_run')) facts.add('hook-run');
  if (coalesceChunks(ev).some((i) => i.eventOrders.length > 1)) facts.add('merged-chunks');
  if (loaded.runStatus === 'incomplete') facts.add('run-incomplete');
  if (loaded.runStatus === 'error') facts.add('run-error');
  if (loaded.unsupportedSchema !== null) facts.add('unsupported-schema');
  if (ev.some((e) => e.kind === 'permission_request' && e.data.interaction === 'user_input')) facts.add('user-input-interaction');
  if (ev.some((e) => e.kind === 'permission_outcome' && e.data.requestOrder === null)) facts.add('outcome-without-request');
  if (text.split('\n').some((l) => l.length > LONG_LINE)) facts.add('long-line');
  const blanks = loaded.rejected.filter((r) => r.class === 'blank').map((r) => r.source.position).sort((a, b) => a - b);
  let run = 0;
  const runs: number[] = [];
  blanks.forEach((p, i) => {
    run = i > 0 && p === blanks[i - 1]! + 1 ? run + 1 : 1;
    if (i === blanks.length - 1 || blanks[i + 1] !== p + 1) runs.push(run);
  });
  if (runs.some((n) => n > 1)) facts.add('blank-line-run');
  if (runs.some((n) => n === 1)) facts.add('single-blank-line');
  return facts;
}

/** Loads through Core without a throw and checks the contract (13.10). */
export function checkLoads(text: string, label: string, format: LoadedLog['format'], load: typeof loadLog = loadLog): string[] {
  try {
    const loaded = load(text, label, format);
    return validateEvents(loaded.events).map((v) => `${label}: ${v.code}`);
  } catch {
    return [`${label}: loadLog threw`];
  }
}

/** Every declared tag is true of the computed log (13.9). */
export function checkCovers(entry: Pick<SampleEntry, 'id' | 'covers'>, text: string, format: LoadedLog['format']): string[] {
  const facts = factsOf(text, loadLog(text, entry.id, format));
  return entry.covers.filter((t) => !facts.has(t)).map((t) => `${entry.id}: declares ${t}, not true of the log`);
}

/** A sanitized sample is a fixed point of Core's sanitizer (3.10). */
export function checkSanitized(id: string, text: string): string[] {
  return sanitize(text).text === text ? [] : [`${id}: sanitize(text) changes the text`];
}

/** No Autopsy sample reuses a Core sample's id or text (3.7, 3.8). */
export function checkNotShared(entries: readonly Pick<SampleEntry, 'id' | 'file'>[], read: (file: string) => string, core: readonly { id: string; text: string }[]): string[] {
  const out: string[] = [];
  for (const e of entries) {
    if (core.some((c) => c.id === e.id)) out.push(`${e.id}: id equals a Core sample id`);
    const text = read(e.file);
    if (core.some((c) => c.text === text)) out.push(`${e.file}: text equals a Core sample`);
  }
  for (const f of readdirSync(FIXTURES).filter((n) => n.endsWith('.jsonl'))) {
    const text = textOf(f);
    if (core.some((c) => c.text === text)) out.push(`${f}: text equals a Core sample`);
  }
  return out;
}

/** Every tool result that is linked to a tool call names the same tool as the call (3.14). */
export function checkSameTool(id: string, events: LoadedLog['events']): string[] {
  const links = buildLinks(events);
  const out: string[] = [];
  for (const e of events) {
    if (e.kind !== 'tool_call') continue;
    for (const g of links.of(e.order)) {
      if (g.relation !== 'result') continue;
      for (const o of g.orders) {
        const r = events[o]!;
        if (r.kind === 'tool_result' && r.data.tool?.name !== e.data.tool?.name) {
          out.push(`${id}: #${e.order} ${e.data.tool?.name ?? 'no tool'} but its result #${o} ${r.data.tool?.name ?? 'no tool'}`);
        }
      }
    }
  }
  return out;
}

const REQUIRED: CoverTag[] = ['user-answered-request', 'unresolved-request', 'decider-unknown', 'rejected-record', 'unrecognized-event', 'hook-run'];
const sanitizedLabel = 'real, sanitized';

describe('samples through Core', () => {
  it('[13.10] every Autopsy sample and every Core sample loads with no throw and a valid event list', () => {
    for (const s of SAMPLES) expect(checkLoads(textOf(s.file), s.file, s.format), s.id).toEqual([]);
    for (const s of bundledSamples) expect(checkLoads(s.text, s.fileLabel, s.format), s.id).toEqual([]);
  });

  it('[3.14, 13.15] in every sample a linked tool result names the same tool as its tool call', async () => {
    // A real, sanitized session is kept as Kiro wrote it: its results name an action type (`run_command`) where the call names the tool (`execute_bash`). Only samples we write are held to this.
    for (const s of SAMPLES.filter((x) => x.provenance !== sanitizedLabel)) expect(checkSameTool(s.id, loadLog(textOf(s.file), s.file, s.format).events)).toEqual([]);
    for (const s of bundledSamples.filter((x) => x.label !== 'sanitized')) {
      const text = s.text !== '' ? s.text : await loadCoreText(s);
      expect(checkSameTool(s.id, loadLog(text, s.fileLabel, s.format).events)).toEqual([]);
    }
  });

  it('[13.15] the check reports a result that names another tool than its call', () => {
    const tour = textOf('session-tour.jsonl').replace('"actionType":"read_file"', '"actionType":"run_command"');
    expect(checkSameTool('t', loadLog(tour, 't', 'session-jsonl').events).length).toBeGreaterThan(0);
  });

  it('[13.9] every declared covers tag is true of the computed log', () => {
    for (const s of SAMPLES) expect(checkCovers(s, textOf(s.file), s.format), s.id).toEqual([]);
  });

  it('[3.2] the union of computed facts across Core and Autopsy samples covers the required list', () => {
    const union = new Set<CoverTag>();
    for (const s of SAMPLES) for (const f of factsOf(textOf(s.file), loadLog(textOf(s.file), s.file, s.format))) union.add(f);
    for (const s of bundledSamples) for (const f of factsOf(s.text, loadLog(s.text, s.fileLabel, s.format))) union.add(f);
    for (const t of REQUIRED) expect(union.has(t), t).toBe(true);
  });

  it('[3.10] sanitized samples are fixed points of Core sanitize', () => {
    for (const s of SAMPLES.filter((x) => x.provenance === sanitizedLabel)) expect(checkSanitized(s.id, textOf(s.file))).toEqual([]);
    for (const s of bundledSamples.filter((x) => x.label === 'sanitized')) expect(checkSanitized(s.id, s.text)).toEqual([]);
  });

  it('[3.7, 3.8] no Autopsy sample copies a Core sample', () => {
    expect(checkNotShared(SAMPLES, textOf, bundledSamples)).toEqual([]);
  });
});

describe('the checkers fail on defective input', () => {
  const tour = textOf('session-tour.jsonl');
  it('checkCovers reports a tag that is not true of the log', () => {
    expect(checkCovers({ id: 'x', covers: ['hook-run'] }, tour, 'session-jsonl')).toEqual(['x: declares hook-run, not true of the log']);
    expect(checkCovers({ id: 'x', covers: ['unresolved-request'] }, tour, 'session-jsonl')).toEqual([]);
  });

  it('checkLoads reports a Core throw', () => {
    expect(checkLoads(tour, 't', 'session-jsonl')).toEqual([]);
    expect(
      checkLoads(tour, 't', 'session-jsonl', () => {
        throw new Error('boom');
      }),
    ).toEqual(['t: loadLog threw']);
    const bad = { ...loadLog(tour, 't', 'session-jsonl') };
    expect(checkLoads(tour, 't', 'session-jsonl', () => ({ ...bad, events: [bad.events[0]!, bad.events[0]!] })).length).toBeGreaterThan(0);
  });

  it('checkSanitized reports text that the sanitizer would change', () => {
    const dirty = `${'/Users/'}someone/project/file.txt`;
    expect(checkSanitized('d', dirty)).toHaveLength(1);
    expect(checkSanitized('c', tour)).toEqual([]);
  });

  it('checkNotShared reports a copied Core sample and a reused id', () => {
    const core = bundledSamples;
    const copied = checkNotShared([{ id: 'mine', file: 'copy.jsonl' }], () => core[0]!.text, core);
    expect(copied).toEqual(['copy.jsonl: text equals a Core sample']);
    const reused = checkNotShared([{ id: core[0]!.id, file: 'x.jsonl' }], () => 'other', core);
    expect(reused).toEqual([`${core[0]!.id}: id equals a Core sample id`]);
  });
});
