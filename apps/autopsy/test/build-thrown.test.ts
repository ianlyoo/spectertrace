// [8.11] A thrown loadLog gives a LoadFailure, not a throw. Own file because the module mock covers the whole file.
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/core')>();
  return {
    ...actual,
    loadLog: () => {
      throw new SyntaxError('Unexpected token at "secret-looking file content"');
    },
  };
});

import { buildSession } from '../src/session/build';

describe('build failure', () => {
  it('[8.11] a thrown loadLog gives a LoadFailure with a fixed code and no exception message', () => {
    const r = buildSession({ text: '{}', label: 'my file.jsonl', choice: 'auto', sample: null });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.failure).toEqual({ stage: 'build', label: 'my file.jsonl', code: 'adapter-threw' });
    expect(JSON.stringify(r.failure)).not.toContain('secret-looking');
  });
});
