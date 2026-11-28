import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { bundledSamples, loadSampleText, sanitize } from '../src/index.js';
import { CATEGORIES } from '../src/sanitize/patterns.js';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { email, macPath } from './support/secrets.js';

// Requirement 7.12: the value of every `reasoningSignature` member is replaced by a fixed placeholder.
const PLACEHOLDER = '<REDACTED_SIGNATURE>';
const json = (o: unknown): string => JSON.stringify(o);
const lines = (text: string): string[] => text.replace(/\n$/, '').split('\n');
const sig = (n: number): string => `c2lnbmF0dXJl${String(n).padStart(4, '0')}QUJDREVGR0hJSktMTU5PUA==`;

describe('sanitize: opaque signatures (7.12)', () => {
  const text =
    [
      json({ id: '1', reasoningSignature: sig(1), payload: { type: 'assistant' } }),
      json({ id: '2', payload: { type: 'reasoning', content: [{ text: 'x', payload: { reasoningSignature: sig(2) } }] } }),
      json({ id: '3', payload: { type: 'reasoning', reasoningSignature: sig(1) } }),
      json({ type: 'sessionUpdate', data: { update: { reasoningSignature: sig(3), content: { type: 'text', text: 'hi' } } } }),
    ].join('\n') + '\n';
  const { text: out, report } = sanitize(text);
  const records = lines(out).map((l) => JSON.parse(l) as any); // eslint-disable-line @typescript-eslint/no-explicit-any

  it('[7.12] replaces the member at top level and nested, in a session record and in a stream record', () => {
    expect(records[0].reasoningSignature).toBe(PLACEHOLDER);
    expect(records[1].payload.content[0].payload.reasoningSignature).toBe(PLACEHOLDER);
    expect(records[2].payload.reasoningSignature).toBe(PLACEHOLDER);
    expect(records[3].data.update.reasoningSignature).toBe(PLACEHOLDER);
    expect(records[3].data.update.content.text).toBe('hi');
    for (let i = 1; i <= 3; i++) expect(out.includes(sig(i))).toBe(false);
  });

  it('[7.12] the report counts the replacements and the distinct values, and nothing else', () => {
    expect(report.categories['opaque-signature']).toBe(4);
    expect(report.distinctValues['opaque-signature']).toBe(3);
    for (const c of CATEGORIES) if (c !== 'opaque-signature') expect(report.categories[c], c).toBe(0);
    expect(report.linesChanged).toBe(4);
    expect(JSON.stringify(report)).not.toContain('c2lnbmF0');
  });

  it('[7.5] sanitizing again changes nothing and counts nothing', () => {
    const again = sanitize(out);
    expect(again.text).toBe(out);
    expect(again.report.linesChanged).toBe(0);
    expect(Object.values(again.report.categories).every((n) => n === 0)).toBe(true);
  });

  it('[7.12] what is inside a signature is not counted under another category', () => {
    const r = sanitize(json({ reasoningSignature: `token=${sig(9)} ${email('x')} ${macPath('alice', 'f')}` }) + '\n');
    expect(r.text).toBe(json({ reasoningSignature: PLACEHOLDER }) + '\n');
    expect(r.report.categories['opaque-signature']).toBe(1);
    expect(Object.entries(r.report.categories).filter(([, n]) => n > 0)).toEqual([['opaque-signature', 1]]);
  });

  it('[7.12] an array or object value is replaced whole; a number, boolean or null is kept', () => {
    const r = sanitize([json({ reasoningSignature: [sig(1), { a: sig(2) }] }), json({ reasoningSignature: { a: sig(3) } }), json({ reasoningSignature: 5 }), json({ reasoningSignature: null })].join('\n'));
    expect(lines(r.text)).toEqual([json({ reasoningSignature: PLACEHOLDER }), json({ reasoningSignature: PLACEHOLDER }), json({ reasoningSignature: 5 }), json({ reasoningSignature: null })]);
    expect(r.report.categories['opaque-signature']).toBe(2);
    expect(r.report.distinctValues['opaque-signature']).toBe(2);
  });

  it('[7.12] only the exact member name is a signature', () => {
    const line = json({ signature: sig(1), reasoningSignatures: 'x', note: 'reasoningSignature' });
    expect(sanitize(line).text).toBe(line);
  });

  it('[7.12] a line that is valid JSON stays valid and the line count is kept', () => {
    expect(lines(out)).toHaveLength(4);
  });

  it('[7.6] the placeholder is clean for the scan patterns', () => {
    expect(sanitize(json({ k: PLACEHOLDER })).report.linesChanged).toBe(0);
  });
});

describe('sanitize: opaque signatures leave the other categories alone on the fixtures', () => {
  const root = fileURLToPath(new URL('../fixtures/', import.meta.url));
  const files: string[] = [];
  for (const dir of readdirSync(root, { withFileTypes: true })) if (dir.isDirectory()) for (const f of readdirSync(root + dir.name)) if (f.endsWith('.jsonl')) files.push(root + dir.name + '/' + f);

  it('[7.12] no fixture holds a signature member, so sanitizing with the rule equals sanitizing without it', async () => {
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const t = readFileSync(f, 'utf8');
      const r = sanitize(t);
      expect(r.report.categories['opaque-signature'], f).toBe(0);
      expect(sanitize(r.text).text, f).toBe(r.text);
    }
    for (const s of bundledSamples) expect(sanitize(await loadSampleText(s)).report.categories['opaque-signature'], s.id).toBe(0);
  });
});

describe('sanitize: opaque signatures, properties', () => {
  // A marker keeps a short value from matching the structure of the JSON around it by chance.
  const arbSig = fc.string({ maxLength: 80 }).map((s) => `SIGVALUE${s}`);
  const arbDoc = fc.array(fc.tuple(arbSig, fc.constantFrom('top', 'nested', 'array', 'stream')), { minLength: 1, maxLength: 12 });
  const record = (v: string, shape: string): unknown =>
    shape === 'top' ? { id: 'a', reasoningSignature: v } : shape === 'nested' ? { payload: { type: 'reasoning', reasoningSignature: v } } : shape === 'array' ? { payload: { content: [{ reasoningSignature: v }] } } : { type: 'sessionUpdate', data: { update: { reasoningSignature: v } } };

  it('P-8 [7.12] no output contains an input signature value, and the run is idempotent', () => {
    fc.assert(
      fc.property(arbDoc, (items) => {
        const text = items.map(([v, shape]) => json(record(v, shape))).join('\n') + '\n';
        const first = sanitize(text);
        for (const [v] of items) expect(first.text.includes(json(v).slice(1, -1)), v).toBe(false);
        for (const l of lines(first.text)) JSON.parse(l);
        expect(first.report.categories['opaque-signature']).toBe(items.length);
        expect(first.report.distinctValues['opaque-signature']).toBe(new Set(items.map(([v]) => v)).size);
        const again = sanitize(first.text);
        expect(again.text).toBe(first.text);
        expect(again.report.categories['opaque-signature']).toBe(0);
        expect(JSON.stringify(first.report)).toMatch(/^[\w":,{}\-[\]]*$/);
      }),
    );
  });
});
