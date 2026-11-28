// Display-only tokens for the raw record (10.13). The runs always concatenate to exactly the input, so the raw text is
// never changed (6.3). One left-to-right pass with no backtracking, so the time is linear. It never throws.

export type TokenClass = 'key' | 'string' | 'number' | 'literal' | 'punct' | 'plain';

export interface Token {
  readonly cls: TokenClass;
  readonly text: string;
}

/** A longer line is shown as one plain run, so a huge line stays cheap. */
export const MAX_TOKENIZED = 20_000;

const PUNCT = '{}[],:';
const LITERALS: readonly string[] = ['true', 'false', 'null'];

const isDigitStart = (c: string): boolean => (c >= '0' && c <= '9') || c === '-';
const isNumberPart = (c: string): boolean => (c >= '0' && c <= '9') || c === '-' || c === '+' || c === '.' || c === 'e' || c === 'E';
const isLetter = (c: string): boolean => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');

export function tokenizeRecord(text: string): Token[] {
  if (typeof text !== 'string' || text.length === 0) return [];
  if (text.length > MAX_TOKENIZED) return [{ cls: 'plain', text }];
  const out: Token[] = [];
  let plainStart = -1;
  const flushPlain = (end: number) => {
    if (plainStart >= 0) {
      out.push({ cls: 'plain', text: text.slice(plainStart, end) });
      plainStart = -1;
    }
  };
  const n = text.length;
  let i = 0;
  while (i < n) {
    const c = text[i]!;
    if (c === '"') {
      flushPlain(i);
      let j = i + 1;
      while (j < n && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      j = Math.min(j + 1, n);
      let k = j;
      while (k < n && (text[k] === ' ' || text[k] === '\t')) k++;
      out.push({ cls: text[k] === ':' && text[j - 1] === '"' && j - i >= 2 ? 'key' : 'string', text: text.slice(i, j) });
      i = j;
    } else if (PUNCT.includes(c)) {
      flushPlain(i);
      out.push({ cls: 'punct', text: c });
      i++;
    } else if (isDigitStart(c)) {
      flushPlain(i);
      let j = i + 1;
      while (j < n && isNumberPart(text[j]!)) j++;
      out.push({ cls: 'number', text: text.slice(i, j) });
      i = j;
    } else if (isLetter(c)) {
      let j = i + 1;
      while (j < n && isLetter(text[j]!)) j++;
      const word = text.slice(i, j);
      if (LITERALS.includes(word)) {
        flushPlain(i);
        out.push({ cls: 'literal', text: word });
      } else if (plainStart < 0) plainStart = i;
      i = j;
    } else {
      if (plainStart < 0) plainStart = i;
      i++;
    }
  }
  flushPlain(n);
  return out;
}
