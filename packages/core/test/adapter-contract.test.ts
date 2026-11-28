import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseSessionJsonl } from '../src/index.js';
import type { Event, ParseResult } from '../src/index.js';
import { adapterProblems, allProblems, textsFrom } from './support/adapterContract.js';
import { readText } from './support/files.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const text = readText(join(root, 'fixtures/synthetic/session-basic.jsonl'));
const label = 'session.jsonl';
const good = { origin: 'session-jsonl', label, parse: parseSessionJsonl };

type Parse = (text: string, label: string) => ParseResult;
const withEvents = (change: (events: Event[]) => Event[]): Parse => (t, l) => {
  const r = parseSessionJsonl(t, l);
  return { ...r, events: change(r.events.map((e) => ({ ...e }))) };
};

describe('adapter contract: it catches a broken adapter (12.1)', () => {
  it('[12.1] a correct adapter has no problem, for the text and every variant', () => {
    expect(adapterProblems(good, text)).toEqual([]);
    expect(allProblems(good, text)).toEqual([]);
    expect(textsFrom('a\nb\nc').length).toBe(5);
  });

  it('[12.1] an adapter that emits an invalid Event fails', () => {
    const parse = withEvents((events) => events.map((e, i) => (i === 1 ? { ...e, order: 99 } : e)));
    expect(adapterProblems({ ...good, parse }, text).join()).toMatch(/invalid events/);
  });

  it('[12.1] an adapter that is not deterministic fails', () => {
    let calls = 0;
    const parse: Parse = (t, l) => {
      const r = parseSessionJsonl(t, l);
      return { ...r, recordsRead: r.recordsRead + calls++ };
    };
    expect(adapterProblems({ ...good, parse }, text)).toContain('not deterministic');
  });

  it('[12.1] an adapter whose source pointer is off by one fails', () => {
    const parse = withEvents((events) => events.map((e) => ({ ...e, source: { ...e.source, position: e.source.position + 1 } })));
    expect(adapterProblems({ ...good, parse }, text).join()).toMatch(/the source pointer does not give its record/);
  });

  it('[12.1] an adapter whose raw record is not the line it points at fails', () => {
    const parse = withEvents((events) => events.map((e) => ({ ...e, raw: { ...e.raw, extra: 1 } })));
    expect(adapterProblems({ ...good, parse }, text).join()).toMatch(/the source pointer does not give its record/);
  });

  it('[12.1] an adapter that throws fails', () => {
    const parse: Parse = (t, l) => {
      if (t.length > 10) throw new Error('boom');
      return parseSessionJsonl(t, l);
    };
    expect(adapterProblems({ ...good, parse }, text)).toEqual(['threw: boom']);
  });

  it('[12.1] an adapter with another origin than the one it declares fails', () => {
    expect(adapterProblems({ ...good, origin: 'acp-stream' }, text).join()).toMatch(/has origin session-jsonl/);
  });

  it('[12.1] a rejected record whose pointer points elsewhere fails', () => {
    const parse: Parse = (t, l) => {
      const r = parseSessionJsonl(t, l);
      return { ...r, rejected: r.rejected.map((x) => ({ ...x, excerpt: 'something else' })) };
    };
    expect(adapterProblems({ ...good, parse }, 'not json\n{"a":1}\n')).toContain('rejected record at 1: the pointer does not give its line');
  });
});

describe('the hook for a new adapter (12.3, 12.4)', () => {
  const hookPath = join(root, '../../.kiro/hooks/new-adapter-contract.json');
  const file = JSON.parse(readText(hookPath)) as { version?: unknown; hooks?: unknown };
  const hooks = file.hooks as { name?: unknown; enabled?: unknown; trigger?: unknown; matcher?: unknown; action?: { type?: unknown; prompt?: unknown } }[];
  const hook = hooks[0] ?? {};

  it('[12.3] is a v1 hook file with one enabled hook that fires on the agent creating a file under the adapters folder', () => {
    expect(file.version).toBe('v1');
    expect(Array.isArray(file.hooks)).toBe(true);
    expect(hooks).toHaveLength(1);
    expect(typeof hook.name).toBe('string');
    expect(hook.enabled === undefined || hook.enabled === true).toBe(true);
    expect(hook.trigger).toBe('PostFileCreate');
    const matcher = new RegExp(String(hook.matcher));
    expect(matcher.test('packages/core/src/adapters/approval-log.ts')).toBe(true);
    expect(matcher.test('packages/core/src/adapters/nested/x.ts')).toBe(false);
    expect(matcher.test('packages/core/src/adapters/approval-log.json')).toBe(false);
    expect(matcher.test('packages/core/src/other/approval-log.ts')).toBe(false);
  });

  it('[12.4] is not a manual trigger, and the legacy file is gone', () => {
    expect(String(hook.trigger)).not.toMatch(/manual|userTriggered/i);
    expect(existsSync(join(root, '../../.kiro/hooks/new-adapter-contract.kiro.hook'))).toBe(false);
  });

  it('[12.3] asks the agent to act, and its prompt names the contract file, lineAt, validateEvents, the manifest and loadLog', () => {
    expect(hook.action?.type).toBe('agent');
    const prompt = String(hook.action?.prompt);
    for (const name of ['packages/core/test/support/adapterContract.ts', 'lineAt', 'validateEvents', 'manifest.json', 'loadLog']) {
      expect(prompt, name).toContain(name);
    }
    expect(prompt).toContain('stop and do nothing');
  });

  it('[12.3] the contract file that the prompt names exists', () => {
    expect(readText(join(root, 'test/support/adapterContract.ts'))).toContain('export function adapterContract');
  });
});
