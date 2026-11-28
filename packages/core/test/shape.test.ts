import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { conformanceInfo, lookupCheckedShape, parsePermissions } from '../src/index.js';
import type { Rule } from '../src/index.js';
import { DEFAULT_PROFILE } from '../src/permissions/default.js';
import { DECISIONS, PENDING, PENDING_PROFILE, infoOf, lookupShapeWith, pendingReason } from '../src/permissions/profile.js';
import type { ConformanceProfile, DecisionId } from '../src/permissions/profile.js';
import { readShapeInput, shapeKey, shapeOf } from '../src/permissions/shape.js';
import type { RuleShape } from '../src/permissions/shape.js';
import { arbRule } from './support/arbitraries-rules.js';
import { readText } from './support/files.js';
import { jsonEqual } from './support/jsonEqual.js';
import { SYNTHETIC_TEST_PROFILE, SYNTHETIC_VERSION, filled, profileWith } from './support/syntheticProfile.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const rule = (over: Partial<Rule> = {}): Rule => ({ scope: 'workspace', capability: 'fs_write', match: null, exclude: [], effect: 'ask', position: { line: 2 }, ...over });
const lookup = (r: unknown, profile: ConformanceProfile = SYNTHETIC_TEST_PROFILE) => lookupShapeWith(profile, r);

describe('shapeOf', () => {
  it('[5.22] the recorded rule files have the shapes that the first recording ran', () => {
    const a = parsePermissions(readText(join(root, 'fixtures/synthetic/rules-a.yaml')), 'w').ruleSet.rules;
    const b = parsePermissions(readText(join(root, 'fixtures/synthetic/rules-b.yaml')), 'w').ruleSet.rules;
    expect(a.map(shapeOf)).toEqual([{ capability: 'fs_write', effect: 'ask', match: 'absent', exclude: 'absent' }]);
    expect(b.map(shapeOf)).toEqual([
      { capability: 'fs_write', effect: 'allow', match: ['globstar'], exclude: 'absent' },
      { capability: 'fs_write', effect: 'ask', match: ['dotfile'], exclude: 'absent' },
    ]);
  });

  it('[5.22] a literal pattern is the feature literal, not the absence of one', () => {
    expect(shapeOf(rule({ match: ['README.md'] })).match).toEqual(['literal']);
  });

  it('[5.22] the features of several patterns are united, sorted, and listed once', () => {
    expect(shapeOf(rule({ match: ['**', '.gitignore', '*.ts', 'src/*.ts'] })).match).toEqual(['dotfile', 'globstar', 'star']);
    expect(shapeOf(rule({ match: ['a', 'b'] })).match).toEqual(['literal']);
    expect(shapeOf(rule({ match: ['a', '*'] })).match).toEqual(['literal', 'star']);
  });

  it('[5.22] exclude has the same features, and an empty exclude is the same as none', () => {
    expect(shapeOf(rule({ match: ['**'], exclude: ['docs/**'] }))).toEqual({ capability: 'fs_write', effect: 'ask', match: ['globstar'], exclude: ['globstar'] });
    expect(shapeOf(rule({ exclude: [] })).exclude).toBe('absent');
    expect(shapeOf(rule({ exclude: ['x'] })).exclude).toEqual(['literal']);
  });

  it('[5.22] an absent match is not a match of one pattern: absent and ["**"] are different shapes', () => {
    expect(shapeKey(shapeOf(rule({ match: null })))).not.toBe(shapeKey(shapeOf(rule({ match: ['**'] }))));
  });

  it('[5.22] the key tells shapes apart in every field', () => {
    const base = shapeOf(rule({ match: ['**'] }));
    const others: RuleShape[] = [
      { ...base, capability: 'fs_read' },
      { ...base, effect: 'deny' },
      { ...base, match: ['star'] },
      { ...base, match: 'absent' },
      { ...base, exclude: ['literal'] },
    ];
    for (const other of others) expect(shapeKey(other)).not.toBe(shapeKey(base));
    expect(shapeKey({ ...base })).toBe(shapeKey(base));
  });

  it('[5.22] shape does not depend on scope, line or the order and repeats of patterns', () => {
    const base = shapeOf(rule({ match: ['**', '.x'] }));
    expect(shapeOf(rule({ scope: 'user', position: { line: 99 }, match: ['.x', '**', '.x'] }))).toEqual(base);
  });
});

describe('readShapeInput', () => {
  it('[5.22] a valid rule, and a rule-like object with only its four fields, are read', () => {
    expect(readShapeInput(rule())).toEqual({ capability: 'fs_write', effect: 'ask', match: null, exclude: [] });
    expect(readShapeInput({ capability: 'fs_read', match: ['a'], exclude: [], effect: 'allow' })).toEqual({ capability: 'fs_read', effect: 'allow', match: ['a'], exclude: [] });
  });

  it('[5.22] anything else is not a rule', () => {
    const bad: unknown[] = [
      null, undefined, 5, 'x', [], () => 1,
      {},
      { ...rule(), capability: '' },
      { ...rule(), capability: 5 },
      { ...rule(), effect: 'block' },
      { ...rule(), effect: 'Allow' },
      { ...rule(), match: 'a' },
      { ...rule(), match: [1] },
      { ...rule(), match: undefined },
      { ...rule(), exclude: undefined },
      { ...rule(), exclude: 'a' },
      { ...rule(), exclude: [2] },
    ];
    for (const v of bad) expect(readShapeInput(v), JSON.stringify(v)).toBeNull();
  });

  it('[5.22] an empty match list is a rule (it applies to every path, CT-FILE-002), with the empty union of features, and not the shape of an absent match', () => {
    expect(readShapeInput({ ...rule(), match: [] })).toEqual({ capability: 'fs_write', effect: 'ask', match: [], exclude: [] });
    expect(shapeOf({ capability: 'fs_write', effect: 'ask', match: [], exclude: [] })).toEqual({ capability: 'fs_write', effect: 'ask', match: [], exclude: 'absent' });
    expect(shapeKey(shapeOf({ capability: 'fs_write', effect: 'ask', match: [], exclude: [] }))).not.toBe(shapeKey(shapeOf({ capability: 'fs_write', effect: 'ask', match: null, exclude: [] })));
  });

  it('[5.22] only own properties count, and a throwing getter is not a rule', () => {
    const inherited = Object.create(rule());
    expect(readShapeInput(inherited)).toBeNull();
    const hostile = { ...rule() };
    Object.defineProperty(hostile, 'effect', { enumerable: true, get() { throw new Error('boom'); } });
    expect(readShapeInput(hostile)).toBeNull();
  });
});

describe('lookupCheckedShape', () => {
  it('[5.22] a rule whose whole shape is listed is checked, with the Kiro versions and the rows of that entry', () => {
    const r = lookup(rule());
    expect(r).toEqual({ checked: true, shape: { capability: 'fs_write', effect: 'ask', match: 'absent', exclude: 'absent' }, versions: [SYNTHETIC_VERSION], rows: ['SYN-001'] });
    const dot = lookup(rule({ match: ['.gitignore'] }));
    expect(dot).toMatchObject({ checked: true, versions: ['synthetic 0.1', SYNTHETIC_VERSION], rows: ['SYN-002', 'SYN-003'] });
  });

  it('[5.22] the answer holds copies: changing it does not change the profile', () => {
    const r = lookup(rule());
    if (!r.checked) throw new Error('expected a checked shape');
    (r.versions as string[]).push('x');
    (r.rows as string[]).push('y');
    expect(lookup(rule())).toMatchObject({ versions: [SYNTHETIC_VERSION], rows: ['SYN-001'] });
  });

  it('[5.22] a shape that differs in one feature, the effect or the exclude is not in the profile', () => {
    expect(lookup(rule({ match: ['**'], effect: 'allow' }))).toMatchObject({ checked: true });
    expect(lookup(rule({ match: ['**', '.x'], effect: 'allow' }))).toMatchObject({ checked: false, reason: 'not-in-profile' }); // one feature more
    expect(lookup(rule({ match: ['*'], effect: 'allow' }))).toMatchObject({ checked: false, reason: 'not-in-profile' }); // star is not globstar
    expect(lookup(rule({ match: ['**'], effect: 'ask' }))).toMatchObject({ checked: false, reason: 'not-in-profile' }); // another effect
    expect(lookup(rule({ match: ['**'], effect: 'allow', exclude: ['docs'] }))).toMatchObject({ checked: false, reason: 'not-in-profile' });
    expect(lookup(rule({ match: ['README.md'] }))).toMatchObject({ checked: false, reason: 'not-in-profile' }); // a literal was not run
    expect(lookup(rule({ capability: 'fs_read' }))).toMatchObject({ checked: false, reason: 'not-in-profile' });
  });

  it('[5.22] a rule that is not checked still gets its shape back, so that an app can say what is missing', () => {
    const r = lookup(rule({ match: ['src/*.ts'] }));
    expect(r).toEqual({ checked: false, shape: { capability: 'fs_write', effect: 'ask', match: ['star'], exclude: 'absent' }, reason: 'not-in-profile' });
  });

  it('[5.22] a capability that Core does not model is never checked, even if a shape for it were listed', () => {
    const listed = profileWith({ checkedShapes: [{ shape: { capability: 'shell', effect: 'allow', match: ['literal'], exclude: 'absent' }, versions: ['v'], rows: ['r'] }] });
    const r = lookup(rule({ capability: 'shell', effect: 'allow', match: ['git status'] }), listed);
    expect(r).toMatchObject({ checked: false, reason: 'capability-not-modelled', shape: { capability: 'shell' } });
  });

  it('[5.22] a value that is not a rule is not-a-rule, with no shape', () => {
    for (const v of [null, undefined, 5, 'rule', {}, [], { capability: 'fs_write' }]) {
      expect(lookup(v), JSON.stringify(v)).toEqual({ checked: false, shape: null, reason: 'not-a-rule' });
    }
  });

  it('[5.22] the public lookup uses the profile of this build: an fs_write ask with no match is checked (CT-HEADLESS-001 to 004), an fs_read rule is not', () => {
    expect(lookupCheckedShape(rule())).toEqual({
      checked: true,
      shape: { capability: 'fs_write', effect: 'ask', match: 'absent', exclude: 'absent' },
      versions: ['kiro-cli 3.5.0'],
      rows: ['CT-HEADLESS-001', 'CT-HEADLESS-002', 'CT-HEADLESS-003', 'CT-HEADLESS-004'],
    });
    expect(lookupCheckedShape(rule({ capability: 'fs_read' }))).toMatchObject({ checked: false, reason: 'not-in-profile' });
    expect(lookupCheckedShape(rule({ effect: 'evaluate' }))).toMatchObject({ checked: false, reason: 'not-in-profile' });
    expect(lookupCheckedShape(rule({ match: [] }))).toMatchObject({ checked: false, reason: 'not-in-profile' });
    expect(lookupCheckedShape(rule({ capability: 'shell' }))).toMatchObject({ checked: false, reason: 'capability-not-modelled' });
    expect(lookupCheckedShape(null as never)).toEqual({ checked: false, shape: null, reason: 'not-a-rule' });
    expect(lookupShapeWith(DEFAULT_PROFILE, rule())).toEqual(lookupCheckedShape(rule()));
  });

  it('[5.22] the answer is plain data', () => {
    for (const r of [lookup(rule()), lookup(rule({ match: ['*'] })), lookup(null)]) expect(jsonEqual(JSON.parse(JSON.stringify(r)), r)).toBe(true);
  });
});

describe('conformanceInfo', () => {
  it('[5.21] the profile of this build has nothing pending, the two Kiro versions of its rows, and six checked shapes', () => {
    const info = conformanceInfo();
    expect(info.pending).toEqual([]);
    expect(info.versions).toEqual(['Kiro IDE 1.5.11', 'kiro-cli 3.5.0']);
    expect(info.checkedShapes).toBe(6);
  });

  it('[5.21] with nothing recorded: no versions, no checked shapes, all nine fields of the eight decisions pending, in order', () => {
    const info = infoOf(PENDING_PROFILE);
    expect(info.versions).toEqual([]);
    expect(info.checkedShapes).toBe(0);
    expect(info.pending.map((p) => [p.decision, p.field])).toEqual([
      ['P1', 'noMatch'], ['P2', 'scopes'], ['P3', 'path'], ['P3', 'glob'], ['P4', 'tools'], ['P5', 'headlessEvaluate'], ['P6', 'headlessDeny'], ['P7', 'layout'], ['P8', 'invalidRules'],
    ]);
    for (const p of info.pending) expect(p.summary.length).toBeGreaterThan(10);
  });

  it('[5.21] every decision P1 to P8 is covered by a field', () => {
    const ids: DecisionId[] = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8'];
    expect([...new Set(DECISIONS.map((d) => d.id))]).toEqual(ids);
    expect(DECISIONS.map((d) => d.field)).toEqual(['noMatch', 'scopes', 'path', 'glob', 'tools', 'headlessEvaluate', 'headlessDeny', 'layout', 'invalidRules']);
  });

  it('[5.21] each call gives a new object, so changing one does not change the next', () => {
    const a = conformanceInfo();
    (a.versions as string[]).push('x');
    (a.pending as unknown[]).length = 0;
    expect(conformanceInfo().versions).toEqual(['Kiro IDE 1.5.11', 'kiro-cli 3.5.0']);
    expect(conformanceInfo().checkedShapes).toBe(6);
    expect(conformanceInfo()).not.toBe(conformanceInfo());
  });

  it('[5.21] a complete profile has nothing pending, and lists the versions of its fields and of its checked shapes, sorted, once each', () => {
    const info = infoOf(SYNTHETIC_TEST_PROFILE);
    expect(info.pending).toEqual([]);
    expect(info.versions).toEqual(['synthetic 0.0', 'synthetic 0.1']);
    expect(info.checkedShapes).toBe(3);
  });

  it('[5.21] a partly filled profile lists what is left, and the versions of what is filled', () => {
    const profile: ConformanceProfile = {
      ...PENDING_PROFILE,
      noMatch: { value: { fs_read: { inside: 'allow', outside: 'ask' } }, rows: ['CT-NOMATCH-001'], versions: ['kiro-cli 3.5.0'] },
      scopes: { value: null, rows: ['CT-SCOPE-001'], versions: ['Kiro IDE 1.5.11', 'kiro-cli 3.5.0'] },
    };
    const info = infoOf(profile);
    expect(info.versions).toEqual(['Kiro IDE 1.5.11', 'kiro-cli 3.5.0']);
    expect(info.pending.map((p) => p.decision)).toEqual(['P3', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8']);
    expect(info.checkedShapes).toBe(0);
  });

  it('[5.21] the information is plain data', () => {
    for (const info of [conformanceInfo(), infoOf(SYNTHETIC_TEST_PROFILE)]) expect(jsonEqual(JSON.parse(JSON.stringify(info)), info)).toBe(true);
  });

  it('[5.10] the reason for a pending field names it and its decision', () => {
    expect(pendingReason(['noMatch'])).toBe('the verdict needs Kiro behaviour that is not recorded yet: the default when no rule applies, for each capability inside and outside the workspace (decision P1)');
    expect(pendingReason(['tools', 'headlessEvaluate'])).toMatch(/the tool table.*\(decision P4\); what an evaluate effect does in a headless run \(decision P5\)$/);
  });
});

describe('shape and information: properties', () => {
  // Patterns whose features are known, so that the expectation can be written down without the engine.
  const POOL: [string, string][] = [['**', 'globstar'], ['.gitignore', 'dotfile'], ['README.md', 'literal'], ['*.ts', 'star'], ['src/**/*.ts', 'globstar,star']];
  const arbPatterns = fc.array(fc.constantFrom(...POOL), { minLength: 1, maxLength: 3 });
  const featuresOf = (ps: [string, string][]): string[] => [...new Set(ps.flatMap(([, f]) => f.split(',')))].sort();

  it('P-14 [5.22] a rule is checked exactly when its shape is one of the three listed, whatever its scope, line, and the order and repeats of its patterns', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('fs_write', 'fs_read'),
        fc.constantFrom<Rule['effect']>('allow', 'ask', 'deny', 'evaluate'),
        fc.option(arbPatterns, { nil: null }),
        fc.constantFrom('workspace', 'user', 'A'),
        fc.integer({ min: 1, max: 99 }),
        (capability, effect, patterns, scope, line) => {
          const r = rule({ capability, effect, match: patterns === null ? null : patterns.map(([p]) => p), scope, position: { line } });
          const features = patterns === null ? null : featuresOf(patterns);
          const listed =
            capability === 'fs_write' &&
            ((effect === 'ask' && features === null) ||
              (effect === 'allow' && features !== null && features.join() === 'globstar') ||
              (effect === 'ask' && features !== null && features.join() === 'dotfile'));
          expect(lookup(r).checked).toBe(listed);
          return true;
        },
      ),
    );
  });

  it('P-14b [5.22] two rules with equal shapes get equal answers; the answer is the same for a permuted and repeated copy', () => {
    fc.assert(
      fc.property(arbRule, fc.nat({ max: 3 }), (r, extra) => {
        const copy: Rule = { ...r, scope: r.scope + '!', position: { line: r.position.line + 7 }, match: r.match === null ? null : [...r.match].reverse().concat(r.match.slice(0, extra)), exclude: [...r.exclude].reverse() };
        const strip = (l: ReturnType<typeof lookup>) => jsonEqual(l, lookup(copy));
        return strip(lookup(r)) && jsonEqual(shapeOf(r), shapeOf(copy));
      }),
    );
  });

  it('P-14c [5.22] the lookup never throws for any value and any profile list, and a checked answer always carries a shape that is listed', () => {
    fc.assert(
      fc.property(fc.anything(), (v) => {
        const a = lookupCheckedShape(v as never);
        const b = lookup(v);
        expect(typeof a.checked).toBe('boolean');
        expect(typeof b.checked).toBe('boolean');
        if (b.checked) expect(SYNTHETIC_TEST_PROFILE.checkedShapes.some((e) => shapeKey(e.shape) === shapeKey(b.shape))).toBe(true);
        expect(a.checked).toBe(false);
        return true;
      }),
    );
  });

  it('P-14d [5.21] the information agrees with an independent reading of the profile: pending are the PENDING fields in order, versions are the sorted union', () => {
    const fields = ['noMatch', 'scopes', 'path', 'glob', 'tools', 'headlessEvaluate', 'headlessDeny', 'layout', 'invalidRules'] as const;
    const arbVersion = fc.constantFrom('v1', 'v2', 'v3');
    fc.assert(
      fc.property(
        fc.array(fc.option(fc.array(arbVersion, { maxLength: 2 }), { nil: null }), { minLength: 9, maxLength: 9 }),
        fc.array(fc.array(arbVersion, { maxLength: 2 }), { maxLength: 3 }),
        (perField, perShape) => {
          const profile: Record<string, unknown> = { ...PENDING_PROFILE };
          fields.forEach((field, i) => {
            const v = perField[i];
            profile[field] = v === null || v === undefined ? PENDING : { value: field === 'noMatch' ? {} : null, rows: ['r'], versions: v };
          });
          profile['checkedShapes'] = perShape.map((versions, i) => ({ shape: { capability: 'fs_write', effect: 'ask', match: 'absent', exclude: 'absent' }, versions, rows: [`r${i}`] }));
          const info = infoOf(profile as unknown as ConformanceProfile);
          const expectedPending = fields.filter((_, i) => perField[i] === null).map((f) => f);
          expect(info.pending.map((p) => p.field)).toEqual(expectedPending);
          const all = [...perField.flatMap((v) => v ?? []), ...perShape.flat()];
          expect(info.versions).toEqual([...new Set(all)].sort());
          expect(info.checkedShapes).toBe(perShape.length);
          return true;
        },
      ),
    );
  });

  it('[9.2] the pattern pool covers every case of the lookup property (fixed-seed sample)', () => {
    const samples = fc.sample(arbPatterns, { numRuns: 200, seed: 20260113 }).map(featuresOf);
    expect(samples.some((f) => f.join() === 'globstar')).toBe(true);
    expect(samples.some((f) => f.join() === 'dotfile')).toBe(true);
    expect(samples.some((f) => f.length > 1)).toBe(true);
    expect(filled(1).rows).toEqual(['SYN-001']);
  });
});
