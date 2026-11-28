import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { normalisePath } from '../src/permissions/path.js';
import type { PathPolicy } from '../src/permissions/profile.js';
import { SYNTHETIC_TEST_PROFILE } from './support/syntheticProfile.js';

// The policies below are invented to test the mechanism. They are NOT Kiro's behaviour (decision P3 is pending).
const ALL = (SYNTHETIC_TEST_PROFILE.path as { value: PathPolicy }).value;
const policy = (over: Partial<PathPolicy>): PathPolicy => ({ ...ALL, ...over });
const ROOT = '/workspace/project';

function ok(p: PathPolicy, raw: string, root: string | null = ROOT): { path: string; inside: boolean } {
  const r = normalisePath(p, raw, root);
  if (!r.ok) throw new Error(`expected ok, got ${r.code}: ${r.reason}`);
  return { path: r.path, inside: r.inside };
}
function bad(p: PathPolicy, raw: string, root: string | null = ROOT) {
  const r = normalisePath(p, raw, root);
  if (r.ok) throw new Error(`expected a failure, got ${r.path}`);
  return r;
}

describe('normalisePath: rewrites (all on)', () => {
  const table: [string, string, boolean][] = [
    ['README.md', 'README.md', true],
    ['./README.md', 'README.md', true],
    ['a/./b', 'a/b', true],
    ['a//b', 'a/b', true],
    ['a/b/', 'a/b', true],
    ['a/b//', 'a/b', true],
    ['a/../b', 'b', true],
    ['a/b/../../c', 'c', true],
    ['../x', '/workspace/x', false],
    ['a/../../x', '/workspace/x', false],
    ['../../x', '/x', false],
    ['../../../x', '/x', false],
    ['.hidden', '.hidden', true],
    ['/workspace/project/src/a.ts', 'src/a.ts', true],
    ['/workspace/project//src/./a.ts', 'src/a.ts', true],
    ['/workspace/project/src/../a.ts', 'a.ts', true],
    ['/workspace/project/src/', 'src', true],
    ['/workspace/./project/a', 'a', true],
    ['/workspace/project/../other/a', '/workspace/other/a', false],
    ['/workspace/projectx/a', '/workspace/projectx/a', false],
    ['/workspace/proj', '/workspace/proj', false],
    ['/etc/passwd', '/etc/passwd', false],
    ['/../etc', '/etc', false],
    ['/', '/', false],
  ];
  for (const [raw, path, inside] of table) {
    it(`[5.1] ${JSON.stringify(raw)} is ${JSON.stringify(path)}, ${inside ? 'inside' : 'outside'}`, () => {
      expect(ok(ALL, raw)).toEqual({ path, inside });
    });
  }

  it('[5.18] the root may be written with a trailing slash, dots or doubled slashes', () => {
    for (const root of ['/workspace/project/', '/workspace//project', '/workspace/./project', '/workspace/x/../project']) {
      expect(ok(ALL, '/workspace/project/a', root), root).toEqual({ path: 'a', inside: true });
    }
  });

  it('[5.18] a root that is only a prefix of a name is not a root of it', () => {
    expect(ok(ALL, '/workspace/project-two/a')).toEqual({ path: '/workspace/project-two/a', inside: false });
  });
});

describe('normalisePath: the root itself', () => {
  it('[5.18] a path that names the workspace root has no rule form and is bad-path', () => {
    for (const raw of ['/workspace/project', '/workspace/project/', '/workspace/project/.', '.', './', 'a/..']) {
      const r = bad(ALL, raw);
      expect(r.code, raw).toBe('bad-path');
      expect(r.reason, raw).toMatch(/workspace root itself/);
    }
  });
});

describe('normalisePath: the workspace root is needed for an absolute path', () => {
  it('[5.18] an absolute path with no root is no-workspace-root, with an empty root too', () => {
    for (const root of [null, '']) {
      const r = bad(ALL, '/etc/passwd', root);
      expect(r.code).toBe('no-workspace-root');
      expect(r.reason).toMatch(/no workspace root/);
    }
  });

  it('[5.18] a root that is not an absolute path is no-workspace-root, for any path', () => {
    expect(bad(ALL, 'a', 'workspace').code).toBe('no-workspace-root');
    expect(bad(ALL, '/a', 'C:\\ws').code).toBe('no-workspace-root');
  });

  it('[5.18] a relative path needs no root and is inside', () => {
    expect(ok(ALL, 'a/b', null)).toEqual({ path: 'a/b', inside: true });
    expect(bad(ALL, '../a', null).code).toBe('no-workspace-root');
  });
});

describe('normalisePath: paths that need what a request does not carry', () => {
  it('[5.1] "~" is bad-path when the policy cannot expand it, and an ordinary character when it is literal', () => {
    for (const raw of ['~', '~/a', '~user/a', '~a']) {
      expect(bad(ALL, raw).code, raw).toBe('bad-path');
      expect(ok(policy({ tilde: 'literal' }), raw), raw).toEqual({ path: raw, inside: true });
    }
    expect(ok(ALL, 'a/~b')).toEqual({ path: 'a/~b', inside: true });
  });

  it('[5.1] Windows-style paths are bad-path', () => {
    for (const raw of ['C:\\x', 'c:/x', 'C:', '\\x', '\\\\host\\share']) expect(bad(ALL, raw).code, raw).toBe('bad-path');
  });
});

describe('normalisePath: what the probes of 2026-11-23 showed (task 34)', () => {
  const REAL = policy({ stripTrailingSlash: null, tilde: 'as-given-outside', outsideMatching: 'unrecorded' });

  it('[5.1] a path that leaves the workspace through .. is named as an absolute path next to it, and is outside (CT-PATH-008)', () => {
    expect(ok(REAL, '../probe-outside.txt')).toEqual({ path: '/workspace/probe-outside.txt', inside: false });
    expect(ok(REAL, 'docs/../../x/./y')).toEqual({ path: '/workspace/x/y', inside: false });
  });

  it('[5.18] naming such a path needs the root: without one it is no-workspace-root, and with the option off it is kept as written', () => {
    expect(bad(REAL, '../x', null).code).toBe('no-workspace-root');
    expect(ok(policy({ resolveDotDot: false }), '../x', null)).toEqual({ path: '../x', inside: false });
  });

  it('[5.1] a path that starts with ~ is kept exactly as given, and is outside the workspace (CT-PATH-009, 010)', () => {
    for (const raw of ['~/kiro-probe-home.txt', '~/a/../b', '~/a//b/', '~', '~user/x']) {
      expect(ok(REAL, raw, null), raw).toEqual({ path: raw, inside: false });
      expect(ok(REAL, raw), raw).toEqual({ path: raw, inside: false });
    }
  });

  it('[5.1] a ~ in the middle of a path is an ordinary character (CT-PATH-009 is about a leading one)', () => {
    expect(ok(REAL, 'a/~b')).toEqual({ path: 'a/~b', inside: true });
  });

  it('[5.18] a path that ends in a slash has no recorded rewrite: it is `unrecorded`, with a reason that names decision P3, and a lone slash is an absolute path as before', () => {
    for (const raw of ['docs/', 'a/b//', '/workspace/project/src/']) {
      const r = bad(REAL, raw);
      expect(r.code, raw).toBe('unrecorded');
      expect(r.reason, raw).toMatch(/ends in a slash.*decision P3/);
    }
    expect(ok(REAL, '/')).toEqual({ path: '/', inside: false });
    expect(ok(REAL, 'docs/a.txt')).toEqual({ path: 'docs/a.txt', inside: true });
  });

  it('[5.1] the recorded rewrites together: ./, //, .. inside, absolute inside (CT-PATH-004 to 007)', () => {
    expect(ok(REAL, './docs/a.txt')).toEqual({ path: 'docs/a.txt', inside: true });
    expect(ok(REAL, 'docs/../docs/b.txt')).toEqual({ path: 'docs/b.txt', inside: true });
    expect(ok(REAL, '/workspace/project/docs/c.txt')).toEqual({ path: 'docs/c.txt', inside: true });
    expect(ok(REAL, 'docs//d.txt')).toEqual({ path: 'docs/d.txt', inside: true });
  });

  it('[5.1] an absolute path outside the workspace is named as given (CT-PATH-003)', () => {
    expect(ok(REAL, '/workspace/outside.txt')).toEqual({ path: '/workspace/outside.txt', inside: false });
  });
});

describe('normalisePath: each rewrite is a policy option', () => {
  it('[5.1] relativeToRoot off: an absolute path stays absolute, and is still inside', () => {
    expect(ok(policy({ relativeToRoot: false }), '/workspace/project/a')).toEqual({ path: '/workspace/project/a', inside: true });
    expect(ok(policy({ relativeToRoot: false }), '/workspace/project')).toEqual({ path: '/workspace/project', inside: true });
  });

  it('[5.1] dropDotSegments off keeps "." segments', () => {
    expect(ok(policy({ dropDotSegments: false }), './a/./b')).toEqual({ path: './a/./b', inside: true });
    expect(ok(policy({ dropDotSegments: false }), '/workspace/project/./a')).toEqual({ path: './a', inside: true });
  });

  it('[5.1] resolveDotDot off keeps ".." segments, and inside is still read from the resolved path', () => {
    const p = policy({ resolveDotDot: false });
    expect(ok(p, 'a/../b')).toEqual({ path: 'a/../b', inside: true });
    expect(ok(p, '../x')).toEqual({ path: '../x', inside: false });
    expect(ok(p, 'a/../../x')).toEqual({ path: 'a/../../x', inside: false });
    expect(ok(p, '/workspace/project/a/../b')).toEqual({ path: 'a/../b', inside: true });
  });

  it('[5.1] an absolute path whose kept form does not start with the root stays absolute, and is inside', () => {
    const p = policy({ resolveDotDot: false });
    expect(ok(p, '/workspace/other/../project/a')).toEqual({ path: '/workspace/other/../project/a', inside: true });
  });

  it('[5.1] collapseSeparators off keeps doubled slashes', () => {
    const p = policy({ collapseSeparators: false });
    expect(ok(p, 'a//b')).toEqual({ path: 'a//b', inside: true });
    expect(ok(p, 'a//b//')).toEqual({ path: 'a//b/', inside: true });
    expect(ok(policy({ collapseSeparators: false, stripTrailingSlash: false }), 'a//b//')).toEqual({ path: 'a//b//', inside: true });
  });

  it('[5.1] stripTrailingSlash off keeps one trailing slash, and collapses the rest when separators collapse', () => {
    const p = policy({ stripTrailingSlash: false });
    expect(ok(p, 'a/b/')).toEqual({ path: 'a/b/', inside: true });
    expect(ok(p, 'a/b//')).toEqual({ path: 'a/b/', inside: true });
    expect(ok(p, '/workspace/project/src/')).toEqual({ path: 'src/', inside: true });
    expect(ok(p, 'a/b')).toEqual({ path: 'a/b', inside: true });
  });

  it('[5.1] with every rewrite off the path is given back as it is', () => {
    const off = policy({ relativeToRoot: false, dropDotSegments: false, resolveDotDot: false, collapseSeparators: false, stripTrailingSlash: false });
    for (const raw of ['a/./b/../c//d/', './x', '/workspace/project/a/', '../x']) expect(ok(off, raw).path, raw).toBe(raw);
  });
});

// A path made of the segments that the rewrites act on.
const arbSegment = fc.constantFrom('a', 'b', 'c', '.', '..', '', '.d');
const arbRaw = fc.tuple(fc.boolean(), fc.array(arbSegment, { minLength: 1, maxLength: 7 })).map(([abs, segs]) => (abs ? '/' : '') + segs.join('/'));
const arbPolicy: fc.Arbitrary<PathPolicy> = fc.record({
  relativeToRoot: fc.boolean(),
  dropDotSegments: fc.boolean(),
  resolveDotDot: fc.boolean(),
  collapseSeparators: fc.boolean(),
  stripTrailingSlash: fc.boolean(),
  tilde: fc.constantFrom<'literal' | 'unsupported' | 'as-given-outside'>('literal', 'unsupported', 'as-given-outside'),
  outsideMatching: fc.constantFrom<'as-given' | 'unrecorded'>('as-given', 'unrecorded'),
});
const arbRoot = fc.constantFrom<string | null>(null, '', ROOT, '/', '/a', '/a/b', 'rel');

describe('normalisePath: properties', () => {
  it('[5.16] never throws, and says inside or outside whenever it succeeds, for any text and policy', () => {
    fc.assert(
      fc.property(arbPolicy, fc.string({ unit: 'binary-ascii', maxLength: 30 }), arbRoot, (p, raw, root) => {
        const r = normalisePath(p, raw, root);
        if (r.ok) {
          expect(typeof r.path).toBe('string');
          expect(r.path).not.toBe('');
          expect(typeof r.inside).toBe('boolean');
        } else {
          expect(['bad-path', 'no-workspace-root']).toContain(r.code);
          expect(r.reason.length).toBeGreaterThan(0);
        }
      }),
    );
  });

  it('[5.18] inside depends on the path and the root only, never on the policy', () => {
    fc.assert(
      fc.property(arbPolicy, arbPolicy, arbRaw, arbRoot, (p, q, raw, root) => {
        const a = normalisePath(p, raw, root);
        const b = normalisePath(q, raw, root);
        if (a.ok && b.ok) expect(a.inside).toBe(b.inside);
      }),
    );
  });

  it('[5.18] a relative path is outside exactly when its ".." segments climb above the start (independent count)', () => {
    fc.assert(
      fc.property(arbPolicy, fc.array(arbSegment, { minLength: 1, maxLength: 7 }), (p, segs) => {
        const raw = segs.join('/');
        fc.pre(!raw.startsWith('/'));
        let depth = 0;
        let minDepth = 0;
        for (const s of segs) {
          if (s === '..') depth--;
          else if (s !== '' && s !== '.') depth++;
          minDepth = Math.min(minDepth, depth);
        }
        const r = normalisePath(p, raw, ROOT);
        if (r.ok) expect(r.inside).toBe(minDepth >= 0);
      }),
    );
  });

  it('[5.1] with every rewrite on, a result is stable: normalising it again gives the same path', () => {
    fc.assert(
      fc.property(arbRaw, (raw) => {
        const first = normalisePath(ALL, raw, ROOT);
        if (!first.ok) return;
        const second = normalisePath(ALL, first.path, ROOT);
        expect(second.ok).toBe(true);
        if (second.ok) {
          expect(second.path).toBe(first.path);
          expect(second.inside).toBe(first.inside);
        }
      }),
    );
  });

  it('[5.1] with every rewrite on, a result has no "." or empty segment, and no ".." unless it is outside', () => {
    fc.assert(
      fc.property(arbRaw, (raw) => {
        const r = normalisePath(ALL, raw, ROOT);
        if (!r.ok || r.path === '/') return;
        const segs = r.path.split('/').slice(r.path.startsWith('/') ? 1 : 0);
        expect(segs).not.toContain('.');
        expect(segs).not.toContain('');
        if (r.inside) expect(segs).not.toContain('..');
      }),
    );
  });
});
