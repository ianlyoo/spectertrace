// Generators of documents with secrets in every position. Private to tests (design 11, P-8 and P-9).
//
// Every forbidden shape is assembled from fragments at run time (support/secrets.ts), so none is written in a source
// file. A generated document comes with a manifest: for each shape that was put in, its category and its original value,
// so that a property can say exactly what the sanitizer should have counted.

import fc from 'fast-check';
import type { SanitizeCategory } from '../../src/sanitize/patterns.js';
import { NAMES, accountId, apiKey, awsKeyId, email, githubToken, linuxPath, macPath, privateKeyBegin, privateKeyEnd, randomRun, secretValue, volumePath, windowsPath } from './secrets.js';

// One forbidden value, as it is written in the text.
export interface Shape {
  readonly category: SanitizeCategory;
  readonly text: string;
  // What the allocator counts as the original value, so that two shapes with the same key must get the same placeholder.
  readonly key: string;
  // Parts of the value that identify it (a name, a random run). None of them may reach a report or an output.
  readonly identifying: readonly string[];
}

const SEEDS = ['a', 'b', 'c', 'd'] as const;
export const arbSeed: fc.Arbitrary<string> = fc.constantFrom(...SEEDS);
const arbName: fc.Arbitrary<string> = fc.constantFrom(...NAMES);

const shape = (category: SanitizeCategory, text: string, key: string, identifying: string[]): Shape => ({ category, text, key, identifying });

export const arbShape: fc.Arbitrary<Shape> = fc.oneof(
  arbSeed.map((s) => shape('github-token', githubToken(s), githubToken(s), [githubToken(s).slice(4)])),
  arbSeed.map((s) => shape('api-key', apiKey(s), apiKey(s), [apiKey(s).slice(3)])),
  arbSeed.map((s) => shape('aws-access-key-id', awsKeyId(s), awsKeyId(s), [awsKeyId(s).slice(4)])),
  arbSeed.map((s) => shape('email', email(s), email(s), [email(s).split('@')[0] as string])),
  arbSeed.map((s) => shape('secret-value', `token=${secretValue(s)}`, secretValue(s), [secretValue(s)])),
  arbSeed.map((s) => shape('aws-account-id', `aws account ${accountId(s)}`, accountId(s), [accountId(s)])),
  arbName.map((n) => shape('home-path', macPath(n), `/Users/${n}`, [n])),
  arbName.map((n) => shape('home-path', linuxPath(n), `/home/${n}`, [n])),
  arbName.map((n) => shape('home-path', windowsPath(n), `C:\\Users\\${n}`, [n])),
  arbName.map((n) => shape('external-path', volumePath(n), volumePath(n), [n])),
);

// A private key block: from the BEGIN marker to the END marker, over several lines.
export interface Block {
  readonly text: string;
  readonly identifying: readonly string[];
}
export const arbBlock: fc.Arbitrary<Block> = fc.tuple(arbSeed, fc.integer({ min: 0, max: 4 })).map(([seed, bodyLines]) => {
  const body = Array.from({ length: bodyLines }, (_, i) => randomRun(`${seed}${i}`, 40));
  return { text: [privateKeyBegin, ...body, privateKeyEnd].join('\n'), identifying: body };
});

// --- documents ---

// What a generated line puts in: shapes, and where.
export type Position = 'plain' | 'json-value' | 'json-key' | 'json-nested' | 'json-member-key';

export interface GeneratedLine {
  readonly text: string;
  readonly isJson: boolean;
  readonly shapes: readonly Shape[];
}

const PRE = ['', ' ', '"', '(', 'see: ', '- '] as const;
const POST = ['', ' ', '"', ')', ' end', ','] as const;
const arbPre = fc.constantFrom(...PRE);
const arbPost = fc.constantFrom(...POST);
const NEUTRAL_KEYS = ['a', 'b', 'note', 'path', 'text'] as const;
const arbKey = fc.constantFrom(...NEUTRAL_KEYS);

const JUNK = ['', ' ', 'plain prose', 'a/b/c', '{"a":1}', '[1,2]', '12345', '#', 'no secret here', '{"a":', 'x'] as const;

export const arbLine: fc.Arbitrary<GeneratedLine> = fc.oneof(
  { weight: 3, arbitrary: fc.tuple(fc.array(fc.tuple(arbPre, arbShape, arbPost), { minLength: 1, maxLength: 3 })).map(([parts]): GeneratedLine => ({ text: parts.map(([a, s, b]) => `${a}${s.text}${b}`).join(' | '), isJson: false, shapes: parts.map(([, s]) => s) })) },
  { weight: 3, arbitrary: fc.tuple(arbKey, arbPre, arbShape, arbPost).map(([k, a, s, b]): GeneratedLine => ({ text: JSON.stringify({ [k]: `${a}${s.text}${b}`, n: 1 }), isJson: true, shapes: [s] })) },
  { weight: 2, arbitrary: fc.tuple(arbPre, arbShape, arbPost).map(([a, s, b]): GeneratedLine => ({ text: JSON.stringify({ [`${a}${s.text}${b}`]: 'v' }), isJson: true, shapes: [s] })) },
  { weight: 2, arbitrary: fc.tuple(arbKey, arbShape, arbShape).map(([k, s, t]): GeneratedLine => ({ text: JSON.stringify({ [k]: [[s.text], { x: t.text, y: [1, { z: s.text }] }] }), isJson: true, shapes: [s, t, s] })) },
  // The scan sees `"apiKey": "..."` across a key and a value.
  { weight: 1, arbitrary: fc.tuple(fc.constantFrom('apiKey', 'client_secret', 'TOKEN', 'accessToken'), arbSeed).map(([k, s]): GeneratedLine => ({ text: JSON.stringify({ [k]: secretValue(s) }), isJson: true, shapes: [shape('secret-value', '', secretValue(s), [secretValue(s)])] })) },
  // An account number next to the word, as a string and as a bare number, across the key and the value.
  { weight: 1, arbitrary: fc.tuple(fc.constantFrom('account', 'Account', 'aws'), arbSeed, fc.boolean()).map(([k, s, bare]): GeneratedLine => ({ text: bare ? `{"${k}": ${accountId(s)}, "b": 1}` : JSON.stringify({ [k]: accountId(s) }), isJson: true, shapes: [shape('aws-account-id', '', accountId(s), [accountId(s)])] })) },
  { weight: 1, arbitrary: fc.constantFrom(...JUNK).map((text): GeneratedLine => ({ text, isJson: text.startsWith('{') && text.endsWith('}'), shapes: [] })) },
);

export interface GeneratedDocument {
  readonly text: string;
  // Plain and JSON lines, in order. A block is `lines` too: see `blocks`.
  readonly shapes: readonly Shape[];
  readonly blocks: readonly Block[];
  readonly jsonLines: number;
  readonly lineCount: number;
}

interface Piece {
  readonly kind: 'line' | 'block';
  readonly line?: GeneratedLine;
  readonly block?: Block;
  readonly before?: string;
  readonly after?: string;
}

const arbPiece: fc.Arbitrary<Piece> = fc.oneof(
  { weight: 6, arbitrary: arbLine.map((line): Piece => ({ kind: 'line', line })) },
  { weight: 1, arbitrary: fc.tuple(arbBlock, fc.constantFrom('', 'key: ', '> '), fc.constantFrom('', ' tail')).map(([block, before, after]): Piece => ({ kind: 'block', block, before, after })) },
);

export const arbDocument: fc.Arbitrary<GeneratedDocument> = fc
  .tuple(fc.array(arbPiece, { maxLength: 8 }), fc.constantFrom('\n', '\r\n'), fc.boolean(), fc.boolean())
  .map(([pieces, eol, bom, finalNewline]): GeneratedDocument => {
    const lines: string[] = [];
    const shapes: Shape[] = [];
    const blocks: Block[] = [];
    let jsonLines = 0;
    for (const piece of pieces) {
      if (piece.kind === 'line') {
        const line = piece.line as GeneratedLine;
        lines.push(line.text);
        shapes.push(...line.shapes);
        if (line.isJson) jsonLines++;
      } else {
        const block = piece.block as Block;
        blocks.push(block);
        const blockLines = block.text.split('\n');
        blockLines[0] = `${piece.before as string}${blockLines[0] as string}`;
        blockLines[blockLines.length - 1] = `${blockLines[blockLines.length - 1] as string}${piece.after as string}`;
        lines.push(...blockLines);
      }
    }
    const body = lines.join(eol) + (finalNewline && lines.length > 0 ? eol : '');
    return { text: (bom ? '\ufeff' : '') + body, shapes, blocks, jsonLines, lineCount: lines.length };
  });

// Every original value that a document holds, to check that none is left in an output: the whole values of the shapes
// that have a text, plus the identifying parts.
export function identifyingParts(doc: GeneratedDocument): string[] {
  return [...doc.shapes.flatMap((s) => s.identifying), ...doc.blocks.flatMap((b) => b.identifying)];
}
