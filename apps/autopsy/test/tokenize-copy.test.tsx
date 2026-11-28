import fc from 'fast-check';
import { cleanup, render, screen, waitFor } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CopyButton } from '../src/components/CopyButton';
import { MAX_TOKENIZED, tokenizeRecord } from '../src/session/tokenize';
import { arbHostile } from './support/generators';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const join = (text: string) => tokenizeRecord(text).map((t) => t.text).join('');

describe('tokenizer', () => {
  it('[10.13] keys and values get different classes in a record', () => {
    const t = tokenizeRecord('{"type":"tool_call","n":12,"ok":true,"x":null,"s":"a:b"}');
    const of = (text: string) => t.find((x) => x.text === text)!.cls;
    expect(of('"type"')).toBe('key');
    expect(of('"tool_call"')).toBe('string');
    expect(of('12')).toBe('number');
    expect(of('true')).toBe('literal');
    expect(of('null')).toBe('literal');
    expect(of('"a:b"')).toBe('string');
    expect(of('{')).toBe('punct');
  });

  it('[10.13] a key may be followed by blanks before the colon', () => {
    expect(tokenizeRecord('{"a"  : 1}').find((t) => t.text === '"a"')!.cls).toBe('key');
  });

  it('[10.13] a line that is not JSON is plain text and is kept whole', () => {
    expect(join('hello world, this is not json')).toBe('hello world, this is not json');
    expect(tokenizeRecord('hello world')).toEqual([{ cls: 'plain', text: 'hello world' }]);
  });

  it('[10.13] an unterminated string and an escaped quote do not break the runs', () => {
    expect(join('{"a":"b\\"c')).toBe('{"a":"b\\"c');
    expect(join('"')).toBe('"');
    expect(join('"\\')).toBe('"\\');
  });

  it('[10.13] empty input has no tokens, and a very long line is one plain run', () => {
    expect(tokenizeRecord('')).toEqual([]);
    const long = '{"a":"' + 'x'.repeat(MAX_TOKENIZED) + '"}';
    expect(tokenizeRecord(long)).toEqual([{ cls: 'plain', text: long }]);
  });

  it('P-27 [6.3, 10.13] for any string the runs join to the input, are non-empty, and never throw', () => {
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.string({ unit: 'binary' }), arbHostile, fc.constantFrom('{"a":[1,2,{"b":"c"}]}', '"\\u12', '-', '1e', 'tru')), (text) => {
        const tokens = tokenizeRecord(text);
        expect(tokens.map((t) => t.text).join('')).toBe(text);
        for (const t of tokens) expect(t.text.length).toBeGreaterThan(0);
      }),
      { numRuns: 400 },
    );
  });

  it('P-27 [10.13] a 1 MB-order input is handled in one pass (linear), well inside a generous bound', () => {
    const nasty = '"\\'.repeat(9_000) + '-'.repeat(9_000);
    const started = performance.now();
    for (let i = 0; i < 50; i++) tokenizeRecord(nasty);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe('copy button', () => {
  it('[10.13] writes the exact text and says Copied', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    render(<CopyButton text={'{"a": 1}\n'} label="Copy source record" />);
    await userEvent.click(screen.getByRole('button', { name: 'Copy source record' }));
    expect(writeText).toHaveBeenCalledWith('{"a": 1}\n');
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Copied'));
  });

  it('[10.13] says Copy failed when the call is rejected or the clipboard is missing', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.reject(new Error('no')) } });
    render(<CopyButton text="x" label="Copy it" />);
    await userEvent.click(screen.getByRole('button', { name: 'Copy it' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Copy failed'));
    cleanup();
    vi.stubGlobal('navigator', {});
    render(<CopyButton text="x" label="Copy it" />);
    await userEvent.click(screen.getByRole('button', { name: 'Copy it' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Copy failed'));
  });
});
