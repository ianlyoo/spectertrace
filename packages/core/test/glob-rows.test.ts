import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { Mode, Request, Rule, RuleSet, Verdict } from '../src/index.js';
import { conformanceInfo } from '../src/index.js';
import { evaluateWith } from '../src/permissions/evaluate.js';
import { matchGlob, parseGlob } from '../src/permissions/glob.js';
import { normalisePath } from '../src/permissions/path.js';
import { PENDING_PROFILE, PENDING, infoOf } from '../src/permissions/profile.js';
import type { ConformanceProfile, PathPolicy } from '../src/permissions/profile.js';
import { RECORDED_PROFILE } from '../src/permissions/recorded.js';
import { cite, loadTable } from './support/conformance.js';
import type { PathRow } from './support/conformance.js';
import { citationProblems, replayRow } from './support/replay.js';
import { filled, profileWith } from './support/syntheticProfile.js';

const table = loadTable();
const rowsOf = (area: 'GLOB' | 'PATH'): PathRow[] => table.rows.filter((r): r is PathRow => r.area === area);
const policy = (RECORDED_PROFILE.path as { value: PathPolicy }).value;
const globOptions = (RECORDED_PROFILE.glob as { value: Parameters<typeof matchGlob>[2] }).value;

describe('the recorded profile: path and glob (P3)', () => {
  it('[5.15] it cites rows that exist, with the versions that they have', () => {
    expect(citationProblems(RECORDED_PROFILE, table)).toEqual([]);
    expect(RECORDED_PROFILE.path).not.toBe(PENDING);
    expect(RECORDED_PROFILE.glob).not.toBe(PENDING);
  });

  for (const row of rowsOf('GLOB')) {
    it(`${cite(row.id)} ${row.input} against ${row.matchesPatterns.map((m) => `${m.pattern} (${m.matched ? 'matched' : 'did not match'})`).join(', ')}`, () => {
      expect(replayRow(RECORDED_PROFILE, row)).toMatchObject({ status: 'match' });
    });
  }

  for (const row of rowsOf('PATH')) {
    const deferred = row.id === 'CT-PATH-010';
    it(`${cite(row.id)} ${row.input} is named ${row.observedNormalized ?? '(not recorded)'}${deferred ? ' (the pattern uses a feature that no row explains, so the row is deferred)' : ''}`, () => {
      expect(replayRow(RECORDED_PROFILE, row).status).toBe(deferred ? 'deferred' : 'match');
    });
  }

  it('[5.15] every path and pattern row but the tilde pattern replays as a match with the recorded profile', () => {
    const statuses = [...rowsOf('GLOB'), ...rowsOf('PATH')].map((r) => replayRow(RECORDED_PROFILE, r).status);
    expect(statuses.filter((s) => s !== 'match')).toEqual(['deferred']);
  });

  it('[5.15] the profile still says what no row covers: pattern features, trailing slashes, and matching outside the workspace', () => {
    expect(RECORDED_PROFILE.unverifiedFeatures).toEqual(['absolute', 'empty-segment', 'escape', 'parent-segment', 'tilde']);
    expect(policy).toMatchObject({ stripTrailingSlash: null, outsideMatching: 'unrecorded', tilde: 'as-given-outside' });
  });

  it('[5.21] the profile information lists the unverified features, sorted, and the pending profile has none', () => {
    expect(infoOf(RECORDED_PROFILE).unverifiedFeatures).toEqual(['absolute', 'empty-segment', 'escape', 'parent-segment', 'tilde']);
    expect(infoOf(PENDING_PROFILE).unverifiedFeatures).toEqual([]);
    expect(conformanceInfo().unverifiedFeatures).toEqual(['absolute', 'empty-segment', 'escape', 'parent-segment', 'tilde']);
    expect(infoOf({ ...PENDING_PROFILE, unverifiedFeatures: ['tilde', 'absolute'] }).unverifiedFeatures).toEqual(['absolute', 'tilde']);
  });
});

// --- the evaluator says what it does not know ---

const NO_ORIGIN = { toolName: null, toolCallId: null, eventOrder: null } as const;
const req = (over: Partial<Request> = {}): Request => ({ capability: 'fs_write', path: 'README.md', command: null, workspaceRoot: '/workspace/project', origin: NO_ORIGIN, ...over });
const rule = (over: Partial<Rule> = {}): Rule => ({ scope: 'workspace', capability: 'fs_write', match: null, exclude: [], effect: 'ask', position: { line: 1 }, ...over });
const set = (...rules: Rule[]): RuleSet => ({ rules, invalid: [], unmodelled: [] });
// The recorded path and glob, and the synthetic remainder of the profile (invented, so that a verdict can be reached).
const P: ConformanceProfile = profileWith({ path: RECORDED_PROFILE.path, glob: RECORDED_PROFILE.glob, unverifiedFeatures: RECORDED_PROFILE.unverifiedFeatures });
const run = (rules: Rule[], r: Request = req(), mode: Mode = 'interactive', profile = P): Verdict => evaluateWith(profile, set(...rules), r, mode);
const pending = (v: Verdict): string => {
  if (v.status !== 'cannot-assess' || v.code !== 'conformance-pending') throw new Error(`expected conformance-pending, got ${JSON.stringify(v).slice(0, 200)}`);
  return v.reason;
};

describe('the evaluator under the recorded path and glob', () => {
  it('[5.3] a pattern with no slash applies at any depth, a pattern with a slash only from the root, and the rule decides (CT-GLOB-006, 007, 008)', () => {
    const effectOf = (match: string, path: string): Verdict['status'] | string => {
      const v = run([rule({ effect: 'deny', match: [match] })], req({ path }));
      return v.status === 'effect' ? (v.decidedBy === null ? 'default' : v.effect) : v.code;
    };
    expect(effectOf('*.json', 'sub/h.json')).toBe('deny');
    expect(effectOf('src/*.ts', 'src/sub/b.ts')).toBe('default');
    expect(effectOf('src/*.ts', 'src/a.ts')).toBe('deny');
    expect(effectOf('**/*.LOG', 'inner/app.log')).toBe('deny');
    expect(effectOf('*.cfg', '.hidden.cfg')).toBe('deny');
    expect(effectOf('build', 'build/b/c.txt')).toBe('deny');
    expect(effectOf('./tmp/**', 'tmp/a.txt')).toBe('deny');
  });

  it('[5.3] ** matches a dotfile at the root, so Rule B asks on .gitignore and not only because of its own rule', () => {
    const v = run([rule({ scope: 'a', effect: 'allow', match: ['**'] }), rule({ scope: 'b', effect: 'ask', match: ['.gitignore'] })], req({ path: '.gitignore' }));
    expect(v).toMatchObject({ status: 'effect', effect: 'ask' });
    expect(v.status === 'effect' && v.alsoMatched).toHaveLength(1);
  });

  it('[5.10] a path outside the workspace with no rule of its capability goes to the default; with a rule of its capability it is conformance-pending, and a rule of another capability does not matter', () => {
    const outside = req({ path: '/etc/hosts' });
    expect(run([], outside)).toMatchObject({ status: 'effect', decidedBy: null });
    expect(run([rule({ capability: 'fs_read', match: ['**'] })], outside)).toMatchObject({ status: 'effect', decidedBy: null });
    expect(pending(run([rule({ match: ['docs/**'] })], outside))).toMatch(/outside the workspace.*decision P3/);
    expect(pending(run([rule({ match: null })], outside))).toMatch(/outside the workspace/);
    expect(pending(run([rule({ match: ['docs/**'] })], req({ path: '../up.txt' })))).toMatch(/outside the workspace/);
    expect(pending(run([rule({ match: ['docs/**'] })], req({ path: '~/x' })))).toMatch(/outside the workspace/);
  });

  it('[5.10] a path outside the workspace is assessed when the profile records how patterns match it', () => {
    const recorded = profileWith({ path: filled({ ...policy, outsideMatching: 'as-given' }), glob: RECORDED_PROFILE.glob });
    expect(run([rule({ effect: 'deny', match: ['**'] })], req({ path: '/etc/hosts' }), 'interactive', recorded)).toMatchObject({ status: 'effect', effect: 'deny' });
  });

  it('[5.10] each unverified pattern feature gives conformance-pending that names the pattern and the feature, in match and in exclude', () => {
    const cases: [string, RegExp][] = [
      ['/tmp/x/**', /starts with a slash/],
      ['~/x/**', /starts with ~/],
      ['a\\*b', /uses a backslash/],
      ['a//b', /empty segment/],
      ['../x', /has a \.\. segment/],
    ];
    for (const [pattern, text] of cases) {
      const inMatch = pending(run([rule({ match: [pattern] })]));
      expect(inMatch, pattern).toContain(`"${pattern}"`);
      expect(inMatch, pattern).toMatch(text);
      expect(inMatch, pattern).toMatch(/no Conformance row shows how Kiro matches such a pattern \(decision P3\)/);
      expect(pending(run([rule({ match: ['ok'], exclude: [pattern] })])), pattern).toContain(`"${pattern}"`);
    }
  });

  it('[5.10] a verified feature is not held back, and a rule of another capability with an unverified pattern does not matter', () => {
    for (const pattern of ['**', '*.md', 'docs/**', 'q?.txt', '[ab]c', '{x,y}z', '.gitignore', 'out/', './tmp/**', 'build']) {
      expect(run([rule({ match: [pattern] })]).status, pattern).toBe('effect');
    }
    expect(run([rule({ capability: 'fs_read', match: ['/etc/**'] })]).status).toBe('effect');
    expect(run([rule({ capability: 'shell', match: ['~/x'] })]).status).toBe('effect');
  });

  it('[5.9] the reason is the same for any order of the rules and of the patterns', () => {
    const a = rule({ scope: 'a', match: ['~/z', '/q'] });
    const b = rule({ scope: 'b', match: ['x\\y'] });
    const reasons = new Set([run([a, b]), run([b, a]), run([{ ...a, match: ['/q', '~/z'] }, b])].map(pending));
    expect(reasons.size).toBe(1);
    expect([...reasons][0]).toContain('"/q"');
  });

  it('[5.10] a request path that ends in a slash is conformance-pending, naming P3, and a path that does not is not', () => {
    expect(pending(run([rule({ match: ['docs/**'] })], req({ path: 'docs/' })))).toMatch(/ends in a slash.*decision P3/);
    expect(pending(run([], req({ path: 'docs/' })))).toMatch(/ends in a slash/);
    expect(run([rule({ match: ['docs/**'] })], req({ path: 'docs/a' })).status).toBe('effect');
  });

  it('[5.18] a path above the workspace needs the root, and is named from it', () => {
    const v = run([], req({ path: '../x', workspaceRoot: null }));
    expect(v).toMatchObject({ status: 'cannot-assess', code: 'no-workspace-root' });
  });

  it('[5.10] with the glob or path PENDING nothing changes: conformance-pending names the field', () => {
    expect(pending(run([rule()], req(), 'interactive', { ...P, glob: PENDING }))).toMatch(/glob matching \(decision P3\)/);
    expect(pending(run([rule()], req(), 'interactive', { ...P, path: PENDING }))).toMatch(/path normalisation \(decision P3\)/);
  });
});

describe('properties of the recorded dialect', () => {
  const arbPath = fc.array(fc.constantFrom('a', 'b', '.c', 'D', 'e.json'), { minLength: 1, maxLength: 4 }).map((s) => s.join('/'));
  const test = (pattern: string, path: string): boolean => {
    const parsed = parseGlob(pattern, globOptions);
    if (!parsed.ok) throw new Error('pattern');
    return matchGlob(parsed.glob, path, globOptions) === 'match';
  };

  it('[5.3] case does not matter: a path and the same path in capitals match the same patterns', () => {
    fc.assert(fc.property(arbPath, fc.constantFrom('**', '*.json', 'a/*', '**/E.JSON', 'a', '[AB]/*', '{a,b}/**'), (path, pattern) => {
      expect(test(pattern, path)).toBe(test(pattern, path.toUpperCase()));
    }));
  });

  it('[5.3] a pattern with no slash and no wildcard that names a folder matches everything below it, at any depth', () => {
    fc.assert(fc.property(arbPath, arbPath, (above, below) => {
      expect(test('a', `${above}/a/${below}`)).toBe(true);
    }));
  });

  it('[5.1] normalising twice is the same as once, for any path, under the recorded policy (the paths that it can name)', () => {
    const arbRaw = fc.array(fc.constantFrom('a', 'b', '.', '..', '.c', 'e.json'), { minLength: 1, maxLength: 6 }).map((s) => s.join('/'));
    fc.assert(
      fc.property(arbRaw, (raw) => {
        const first = normalisePath(policy, raw, '/workspace/project');
        if (!first.ok) return;
        const again = normalisePath(policy, first.path, '/workspace/project');
        expect(again.ok).toBe(true);
        if (again.ok) expect(again).toEqual(first);
      }),
    );
  });

  it('[5.18] inside depends on the path and the root only, whatever the rewrites', () => {
    const arbRaw = fc.array(fc.constantFrom('a', '..', '.', 'b'), { minLength: 1, maxLength: 5 }).map((s) => s.join('/'));
    fc.assert(
      fc.property(arbRaw, (raw) => {
        const real = normalisePath(policy, raw, '/workspace/project');
        const plain = normalisePath({ ...policy, resolveDotDot: false }, raw, '/workspace/project');
        if (real.ok && plain.ok) expect(real.inside).toBe(plain.inside);
      }),
    );
  });

  it('[5.9] the verdict does not depend on the order of the rules, including the cases that wait', () => {
    const pool = [rule({ scope: 'a', effect: 'deny', match: ['*.json'] }), rule({ scope: 'b', effect: 'allow', match: ['~/x'] }), rule({ scope: 'c', effect: 'ask', match: ['a/**'] }), rule({ scope: 'd', effect: 'ask', match: null })];
    fc.assert(
      fc.property(fc.shuffledSubarray(pool, { minLength: 1 }), fc.constantFrom('a/b.json', '../x', 'z.json', '/abs/x'), (rules, path) => {
        const forward = run(rules, req({ path }));
        const backward = run([...rules].reverse(), req({ path }));
        expect(JSON.stringify(backward)).toBe(JSON.stringify(forward));
      }),
    );
  });
});
