// Generators for adapter input text. Private to tests.
// Later tasks add record-level generators for each adapter here (arbSessionText, arbAcpText).

import fc from 'fast-check';

// Text built from fragments that are easy to get wrong in a line reader: brackets, quotes, escapes, line endings,
// a byte order mark, NUL, lone surrogates. Most of it is not valid JSON, which is the point.
const TOKENS = [
  '{', '}', '[', ']', '"', '\\', ':', ',', ' ', '\t', '\n', '\n', '\r\n', '\r', '\uFEFF', '\u0000',
  '\ud800', '\udc00', 'a', 'b', '1', '-', 'null', 'true', '"a"', '{"a":1}', '[INFO] ', '[ERROR]', '\u2028',
] as const;

export const arbTokenSoup: fc.Arbitrary<string> = fc
  .array(fc.constantFrom(...TOKENS), { maxLength: 60 })
  .map((tokens) => tokens.join(''));

// Any text: arbitrary code units (including lone surrogates), arbitrary full Unicode, or token soup.
export const arbRawText: fc.Arbitrary<string> = fc.oneof(
  { weight: 3, arbitrary: arbTokenSoup },
  { weight: 2, arbitrary: fc.string({ unit: 'binary', maxLength: 80 }) },
  { weight: 1, arbitrary: fc.string({ unit: 'grapheme', maxLength: 40 }) },
  { weight: 1, arbitrary: fc.constant('') },
);

// A string with no line break characters, so it stays on one line.
export const arbOneLine: fc.Arbitrary<string> = fc
  .string({ maxLength: 30 })
  .map((s) => s.replace(/[\r\n]/g, ''));
