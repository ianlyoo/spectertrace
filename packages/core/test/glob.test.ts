// Tests of the glob engine under named options. ENGINE SEMANTICS, NOT KIRO: nothing here says what Kiro does.

import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { DEFAULT_BUDGET, MAX_BRACE_ALTERNATIVES, MAX_PATH_LENGTH, MAX_PATTERN_LENGTH, PATTERN_FEATURES, matchGlob, parseGlob, patternFeatures } from '../src/permissions/glob.js';
import type { GlobOptions, GlobErrorCode } from '../src/permissions/glob.js';
import { arbGlobOptions, arbHostileText } from './support/arbitraries-rules.js';
import { ENGINE, PLAIN, withOptions } from './support/globOptions.js';

function glob(pattern: string, options: GlobOptions = ENGINE) {
  const parsed = parseGlob(pattern, options);
  if (!parsed.ok) throw new Error(`pattern ${JSON.stringify(pattern)} is invalid: ${parsed.code}`);
  return parsed.glob;
}

// true / false, or the string 'over budget'.
function m(pattern: string, path: string, options: GlobOptions = ENGINE): boolean | 'over budget' {
  const r = matchGlob(glob(pattern, options), path, options);
  return r === 'budget-exceeded' ? 'over budget' : r === 'match';
}

const code = (pattern: string, options: GlobOptions = ENGINE): GlobErrorCode | 'ok' => {
  const parsed = parseGlob(pattern, options);
  return parsed.ok ? 'ok' : parsed.code;
};

describe('glob: literals', () => {
  it('[5.3] a literal pattern matches exactly the path it names', () => {
    expect(m('README.md', 'README.md', PLAIN)).toBe(true);
    expect(m('README.md', 'README.mdx', PLAIN)).toBe(false);
    expect(m('README.md', 'readme.md', PLAIN)).toBe(false);
    expect(m('docs/a.txt', 'docs/a.txt', PLAIN)).toBe(true);
    expect(m('docs/a.txt', 'docs/b.txt', PLAIN)).toBe(false);
    expect(m('docs/a.txt', 'a.txt', PLAIN)).toBe(false);
  });

  it('[5.3] characters that are special in a shell are ordinary when the option is off', () => {
    const off = withOptions({ braces: false, classes: false, question: false, escapes: false, dot: true, implicitChildren: false });
    expect(m('a?b', 'a?b', off)).toBe(true);
    expect(m('a?b', 'axb', off)).toBe(false);
    expect(m('[ab]', '[ab]', off)).toBe(true);
    expect(m('[ab]', 'a', off)).toBe(false);
    expect(m('{a,b}', '{a,b}', off)).toBe(true);
    expect(m('{a,b}', 'a', off)).toBe(false);
    expect(m('a\\b', 'a\\b', off)).toBe(true);
  });

  it('[5.3] an empty path matches only a pattern that can match nothing', () => {
    expect(m('*', '')).toBe(true);
    expect(m('**', '')).toBe(true);
    expect(m('a', '')).toBe(false);
  });

  it('[5.3] a path with an empty segment is matched literally, and a pattern with one matches only such a path', () => {
    expect(m('a//b', 'a//b', PLAIN)).toBe(true);
    expect(m('a//b', 'a/b', PLAIN)).toBe(false);
    expect(m('a/b', 'a//b', PLAIN)).toBe(false);
  });

  it('[5.3] an absolute pattern matches an absolute path and not a relative one', () => {
    expect(m('/tmp/x/**', '/tmp/x/a/b')).toBe(true);
    expect(m('/tmp/x/**', '/tmp/x')).toBe(true);
    expect(m('/tmp/x/**', 'tmp/x/a')).toBe(false);
    expect(m('/tmp/x', '/tmp/x')).toBe(true);
  });
});

describe('glob: * and ?', () => {
  it('[5.3] * matches within one segment and never crosses a slash', () => {
    expect(m('*.ts', 'a.ts')).toBe(true);
    expect(m('*.ts', 'a.tsx')).toBe(false);
    expect(m('*.ts', 'dir/a.ts')).toBe(false);
    expect(m('src/*.ts', 'src/a.ts')).toBe(true);
    expect(m('src/*.ts', 'src/sub/a.ts')).toBe(false);
    expect(m('*', 'x')).toBe(true);
    expect(m('*', 'a/b')).toBe(false);
  });

  it('[5.3] * matches the empty string, and several stars backtrack correctly', () => {
    expect(m('a*', 'a')).toBe(true);
    expect(m('a*', 'abc')).toBe(true);
    expect(m('a*', 'b')).toBe(false);
    expect(m('a*b*c', 'abc')).toBe(true);
    expect(m('a*b*c', 'aXbYc')).toBe(true);
    expect(m('a*b*c', 'aXbYbZc')).toBe(true);
    expect(m('a*b*c', 'abcc')).toBe(true);
    expect(m('a*b*c', 'ab')).toBe(false);
    expect(m('a*b*c', 'acb')).toBe(false);
    expect(m('a*b*c', 'abca')).toBe(false);
    expect(m('*a*a*', 'bab')).toBe(false);
    expect(m('*a*a*', 'baab')).toBe(true);
  });

  it('[5.3] a run of stars is one star, and ** inside a segment with other characters is an ordinary star', () => {
    expect(m('a***b', 'aXXb')).toBe(true);
    expect(m('a**b', 'aXb')).toBe(true);
    expect(m('a**b', 'aX/Xb')).toBe(false);
  });

  it('[5.3] ? matches exactly one character, not a slash, and a surrogate pair is one character', () => {
    expect(m('q?.txt', 'q1.txt')).toBe(true);
    expect(m('q?.txt', 'q.txt')).toBe(false);
    expect(m('q?.txt', 'q12.txt')).toBe(false);
    expect(m('q?.txt', 'q\u{1F600}.txt')).toBe(true);
    expect(m('q?.txt', 'q\ud83d.txt')).toBe(true); // a lone surrogate is one character too
    expect(m('a?b', 'a/b')).toBe(false);
  });

  it('[5.3] with the option off, ? is an ordinary character', () => {
    expect(m('q?', 'q?', withOptions({ question: false }))).toBe(true);
    expect(m('q?', 'q1', withOptions({ question: false }))).toBe(false);
  });
});

describe('glob: classes', () => {
  it('[5.3] a class matches one of its members, a range matches its span, and ! or ^ negates', () => {
    expect(m('[ab]c', 'ac')).toBe(true);
    expect(m('[ab]c', 'bc')).toBe(true);
    expect(m('[ab]c', 'cc')).toBe(false);
    expect(m('[a-c]x', 'bx')).toBe(true);
    expect(m('[a-c]x', 'dx')).toBe(false);
    expect(m('[!a]d', 'bd')).toBe(true);
    expect(m('[!a]d', 'ad')).toBe(false);
    expect(m('[^a]d', 'bd')).toBe(true);
    expect(m('[^a]d', 'ad')).toBe(false);
  });

  it('[5.3] a range includes both of its ends, and a range of one character is allowed', () => {
    expect(m('[a-c]x', 'ax')).toBe(true);
    expect(m('[a-c]x', 'cx')).toBe(true);
    expect(m('[a-c]x', 'bx')).toBe(true);
    expect(m('[a-c]x', '`x')).toBe(false); // the character before a
    expect(m('[a-c]x', 'dx')).toBe(false); // the character after c
    expect(code('[a-a]x')).toBe('ok');
    expect(m('[a-a]x', 'ax')).toBe(true);
    expect(m('[a-a]x', 'bx')).toBe(false);
    expect(code('[b-a]x')).toBe('bad-range');
  });

  it('[5.3] a ] first in a class, and a - first or last, are members', () => {
    expect(m('[]a]x', ']x')).toBe(true);
    expect(m('[]a]x', 'ax')).toBe(true);
    expect(m('[]a]x', 'bx')).toBe(false);
    expect(m('[a-]x', '-x')).toBe(true);
    expect(m('[a-]x', 'ax')).toBe(true);
    expect(m('[a-]x', 'bx')).toBe(false);
    expect(m('[-a]x', '-x')).toBe(true);
    expect(m('[!]a]x', 'bx')).toBe(true);
    expect(m('[!]a]x', ']x')).toBe(false);
  });

  it('[5.3] a class is one character, never a slash, and works on code points', () => {
    expect(m('[ab]', 'ab')).toBe(false);
    expect(m('[!a]', '/')).toBe(false);
    expect(m('[\u{1F600}-\u{1F64F}]', '\u{1F601}')).toBe(true);
    expect(m('[\u{1F600}-\u{1F64F}]', 'a')).toBe(false);
  });

  it('[5.3] an escape makes a class member literal', () => {
    expect(m('[\\]]x', ']x')).toBe(true);
    expect(m('[\\]]x', 'ax')).toBe(false);
    expect(m('[a\\-z]x', '-x')).toBe(true);
    expect(m('[a\\-z]x', 'bx')).toBe(false);
  });

  it('[5.3] with the option off, brackets are ordinary characters', () => {
    expect(m('[ab]', '[ab]', withOptions({ classes: false }))).toBe(true);
    expect(m('[ab]', 'a', withOptions({ classes: false }))).toBe(false);
  });

  it('[5.3] a class is case-insensitive when letters are', () => {
    const ci = withOptions({ caseSensitive: false });
    expect(m('[A-C]x', 'bx', ci)).toBe(true);
    expect(m('[a-c]x', 'BX', ci)).toBe(true);
    expect(m('[!a]x', 'AX', ci)).toBe(false);
    expect(m('[A-C]x', 'bx')).toBe(false);
  });
});

describe('glob: braces', () => {
  it('[5.3] alternation, an empty alternative, nesting, and a slash inside a group', () => {
    expect(m('{a,b}.ts', 'a.ts')).toBe(true);
    expect(m('{a,b}.ts', 'b.ts')).toBe(true);
    expect(m('{a,b}.ts', 'c.ts')).toBe(false);
    expect(m('a{,b}', 'a')).toBe(true);
    expect(m('a{,b}', 'ab')).toBe(true);
    expect(m('a{,b}', 'ac')).toBe(false);
    expect(m('{a,{b,c}}x', 'cx')).toBe(true);
    expect(m('{a,{b,c}}x', 'dx')).toBe(false);
    expect(m('{src,lib}/x', 'lib/x')).toBe(true);
    expect(m('{src,lib}/x', 'src/x')).toBe(true);
    expect(m('{src,lib}/x', 'doc/x')).toBe(false);
    expect(m('a{b,c}d{e,f}', 'acdf')).toBe(true);
    expect(m('a{b,c}d{e,f}', 'abdg')).toBe(false);
  });

  it('[5.3] a group with no comma, or no closing brace, is literal text', () => {
    expect(m('{a}', '{a}')).toBe(true);
    expect(m('{a}', 'a')).toBe(false);
    expect(m('{a,b', '{a,b')).toBe(true);
    expect(m('a}', 'a}')).toBe(true);
    expect(m('{}', '{}')).toBe(true);
    expect(m('{a{b,c}}', '{ab}')).toBe(true);
    expect(m('{a{b,c}}', '{ac}')).toBe(true);
  });

  it('[5.3] an escaped brace or comma is literal', () => {
    expect(m('\\{a,b\\}', '{a,b}')).toBe(true);
    expect(m('\\{a,b\\}', 'a')).toBe(false);
    expect(m('{a\\,b,c}', 'a,b')).toBe(true);
    expect(m('{a\\,b,c}', 'a')).toBe(false);
    expect(m('{a\\,b,c}', 'c')).toBe(true);
  });

  it('[5.3] with the option off, braces are ordinary characters', () => {
    expect(m('{a,b}', '{a,b}', withOptions({ braces: false }))).toBe(true);
    expect(m('{a,b}', 'a', withOptions({ braces: false }))).toBe(false);
  });

  it('[5.13] up to 128 alternatives are allowed and 129 or more are not', () => {
    const groups = (n: number): string => '{a,b}'.repeat(n);
    expect(code(groups(7))).toBe('ok');
    expect(code(groups(8))).toBe('too-many-alternatives');
    expect(MAX_BRACE_ALTERNATIVES).toBe(128);
    expect(code('{' + Array.from({ length: 129 }, (_, i) => `x${i}`).join(',') + '}')).toBe('too-many-alternatives');
    expect(code('{' + Array.from({ length: 128 }, (_, i) => `x${i}`).join(',') + '}')).toBe('ok');
    expect(code(groups(8), withOptions({ braces: false }))).toBe('ok');
  });

  it('[5.13] a syntax error in one alternative is an error of the pattern', () => {
    expect(code('{a,[b}')).toBe('unclosed-class');
    expect(code('{a,[z-a]}')).toBe('bad-range');
  });
});

describe('glob: **', () => {
  it('[5.3] ** alone matches any path, with any number of segments', () => {
    for (const p of ['a', 'a/b', 'a/b/c/d', '']) expect(m('**', p), p).toBe(true);
  });

  it('[5.3] **/x matches x with no directory, and x below any number', () => {
    expect(m('**/x', 'x')).toBe(true);
    expect(m('**/x', 'a/x')).toBe(true);
    expect(m('**/x', 'a/b/x')).toBe(true);
    expect(m('**/x', 'xa')).toBe(false);
    expect(m('**/x', 'a/xa')).toBe(false);
    expect(m('**/x', 'x/a')).toBe(false);
  });

  it('[5.3] a/** matches a itself and everything below it, and not a sibling that starts the same', () => {
    expect(m('a/**', 'a')).toBe(true);
    expect(m('a/**', 'a/b')).toBe(true);
    expect(m('a/**', 'a/b/c')).toBe(true);
    expect(m('a/**', 'ab')).toBe(false);
    expect(m('a/**', 'b/a')).toBe(false);
  });

  it('[5.3] ** in the middle matches zero or more directories', () => {
    expect(m('a/**/b', 'a/b')).toBe(true);
    expect(m('a/**/b', 'a/x/b')).toBe(true);
    expect(m('a/**/b', 'a/x/y/b')).toBe(true);
    expect(m('a/**/b', 'a/x/y')).toBe(false);
    expect(m('a/**/b', 'x/a/b')).toBe(false);
  });

  it('[5.3] **/*.md matches a file at the top and in any directory, and several ** in a row are one', () => {
    expect(m('**/*.md', 'e.md')).toBe(true);
    expect(m('**/*.md', 'docs/f.md')).toBe(true);
    expect(m('**/*.md', 'docs/deep/f.md')).toBe(true);
    expect(m('**/*.md', 'docs/f.txt')).toBe(false);
    expect(m('**/**/a', 'a')).toBe(true);
    expect(m('**/**/a', 'x/y/a')).toBe(true);
    expect(m('a/**/**', 'a')).toBe(true);
    expect(m('a/**/**', 'a/b/c')).toBe(true);
  });

  it('[5.3] with escapes, a ** whose stars are escaped is not a globstar', () => {
    expect(m('\\*\\*', '**')).toBe(true);
    expect(m('\\*\\*', 'a/b')).toBe(false);
  });
});

describe('glob: dot', () => {
  it('[5.3] with dot off, * ? and classes do not match a leading dot, and a literal dot does', () => {
    expect(m('*', '.env')).toBe(false);
    expect(m('.*', '.env')).toBe(true);
    expect(m('?env', '.env')).toBe(false);
    expect(m('[.]env', '.env')).toBe(false);
    expect(m('.env', '.env')).toBe(true);
    expect(m('docs/*', 'docs/.secret')).toBe(false);
    expect(m('docs/.*', 'docs/.secret')).toBe(true);
    expect(m('*.cfg', '.hidden.cfg')).toBe(false);
  });

  it('[5.3] with dot off, ** does not go into a dot directory, but a literal dot directory in the pattern does', () => {
    expect(m('**', '.git/config')).toBe(false);
    expect(m('**/x', '.git/x')).toBe(false);
    expect(m('.git/**', '.git/config')).toBe(true);
    expect(m('**/*.md', '.dot/x.md')).toBe(false);
    expect(m('**/.env', 'a/.env')).toBe(true);
    expect(m('**/.env', '.env')).toBe(true);
    expect(m('**/.env', 'a/.d/.env')).toBe(false);
  });

  it('[5.3] with dot on, wildcards match dotfiles and dot directories', () => {
    expect(m('*', '.env', PLAIN)).toBe(true);
    expect(m('**', '.git/config', PLAIN)).toBe(true);
    expect(m('?env', '.env', PLAIN)).toBe(true);
    expect(m('**/*.md', '.dot/x.md', PLAIN)).toBe(true);
  });

  it('[5.3] a segment that is . or .. is a dot segment: a wildcard does not match it with dot off', () => {
    expect(m('*', '.')).toBe(false);
    expect(m('*/x', '../x')).toBe(false);
    expect(m('*', '.', PLAIN)).toBe(true);
  });
});

describe('glob: case', () => {
  it('[5.3] letters compare exactly, or without regard to case', () => {
    expect(m('README.md', 'readme.md')).toBe(false);
    expect(m('README.md', 'readme.MD', withOptions({ caseSensitive: false }))).toBe(true);
    expect(m('*.LOG', 'app.log')).toBe(false);
    expect(m('*.LOG', 'app.log', withOptions({ caseSensitive: false }))).toBe(true);
    expect(m('\u00c9a', '\u00e9a', withOptions({ caseSensitive: false }))).toBe(true);
    expect(m('\u00c9a', '\u00e9a')).toBe(false);
  });
});

describe('glob: escapes', () => {
  it('[5.3] a backslash makes the next character literal', () => {
    expect(m('\\*.ts', '*.ts')).toBe(true);
    expect(m('\\*.ts', 'a.ts')).toBe(false);
    expect(m('a\\?b', 'a?b')).toBe(true);
    expect(m('a\\?b', 'axb')).toBe(false);
    expect(m('a\\\\b', 'a\\b')).toBe(true);
  });

  it('[5.3] an escaped slash stays in its segment, where no path segment can match it', () => {
    expect(m('a\\/b', 'a/b')).toBe(false);
    expect(m('a\\/b', 'a\\/b')).toBe(false);
  });

  it('[5.13] a backslash at the end is an error with escapes on, and an ordinary character with escapes off', () => {
    expect(code('a\\')).toBe('trailing-escape');
    expect(code('a\\', withOptions({ escapes: false }))).toBe('ok');
    expect(m('a\\', 'a\\', withOptions({ escapes: false, dot: true }))).toBe(true);
  });
});

describe('glob: implicit children and trailing slash', () => {
  it('[5.3] a pattern with no wildcard also matches what is below it, when the option is on', () => {
    expect(m('docs', 'docs')).toBe(true);
    expect(m('docs', 'docs/a')).toBe(true);
    expect(m('docs', 'docs/a/b')).toBe(true);
    expect(m('docs', 'docsx')).toBe(false);
    expect(m('docs', 'doc')).toBe(false);
    expect(m('docs', 'x/docs')).toBe(false);
    expect(m('a/b', 'a/b/c')).toBe(true);
    expect(m('a/b', 'a')).toBe(false);
  });

  it('[5.3] what is below a named directory matches whatever its name: implicit children are not held back by the dot rule', () => {
    expect(m('docs', 'docs/.hidden')).toBe(true);
    expect(m('docs', 'docs/.a/.b')).toBe(true);
    expect(m('docs/*', 'docs/.hidden')).toBe(false);
  });

  it('[5.3] a pattern with a wildcard does not match children', () => {
    expect(m('d*', 'docs/a')).toBe(false);
    expect(m('docs/?', 'docs/a/b')).toBe(false);
    expect(m('docs/[ab]', 'docs/a/b')).toBe(false);
  });

  it('[5.3] with the option off, a pattern matches only what it names', () => {
    expect(m('docs', 'docs/a', withOptions({ implicitChildren: false }))).toBe(false);
    expect(m('docs', 'docs', withOptions({ implicitChildren: false }))).toBe(true);
  });

  it('[5.3] a trailing slash means "below it" and not the directory itself (children), or an empty last segment (literal)', () => {
    expect(m('out/', 'out/a')).toBe(true);
    expect(m('out/', 'out/a/b')).toBe(true);
    expect(m('out/', 'out')).toBe(false);
    expect(m('out/', 'outx/a')).toBe(false);
    expect(m('o*/', 'out/a')).toBe(true);
    const literal = withOptions({ trailingSlash: 'literal' });
    expect(m('out/', 'out/', literal)).toBe(true);
    expect(m('out/', 'out', literal)).toBe(false);
    expect(m('out/', 'out/a', literal)).toBe(false);
  });
});

describe('glob: syntax errors', () => {
  it('[5.13] each error has a code and a reason', () => {
    const cases: [string, GlobOptions, GlobErrorCode][] = [
      ['', ENGINE, 'empty'],
      ['a'.repeat(MAX_PATTERN_LENGTH + 1), ENGINE, 'too-long'],
      ['a\u0000b', ENGINE, 'nul'],
      ['[abc', ENGINE, 'unclosed-class'],
      ['a/[', ENGINE, 'unclosed-class'],
      ['[]', ENGINE, 'unclosed-class'],
      ['[!]', ENGINE, 'unclosed-class'],
      ['[a\\', ENGINE, 'unclosed-class'],
      ['[z-a]', ENGINE, 'bad-range'],
      ['[a-\\', ENGINE, 'unclosed-class'],
      ['a\\', ENGINE, 'trailing-escape'],
    ];
    for (const [pattern, options, expected] of cases) {
      const parsed = parseGlob(pattern, options);
      expect(parsed.ok, JSON.stringify(pattern)).toBe(false);
      if (!parsed.ok) {
        expect(parsed.code, JSON.stringify(pattern)).toBe(expected);
        expect(parsed.reason.length).toBeGreaterThan(5);
      }
    }
  });

  it('[5.13] the longest allowed pattern is valid', () => {
    expect(code('a'.repeat(MAX_PATTERN_LENGTH))).toBe('ok');
  });

  it('[5.13] a bracket is only an error where brackets are classes', () => {
    expect(code('[abc', withOptions({ classes: false }))).toBe('ok');
    expect(code('[z-a]', withOptions({ classes: false }))).toBe('ok');
  });

  it('[5.13] these are valid: a lone star, a lone slash, a trailing slash, dots, tilde, spaces', () => {
    for (const p of ['*', '/', 'a/', '.', '..', '~', '~/x', ' ', 'a b/c d', '**/', '//']) expect(code(p), p).toBe('ok');
  });

  it('[5.13] a parsed glob remembers its source text', () => {
    const parsed = parseGlob('a/{b,c}', ENGINE);
    expect(parsed.ok && parsed.glob.source).toBe('a/{b,c}');
  });
});

describe('glob: the step budget', () => {
  it('[5.16] a small budget gives budget-exceeded, which is not "no match"', () => {
    const g = glob('*a*a*a*a*a*b');
    const path = 'a'.repeat(40) + 'c';
    expect(matchGlob(g, path, ENGINE, 20)).toBe('budget-exceeded');
    expect(matchGlob(g, path, ENGINE)).toBe('no-match');
    expect(matchGlob(g, path, ENGINE, 0)).toBe('budget-exceeded');
  });

  it('[5.16] a match that fits the budget does not depend on the budget', () => {
    const g = glob('src/**/*.ts');
    expect(matchGlob(g, 'src/a/b/c.ts', ENGINE, 1_000_000)).toBe('match');
    expect(matchGlob(g, 'src/a/b/c.ts', ENGINE)).toBe('match');
    expect(DEFAULT_BUDGET).toBeGreaterThan(1000);
  });

  it('[5.16] a path that is longer than any real path is over budget without being split', () => {
    expect(matchGlob(glob('**'), 'a/'.repeat(MAX_PATH_LENGTH), ENGINE)).toBe('budget-exceeded');
    expect(matchGlob(glob('**'), 'a'.repeat(MAX_PATH_LENGTH), ENGINE)).toBe('match');
  });

  it('[5.16] many segments in the pattern and the path together run over the default budget quickly', () => {
    const pattern = Array.from({ length: 1500 }, () => '*').join('/');
    const path = Array.from({ length: 1500 }, () => 'a').join('/');
    expect(matchGlob(glob(pattern), path, ENGINE)).toBe('budget-exceeded');
  });
});

describe('patternFeatures', () => {
  const f = patternFeatures;

  it('[5.22] a pattern that uses nothing is literal', () => {
    expect(f('README.md')).toEqual(['literal']);
    expect(f('docs/a/b.txt')).toEqual(['literal']);
    expect(f('a b')).toEqual(['literal']);
    expect(f('')).toEqual(['literal']);
  });

  it('[5.22] each feature on its own', () => {
    expect(f('*.ts')).toEqual(['star']);
    expect(f('src/a*')).toEqual(['star']);
    expect(f('**')).toEqual(['globstar']);
    expect(f('a/**/b')).toEqual(['globstar']);
    expect(f('a?')).toEqual(['question']);
    expect(f('[ab]')).toEqual(['class']);
    expect(f('{a,b}')).toEqual(['brace']);
    expect(f('a\\*')).toEqual(['escape', 'star']);
    expect(f('~/x')).toEqual(['tilde']);
    expect(f('/tmp/x')).toEqual(['absolute']);
    expect(f('.gitignore')).toEqual(['dotfile']);
    expect(f('docs/.secret')).toEqual(['dotfile']);
    expect(f('.git/hooks')).toEqual(['dotfile']);
    expect(f('./x')).toEqual(['dot-segment']);
    expect(f('a/../b')).toEqual(['parent-segment']);
    expect(f('./a/../b')).toEqual(['dot-segment', 'parent-segment']);
    expect(f('out/')).toEqual(['trailing-slash']);
    expect(f('a//b')).toEqual(['empty-segment']);
  });

  it('[5.22] ** and * are told apart by the whole segment', () => {
    expect(f('a**b')).toEqual(['star']);
    expect(f('***')).toEqual(['star']);
    expect(f('**/*.md')).toEqual(['globstar', 'star']);
    expect(f('**/**')).toEqual(['globstar']);
  });

  it('[5.22] features are sorted by code unit and listed once', () => {
    expect(f('~/.x/**/*')).toEqual(['dotfile', 'globstar', 'star', 'tilde']);
    expect(f('/a/*/*/?')).toEqual(['absolute', 'question', 'star']);
    expect(f('/')).toEqual(['absolute']);
    expect(f('//')).toEqual(['absolute', 'empty-segment', 'trailing-slash']);
  });

  it('[5.22] the vocabulary is exactly the documented one, sorted', () => {
    expect([...PATTERN_FEATURES]).toEqual(['absolute', 'brace', 'class', 'dot-segment', 'dotfile', 'empty-segment', 'escape', 'globstar', 'literal', 'parent-segment', 'question', 'star', 'tilde', 'trailing-slash']);
    expect([...PATTERN_FEATURES]).toEqual([...PATTERN_FEATURES].sort());
  });
});

// --- properties ---

// The oracle: patterns as lists of pieces, matched by a naive recursion with a regular expression per segment. It is
// written in the test and shares no code with the engine.
type Piece = 'a' | 'b' | '*' | '?' | '[ab]';
type PatSeg = { kind: 'globstar' } | { kind: 'pieces'; pieces: Piece[] };

const pieceRegex = (p: Piece): string => (p === '*' ? '[^/]*' : p === '?' ? '[^/]' : p);

function oracle(pattern: readonly PatSeg[], path: readonly string[], i = 0, j = 0): boolean {
  if (i === pattern.length) return j === path.length;
  const seg = pattern[i] as PatSeg;
  if (seg.kind === 'globstar') {
    for (let k = j; k <= path.length; k++) if (oracle(pattern, path, i + 1, k)) return true;
    return false;
  }
  if (j === path.length) return false;
  return new RegExp(`^${seg.pieces.map(pieceRegex).join('')}$`).test(path[j] as string) && oracle(pattern, path, i + 1, j + 1);
}

const arbPieces: fc.Arbitrary<Piece[]> = fc
  .array(fc.constantFrom<Piece>('a', 'b', '*', '?', '[ab]'), { minLength: 1, maxLength: 3 })
  .filter((pieces) => pieces.join('') !== '**'); // exactly ** is a globstar, which has its own kind
const arbPatSeg: fc.Arbitrary<PatSeg> = fc.oneof(
  { weight: 1, arbitrary: fc.constant<PatSeg>({ kind: 'globstar' }) },
  { weight: 4, arbitrary: arbPieces.map((pieces): PatSeg => ({ kind: 'pieces', pieces })) },
);
const arbOraclePattern: fc.Arbitrary<PatSeg[]> = fc.array(arbPatSeg, { minLength: 1, maxLength: 4 });
const arbOraclePath: fc.Arbitrary<string[]> = fc.array(fc.stringMatching(/^[ab]{1,3}$/), { minLength: 1, maxLength: 5 });
const patternText = (p: readonly PatSeg[]): string => p.map((s) => (s.kind === 'globstar' ? '**' : s.pieces.join(''))).join('/');

describe('glob: properties', () => {
  it('P-G1 [5.3] a literal pattern matches exactly itself (and with implicit children, also what is below it)', () => {
    const arbLiteral = fc.array(fc.stringMatching(/^[a-zA-Z0-9_.-]{1,6}$/).filter((s) => s !== '.' && s !== '..'), { minLength: 1, maxLength: 3 }).map((s) => s.join('/'));
    fc.assert(
      fc.property(arbLiteral, arbLiteral, (p, other) => {
        expect(m(p, p, PLAIN)).toBe(true);
        expect(m(p, other, PLAIN)).toBe(p === other);
        const implicit = withOptions({ dot: true });
        expect(m(p, other, implicit)).toBe(other === p || other.startsWith(p + '/'));
        expect(m(p, p + '/' + other, implicit)).toBe(true);
        return true;
      }),
    );
  });

  it('P-G2 [5.3] the engine agrees with an independent oracle on patterns of literals, *, ?, [ab] and **, over a small alphabet', () => {
    let matches = 0;
    let misses = 0;
    fc.assert(
      fc.property(arbOraclePattern, arbOraclePath, (pattern, path) => {
        const actual = m(patternText(pattern), path.join('/'), PLAIN);
        const expected = oracle(pattern, path);
        if (expected) matches++;
        else misses++;
        return actual === expected;
      }),
      { numRuns: 1000 },
    );
    // The comparison is not vacuous: both outcomes occur often.
    expect(matches).toBeGreaterThan(50);
    expect(misses).toBeGreaterThan(50);
  });

  it('P-G3 [5.16] hostile patterns return within the budget, or say over budget, and the answer does not change when asked again', () => {
    fc.assert(
      fc.property(fc.nat({ max: 40 }), fc.nat({ max: 80 }), fc.constantFrom('b', 'c'), (stars, length, last) => {
        const pattern = '*a'.repeat(stars) + 'b';
        const path = 'a'.repeat(length) + last;
        const g = glob(pattern);
        const first = matchGlob(g, path, ENGINE);
        expect(['match', 'no-match', 'budget-exceeded']).toContain(first);
        expect(matchGlob(g, path, ENGINE)).toBe(first);
        return true;
      }),
    );
  });

  it('P-G3b [5.16] a result that fits a budget is the result with no limit, and a larger budget never turns an answer into another answer', () => {
    fc.assert(
      fc.property(arbOraclePattern, arbOraclePath, fc.nat({ max: 300 }), fc.nat({ max: 300 }), (pattern, path, b1, b2) => {
        const g = glob(patternText(pattern), PLAIN);
        const text = path.join('/');
        const full = matchGlob(g, text, PLAIN, Number.POSITIVE_INFINITY);
        expect(full).not.toBe('budget-exceeded');
        const [small, large] = b1 <= b2 ? [b1, b2] : [b2, b1];
        const r1 = matchGlob(g, text, PLAIN, small);
        const r2 = matchGlob(g, text, PLAIN, large);
        if (r1 !== 'budget-exceeded') expect(r1).toBe(full);
        if (r2 !== 'budget-exceeded') expect(r2).toBe(full);
        if (r1 !== 'budget-exceeded') expect(r2).toBe(r1);
        return true;
      }),
    );
  });

  it('P-G4 [5.13] parseGlob never throws, whatever the text and the options, and its result is well formed', () => {
    const arbText = fc.oneof(arbHostileText, fc.string({ maxLength: 30 }), fc.string({ unit: 'binary', maxLength: 12 }));
    fc.assert(
      fc.property(arbText, arbGlobOptions, (pattern, options) => {
        const parsed = parseGlob(pattern, options);
        if (parsed.ok) {
          expect(parsed.glob.source).toBe(pattern);
          expect(parsed.glob.alternatives.length).toBeGreaterThanOrEqual(1);
          expect(pattern).not.toBe('');
        } else {
          expect(parsed.reason.length).toBeGreaterThan(0);
          expect(['empty', 'too-long', 'nul', 'unclosed-class', 'bad-range', 'trailing-escape', 'too-many-alternatives']).toContain(parsed.code);
        }
        return true;
      }),
    );
  });

  it('P-G5 [5.16] matchGlob never throws for any pattern, path and options, and gives one of the three results', () => {
    const arbText = fc.oneof(arbHostileText, fc.string({ maxLength: 30 }));
    fc.assert(
      fc.property(arbText, arbText, arbGlobOptions, (pattern, path, options) => {
        const parsed = parseGlob(pattern, options);
        fc.pre(parsed.ok);
        if (!parsed.ok) return true;
        return ['match', 'no-match', 'budget-exceeded'].includes(matchGlob(parsed.glob, path, options));
      }),
    );
  });

  it('P-G6 [5.22] patternFeatures never throws, is sorted without repeats, is literal exactly when nothing else is found, and agrees with an independent reading', () => {
    const independent = (p: string): string[] => {
      const found = new Set<string>();
      if (/^~/.test(p)) found.add('tilde');
      if (/^\//.test(p)) found.add('absolute');
      if (/[\s\S]\/$/.test(p)) found.add('trailing-slash');
      if (/\/\//.test(p)) found.add('empty-segment');
      const segments = p.split('/');
      if (segments.some((s) => s === '**')) found.add('globstar');
      if (segments.some((s) => s !== '**' && /\*/.test(s))) found.add('star');
      if (segments.some((s) => s === '.')) found.add('dot-segment');
      if (segments.some((s) => s === '..')) found.add('parent-segment');
      if (segments.some((s) => /^\./.test(s) && s !== '.' && s !== '..')) found.add('dotfile');
      if (/\?/.test(p)) found.add('question');
      if (/\[/.test(p)) found.add('class');
      if (/\{/.test(p)) found.add('brace');
      if (/\\/.test(p)) found.add('escape');
      return found.size === 0 ? ['literal'] : [...found].sort();
    };
    fc.assert(
      fc.property(fc.oneof(arbHostileText, fc.string({ maxLength: 20 })), (pattern) => {
        const features = patternFeatures(pattern);
        expect(features).toEqual([...new Set(features)].sort());
        expect(features.every((x) => (PATTERN_FEATURES as readonly string[]).includes(x))).toBe(true);
        expect(features.includes('literal')).toBe(features.length === 1 && features[0] === 'literal');
        expect(features).toEqual(independent(pattern));
        return true;
      }),
    );
  });

  it('P-G7 [5.3] a brace group is the same as writing out each alternative', () => {
    const arbPart = (min: number): fc.Arbitrary<string> => fc.stringMatching(new RegExp(`^[ab/]{${min},2}$`));
    const arbPath = fc.stringMatching(/^[ab/]{0,6}$/);
    fc.assert(
      fc.property(arbPart(1), arbPart(0), arbPart(0), arbPart(1), arbPath, (p, x, y, s, path) => {
        const braced = m(`${p}{${x},${y}}${s}`, path, PLAIN);
        const written = m(`${p}${x}${s}`, path, PLAIN) === true || m(`${p}${y}${s}`, path, PLAIN) === true;
        expect(braced === true).toBe(written);
        // With the option off, the same text is literal.
        const literal = m(`${p}{${x},${y}}${s}`, `${p}{${x},${y}}${s}`, withOptions({ braces: false, dot: true, implicitChildren: false }));
        expect(literal).toBe(true);
        return true;
      }),
    );
  });

  it('P-G8 [5.3] ignoring case is the same as lowering the case of both sides', () => {
    const arbCasePattern = fc.array(fc.constantFrom('a', 'A', 'b', 'B', '*', '?', '/'), { minLength: 1, maxLength: 6 }).map((cs) => cs.join(''));
    const arbCasePath = fc.stringMatching(/^[aAbB/]{0,6}$/);
    fc.assert(
      fc.property(arbCasePattern, arbCasePath, (pattern, path) => {
        const insensitive = withOptions({ caseSensitive: false, dot: true, implicitChildren: false });
        const sensitive = withOptions({ caseSensitive: true, dot: true, implicitChildren: false });
        const parsedA = parseGlob(pattern, insensitive);
        const parsedB = parseGlob(pattern.toLowerCase(), sensitive);
        fc.pre(parsedA.ok && parsedB.ok);
        if (!parsedA.ok || !parsedB.ok) return true;
        return matchGlob(parsedA.glob, path, insensitive) === matchGlob(parsedB.glob, path.toLowerCase(), sensitive);
      }),
    );
  });

  it('P-G9 [5.3] with implicit children, a pattern with no wildcard matches a path exactly when the path is it or starts with it and a slash', () => {
    const arbSeg = fc.stringMatching(/^[ab]{1,2}$/);
    const arbLiteralPath = fc.array(arbSeg, { minLength: 1, maxLength: 3 }).map((s) => s.join('/'));
    const arbAnyPath = fc.stringMatching(/^[ab/]{0,8}$/);
    fc.assert(
      fc.property(arbLiteralPath, fc.oneof(arbAnyPath, arbLiteralPath), (p, path) => {
        const on = withOptions({ dot: true, implicitChildren: true });
        const off = withOptions({ dot: true, implicitChildren: false });
        expect(m(p, path, on)).toBe(path === p || path.startsWith(p + '/'));
        expect(m(p, path, off)).toBe(path === p);
        return true;
      }),
    );
  });

  it('P-G10 [5.3] with dot off, no wildcard pattern matches a path that has a segment starting with a dot, unless the pattern writes that dot', () => {
    const arbDotPath = fc.array(fc.constantFrom('a', 'b', '.a', '.b'), { minLength: 1, maxLength: 4 }).map((s) => s.join('/'));
    const arbWildPattern = fc.array(fc.constantFrom('*', '?', 'a*', '?a', '**', 'b'), { minLength: 1, maxLength: 4 }).map((s) => s.join('/'));
    fc.assert(
      fc.property(arbWildPattern, arbDotPath, (pattern, path) => {
        if (!path.split('/').some((s) => s.startsWith('.'))) return true;
        // Implicit children are off here: what is below a named directory matches whatever its name (see the unit test).
        return m(pattern, path, withOptions({ implicitChildren: false })) === false; // the pattern writes no dot, so it cannot match a dot segment
      }),
    );
  });

  it('[9.2] the oracle generator covers globstar-only, wildcard-only and mixed patterns, and paths of one to five segments (fixed-seed sample)', () => {
    const sample = fc.sample(arbOraclePattern, { numRuns: 300, seed: 20260110 });
    expect(sample.some((p) => p.every((s) => s.kind === 'globstar'))).toBe(true);
    expect(sample.some((p) => p.every((s) => s.kind === 'pieces'))).toBe(true);
    expect(sample.some((p) => p.some((s) => s.kind === 'globstar') && p.some((s) => s.kind === 'pieces'))).toBe(true);
    const paths = fc.sample(arbOraclePath, { numRuns: 100, seed: 3 });
    expect(new Set(paths.map((p) => p.length)).size).toBeGreaterThanOrEqual(4);
  });
});

// --- the options that the probes of 2026-11-23 added (task 34) ---

describe('glob: unanchored patterns', () => {
  const on = withOptions({ unanchored: true, dot: true, implicitChildren: false });
  const off = withOptions({ unanchored: false, dot: true, implicitChildren: false });

  it('[5.3] a pattern with no slash matches at any depth when unanchored is on, and only at the root when it is off (CT-GLOB-003, 008)', () => {
    expect(m('*.json', 'g.json', on)).toBe(true);
    expect(m('*.json', 'sub/h.json', on)).toBe(true);
    expect(m('*.json', 'a/b/c/h.json', on)).toBe(true);
    expect(m('*.json', 'sub/h.json', off)).toBe(false);
    expect(m('*.json', 'g.json', off)).toBe(true);
  });

  it('[5.3] a pattern with a slash stays anchored at the start of the path, with the option on (CT-GLOB-006, 007)', () => {
    expect(m('src/*.ts', 'src/a.ts', on)).toBe(true);
    expect(m('src/*.ts', 'src/sub/b.ts', on)).toBe(false);
    expect(m('src/*.ts', 'x/src/a.ts', on)).toBe(false);
    expect(m('docs/*', 'x/docs/a', on)).toBe(false);
  });

  it('[5.3] a slash anywhere makes it anchored, a trailing one included (CT-GLOB-024, 025)', () => {
    const children = withOptions({ unanchored: true, dot: true, trailingSlash: 'children' });
    expect(m('out/', 'out/a.txt', children)).toBe(true);
    expect(m('out/', 'x/out/a.txt', children)).toBe(false);
    expect(m('out/', 'outx/a.txt', children)).toBe(false);
  });

  it('[5.3] a pattern with no slash and no wildcard still matches what is below it, at any depth, when implicit children are on (CT-GLOB-022, 023)', () => {
    const both = withOptions({ unanchored: true, dot: true, implicitChildren: true });
    expect(m('build', 'build/a.txt', both)).toBe(true);
    expect(m('build', 'build/b/c.txt', both)).toBe(true);
    expect(m('build', 'x/build/c.txt', both)).toBe(true);
    expect(m('build', 'builder/c.txt', both)).toBe(false);
    expect(m('build', 'x/y/build', both)).toBe(true);
  });

  it('[5.3] braces are expanded first, and each alternative is anchored or not by its own slash', () => {
    expect(m('{a,b}.txt', 'x/b.txt', on)).toBe(true);
    expect(m('{a,b/c}.txt', 'x/a.txt', on)).toBe(true);
    expect(m('{a,b/c}.txt', 'x/b/c.txt', on)).toBe(false);
    expect(m('{a,b/c}.txt', 'b/c.txt', on)).toBe(true);
  });

  it('[5.3] a double star on its own matches everything, anchored or not', () => {
    expect(m('**', 'a/b/c', on)).toBe(true);
    expect(m('**', 'a', on)).toBe(true);
  });

  it('[5.3] the dot rule still applies where it is on: an unanchored star does not match a dotfile at any depth', () => {
    const protectedDots = withOptions({ unanchored: true, dot: false, implicitChildren: false });
    expect(m('*.cfg', 'sub/.hidden.cfg', protectedDots)).toBe(false);
    expect(m('*.cfg', 'sub/app.cfg', protectedDots)).toBe(true);
  });

  it('P-G7 [5.3] an unanchored pattern with no slash equals the same pattern after `**/`, anchored, for any path (dots allowed, no implicit children)', () => {
    const word = fc.constantFrom('a', 'b', 'ab', 'a.b', '.a', 'x');
    const arbPat = fc.constantFrom('a', 'b*', '*b', 'a?', '[ab]', '*', 'ab', '*.b', '{a,b}', 'x*');
    const arbPath = fc.array(word, { minLength: 1, maxLength: 5 }).map((s) => s.join('/'));
    fc.assert(
      fc.property(arbPat, arbPath, fc.boolean(), (pattern, path, caseSensitive) => {
        const o = withOptions({ unanchored: true, dot: true, implicitChildren: false, caseSensitive });
        const anchored = withOptions({ unanchored: false, dot: true, implicitChildren: false, caseSensitive });
        expect(m(pattern, path, o)).toBe(m(`**/${pattern}`, path, anchored));
      }),
    );
  });

  it('P-G7 [5.3] a pattern with a slash gives the same answer with the option on and off', () => {
    const arbPat = fc.constantFrom('a/b', 'a/*', '*/b', 'a/**', '**/b', 'a/', '{a,b}/c', 'a/b/');
    const arbPath = fc.array(fc.constantFrom('a', 'b', 'c'), { minLength: 1, maxLength: 4 }).map((s) => s.join('/'));
    fc.assert(
      fc.property(arbPat, arbPath, (pattern, path) => {
        expect(m(pattern, path, withOptions({ unanchored: true }))).toBe(m(pattern, path, withOptions({ unanchored: false })));
      }),
    );
  });
});

describe('glob: dot segments in a pattern', () => {
  const on = withOptions({ dropDotSegments: true, dot: true });
  const off = withOptions({ dropDotSegments: false, dot: true });

  it('[5.3] a leading ./ is dropped when the option is on, and is a literal dot segment that matches nothing when it is off (CT-GLOB-026)', () => {
    expect(m('./tmp/**', 'tmp/a.txt', on)).toBe(true);
    expect(m('./tmp/**', 'tmp/a.txt', off)).toBe(false);
    expect(m('./tmp/**', 'tmpx/a.txt', on)).toBe(false);
  });

  it('[5.3] a . segment inside the pattern is dropped too, and a .. segment is not', () => {
    expect(m('a/./b', 'a/b', on)).toBe(true);
    expect(m('a/../b', 'b', on)).toBe(false);
    expect(m('.hidden', '.hidden', on)).toBe(true);
    expect(m('./.hidden', '.hidden', on)).toBe(true);
  });

  it('[5.3] a pattern that is only a dot segment names the workspace folder: with children on it matches what is below, without it nothing', () => {
    const kids = withOptions({ dropDotSegments: true, dot: true, implicitChildren: true });
    expect(m('.', 'a/b', kids)).toBe(true);
    expect(m('./', 'a/b', withOptions({ dropDotSegments: true, dot: true, trailingSlash: 'children' }))).toBe(true);
    expect(m('.', 'a/b', withOptions({ dropDotSegments: true, dot: true, implicitChildren: false }))).toBe(false);
  });
});
