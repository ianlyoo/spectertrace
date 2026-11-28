import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { evaluate as publicEvaluate } from '../src/index.js';
import type { CannotAssessCode, Request, RuleSet, Verdict } from '../src/index.js';
import { evaluateWith } from '../src/permissions/evaluate.js';
import { DEFAULT_PROFILE } from '../src/permissions/default.js';
import { PENDING, PENDING_PROFILE } from '../src/permissions/profile.js';
import { arbMode, arbRequest, arbRuleSetWithExtras } from './support/arbitraries-rules.js';
import { deepFreeze } from './support/deepFreeze.js';
import { jsonEqual } from './support/jsonEqual.js';
import { SYNTHETIC_TEST_PROFILE, filled, profileWith } from './support/syntheticProfile.js';
import { ENGINE } from './support/globOptions.js';

// The tests of this file are about the evaluator while nothing is recorded: they run it under the pending profile. The public
// evaluate uses the profile of this build (the last describe, and samples.test.ts for the Incident).
const evaluate = (ruleSet: RuleSet, request: Request, mode: 'interactive' | 'headless'): Verdict => evaluateWith(PENDING_PROFILE, ruleSet, request, mode);
const NO_ORIGIN = { toolName: null, toolCallId: null, eventOrder: null } as const;
const req = (over: Partial<Request> = {}): Request => ({ capability: 'fs_write', path: 'README.md', command: null, workspaceRoot: '/workspace/project', origin: NO_ORIGIN, ...over });
const empty: RuleSet = { rules: [], invalid: [], unmodelled: [] };
const flagged: RuleSet = { rules: [], invalid: [{ line: 3, reason: 'x' }], unmodelled: [{ kind: 'policies', line: 1, key: 'policies', reason: 'x' }] };

function cannotAssess(v: Verdict): Extract<Verdict, { status: 'cannot-assess' }> {
  if (v.status !== 'cannot-assess') throw new Error(`expected cannot-assess, got ${v.status}`);
  return v;
}

// A verdict has the shape of the type: used by the properties that cannot name a particular code.
function wellFormed(v: unknown): boolean {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  if (typeof o['invalidRulesPresent'] !== 'boolean' || typeof o['unmodelledPresent'] !== 'boolean') return false;
  if (typeof o['reason'] !== 'string' || (o['reason'] as string).length === 0) return false;
  if (o['status'] === 'cannot-assess') return typeof o['code'] === 'string';
  return o['status'] === 'effect' && typeof o['effect'] === 'string';
}

describe('evaluate: shell is deferred', () => {
  it('[6.1] every shell request is cannot-assess with the code shell-deferred, in both modes, and the reason cites Requirement 6', () => {
    for (const mode of ['interactive', 'headless'] as const) {
      for (const r of [req({ capability: 'shell', path: null, command: 'git status' }), req({ capability: 'shell', path: 'x', command: null }), req({ capability: 'shell', path: null, command: null })]) {
        const v = cannotAssess(evaluate(empty, r, mode));
        expect(v.code).toBe('shell-deferred');
        expect(v.reason).toMatch(/Requirement 6/);
        expect(v.reason).toMatch(/later requirement/);
      }
    }
  });

  it('[6.1] shell wins over every later check: no path, a bad path and a pending profile do not change the code', () => {
    expect(cannotAssess(evaluate(empty, req({ capability: 'shell', path: '' }), 'interactive')).code).toBe('shell-deferred');
    expect(cannotAssess(evaluate(empty, req({ capability: 'shell', path: 'a\u0000' }), 'headless')).code).toBe('shell-deferred');
    expect(cannotAssess(evaluateWith(SYNTHETIC_TEST_PROFILE, empty, req({ capability: 'shell' }), 'interactive')).code).toBe('shell-deferred');
  });
});

describe('evaluate: capabilities that are not modelled', () => {
  it('[5.11] the capability is named in the reason, with what Core does evaluate', () => {
    for (const capability of ['web_fetch', 'web_search', 'mcp', 'subagent', 'all', 'FS_READ', 'fs_read ', 'fs-write', 'x']) {
      const v = cannotAssess(evaluate(empty, req({ capability }), 'interactive'));
      expect(v.code, capability).toBe('unsupported-capability');
      expect(v.reason, capability).toContain(`"${capability}"`);
      expect(v.reason).toMatch(/fs_read and fs_write only/);
    }
  });

  it('[5.11] the capability is checked before the path: a request without a path for web_fetch is still unsupported', () => {
    expect(cannotAssess(evaluate(empty, req({ capability: 'web_fetch', path: null }), 'interactive')).code).toBe('unsupported-capability');
    expect(cannotAssess(evaluate(empty, req({ capability: 'web_fetch', path: '' }), 'interactive')).code).toBe('unsupported-capability');
  });

  it('[5.11] the modelled capabilities are the ones of the profile', () => {
    const profile = profileWith({ capabilities: ['fs_read'] });
    expect(cannotAssess(evaluateWith(profile, empty, req({ capability: 'fs_write' }), 'interactive')).code).toBe('unsupported-capability');
    const read = evaluateWith(profile, empty, req({ capability: 'fs_read' }), 'interactive');
    expect(read.status === 'cannot-assess' && read.code === 'unsupported-capability').toBe(false);
  });
});

describe('evaluate: the path', () => {
  it('[5.12] a request with no path is cannot-assess with no-path, whether the field is null or missing', () => {
    expect(cannotAssess(evaluate(empty, req({ path: null }), 'interactive'))).toMatchObject({ code: 'no-path', reason: 'the request has no path' });
    const missing = { capability: 'fs_read', command: null } as unknown as Request;
    expect(cannotAssess(evaluate(empty, missing, 'interactive')).code).toBe('no-path');
  });

  it('[5.12] an empty path, or a path with a NUL character, is bad-path', () => {
    for (const path of ['', 'a\u0000b', '\u0000', '/x/\u0000']) {
      const v = cannotAssess(evaluate(empty, req({ path }), 'headless'));
      expect(v.code, JSON.stringify(path)).toBe('bad-path');
      expect(v.reason).toMatch(/empty|NUL/);
    }
  });

  it('[5.12] a path that only looks odd is not rejected here: spaces, dots, a tilde and very long paths go on to the path policy', () => {
    for (const path of [' ', '.', '..', '~', '~/x', 'a//b', '/', 'x'.repeat(5000)]) {
      expect(cannotAssess(evaluate(empty, req({ path }), 'interactive')).code, JSON.stringify(path.slice(0, 20))).toBe('conformance-pending');
    }
  });
});

describe('evaluate: behaviour that is not recorded yet', () => {
  it('[5.10] with the default profile, a valid fs_read or fs_write request is conformance-pending and never an effect', () => {
    for (const capability of ['fs_read', 'fs_write']) {
      for (const mode of ['interactive', 'headless'] as const) {
        const v = cannotAssess(evaluate(empty, req({ capability }), mode));
        expect(v.code).toBe('conformance-pending');
      }
    }
  });

  it('[5.10] the reason names what is missing and the decision it waits for', () => {
    const v = cannotAssess(evaluate(empty, req(), 'interactive'));
    expect(v.reason).toMatch(/not recorded yet/);
    expect(v.reason).toContain('path normalisation (decision P3)');
    expect(v.reason).toContain('glob matching (decision P3)');
  });

  it('[5.10] only the fields that are still pending are named', () => {
    const globOnly = cannotAssess(evaluateWith(profileWith({ glob: PENDING }), empty, req(), 'interactive'));
    expect(globOnly.code).toBe('conformance-pending');
    expect(globOnly.reason).toContain('glob matching (decision P3)');
    expect(globOnly.reason).not.toContain('path normalisation');
    const pathOnly = cannotAssess(evaluateWith(profileWith({ path: PENDING }), empty, req(), 'interactive'));
    expect(pathOnly.reason).toContain('path normalisation (decision P3)');
    expect(pathOnly.reason).not.toContain('glob matching');
  });

  it('[5.10] a field that does not gate the evaluation does not make it pending: scopes, layout, rules, the deny shape', () => {
    const profile = profileWith({ scopes: PENDING, layout: PENDING, invalidRules: PENDING, headlessDeny: PENDING });
    const v = evaluateWith(profile, empty, req(), 'interactive');
    expect(v.status).toBe('effect');
    expect(v.reason).not.toMatch(/decision P[2678]/);
  });

  it('[5.10] the pending profile has every decision pending and the two launch capabilities', () => {
    expect(PENDING_PROFILE.capabilities).toEqual(['fs_read', 'fs_write']);
    for (const field of ['noMatch', 'scopes', 'path', 'glob', 'tools', 'headlessEvaluate', 'headlessDeny', 'layout', 'invalidRules'] as const) {
      expect(PENDING_PROFILE[field], field).toBe(PENDING);
    }
    expect(PENDING_PROFILE.checkedShapes).toEqual([]);
  });

  it('[5.10] the profile of this build has every decision filled (task 40) and the two launch capabilities', () => {
    expect(DEFAULT_PROFILE.capabilities).toEqual(['fs_read', 'fs_write']);
    for (const field of ['noMatch', 'scopes', 'path', 'glob', 'tools', 'headlessEvaluate', 'headlessDeny', 'layout', 'invalidRules'] as const) {
      expect(DEFAULT_PROFILE[field], field).not.toBe(PENDING);
    }
  });

  it('[5.10] the test profile is complete and says it is not Kiro', () => {
    expect(SYNTHETIC_TEST_PROFILE.glob).toEqual(filled(ENGINE));
    for (const f of [SYNTHETIC_TEST_PROFILE.noMatch, SYNTHETIC_TEST_PROFILE.path, SYNTHETIC_TEST_PROFILE.glob]) {
      expect(f === PENDING ? [] : f.versions).toEqual(['synthetic 0.0']);
    }
  });
});

describe('evaluate: the flags', () => {
  it('[5.13, 5.20] both flags are on every cannot-assess verdict when the rule set has invalid rules and unmodelled content', () => {
    const requests: Request[] = [
      req({ capability: 'shell' }),
      req({ capability: 'web_fetch' }),
      req({ path: null }),
      req({ path: '' }),
      req(),
      { capability: '' } as unknown as Request,
    ];
    for (const r of requests) {
      const v = cannotAssess(evaluate(flagged, r, 'interactive'));
      expect([v.invalidRulesPresent, v.unmodelledPresent], v.code).toEqual([true, true]);
    }
    const badMode = cannotAssess(evaluate(flagged, req(), 'batch' as never));
    expect([badMode.invalidRulesPresent, badMode.unmodelledPresent]).toEqual([true, true]);
  });

  it('[5.13, 5.20] each flag is on its own: invalid rules without unmodelled content and the other way round', () => {
    const invalidOnly: RuleSet = { rules: [], invalid: [{ line: 1, reason: 'x' }], unmodelled: [] };
    const unmodelledOnly: RuleSet = { rules: [], invalid: [], unmodelled: [{ kind: 'unknown-key', line: 1, key: 'k', reason: 'x' }] };
    const a = cannotAssess(evaluate(invalidOnly, req(), 'interactive'));
    const b = cannotAssess(evaluate(unmodelledOnly, req(), 'interactive'));
    expect([a.invalidRulesPresent, a.unmodelledPresent]).toEqual([true, false]);
    expect([b.invalidRulesPresent, b.unmodelledPresent]).toEqual([false, true]);
    const none = cannotAssess(evaluate(empty, req(), 'interactive'));
    expect([none.invalidRulesPresent, none.unmodelledPresent]).toEqual([false, false]);
  });

  it('[5.13] a rule set with valid rules and no extras has both flags off', () => {
    const rule = { scope: 'workspace', capability: 'fs_write', match: null, exclude: [], effect: 'ask', position: { line: 2 } } as const;
    const v = cannotAssess(evaluate({ rules: [rule], invalid: [], unmodelled: [] }, req(), 'interactive'));
    expect([v.invalidRulesPresent, v.unmodelledPresent]).toEqual([false, false]);
  });
});

describe('evaluate: input that is not what it should be', () => {
  it('[5.1] a value that is not a request is bad-request, with a reason, and never an exception', () => {
    for (const v of [null, undefined, 5, 'x', true, [], [req()], () => 1]) {
      const r = cannotAssess(evaluate(empty, v as unknown as Request, 'interactive'));
      expect(r.code, String(v)).toBe('bad-request');
      expect(r.reason).toBe('the request is not an object');
    }
  });

  it('[5.1] a request with a missing, empty or non-text capability is bad-request', () => {
    for (const capability of [undefined, '', 5, null, ['fs_read'], {}]) {
      const r = cannotAssess(evaluate(empty, { ...req(), capability } as unknown as Request, 'interactive'));
      expect(r, String(capability)).toMatchObject({ code: 'bad-request', reason: 'the request has no capability name' });
    }
  });

  it('[5.1] a field of the wrong type is bad-request, naming the field, and a missing text field is read as null', () => {
    const wrong = (over: object): string => cannotAssess(evaluate(empty, { ...req(), ...over } as unknown as Request, 'interactive')).reason;
    expect(wrong({ path: 5 })).toMatch(/path of the request is not text/);
    expect(wrong({ command: {} })).toMatch(/command of the request is not text/);
    expect(wrong({ workspaceRoot: 7 })).toMatch(/workspace root of the request is not text/);
    expect(wrong({ origin: 'x' })).toMatch(/origin of the request is not an object/);
    expect(wrong({ origin: [] })).toMatch(/origin of the request is not an object/);
    expect(wrong({ origin: { toolName: 5 } })).toMatch(/origin of the request has a field that is not text/);
    expect(wrong({ origin: { toolCallId: false } })).toMatch(/origin of the request has a field that is not text/);
    for (const eventOrder of [-1, 1.5, '1', Number.NaN, 2 ** 60, true]) expect(wrong({ origin: { eventOrder } })).toMatch(/event order of the request is not a position/);
    // Missing fields are null, so this request is valid and goes on to the pending check.
    const sparse = { capability: 'fs_read', path: 'a' } as unknown as Request;
    expect(cannotAssess(evaluate(empty, sparse, 'interactive')).code).toBe('conformance-pending');
    expect(cannotAssess(evaluate(empty, { ...sparse, origin: null } as unknown as Request, 'interactive')).code).toBe('conformance-pending');
  });

  it('[5.1] extra fields of a request are ignored', () => {
    expect(cannotAssess(evaluate(empty, { ...req(), surprise: 1 } as unknown as Request, 'interactive')).code).toBe('conformance-pending');
  });

  it('[5.1] a mode that is neither interactive nor headless is bad-request', () => {
    for (const mode of ['batch', 'Interactive', '', undefined, null, 5, {}]) {
      const r = cannotAssess(evaluate(empty, req(), mode as never));
      expect(r, String(mode)).toMatchObject({ code: 'bad-request', reason: 'the mode must be "interactive" or "headless"' });
    }
  });

  it('[5.1] a value that is not a rule set is bad-request with both flags off', () => {
    for (const rs of [null, undefined, 5, 'x', [], {}, { rules: 'x' }, { invalid: [1] }]) {
      const r = cannotAssess(evaluate(rs as unknown as RuleSet, req(), 'interactive'));
      expect(r, JSON.stringify(rs)).toMatchObject({ code: 'bad-request', reason: 'the rule set is not a rule set', invalidRulesPresent: false, unmodelledPresent: false });
    }
  });

  it('[5.1] a rule set whose invalid or unmodelled field is missing or not a list has that flag off', () => {
    const v = cannotAssess(evaluate({ rules: [], invalid: 'x', unmodelled: null } as unknown as RuleSet, req(), 'interactive'));
    expect([v.invalidRulesPresent, v.unmodelledPresent]).toEqual([false, false]);
    expect(cannotAssess(evaluate({ rules: [] } as unknown as RuleSet, req(), 'interactive')).code).toBe('conformance-pending');
  });

  it('[5.1] a request that throws when it is read is bad-request, not an exception', () => {
    const hostile = {};
    Object.defineProperty(hostile, 'capability', {
      enumerable: true,
      get() {
        throw new Error('boom');
      },
    });
    expect(cannotAssess(evaluate(empty, hostile as Request, 'interactive'))).toMatchObject({ code: 'bad-request', reason: 'the input could not be read' });
    const proxy = new Proxy({}, { has: () => { throw new Error('boom'); }, get: () => { throw new Error('boom'); }, getOwnPropertyDescriptor: () => { throw new Error('boom'); } });
    expect(cannotAssess(evaluate(empty, proxy as Request, 'headless')).code).toBe('bad-request');
    expect(cannotAssess(evaluate(proxy as unknown as RuleSet, req(), 'headless')).code).toBe('bad-request');
  });

  it('[5.1] names that belong to Object.prototype are ordinary text in a request', () => {
    const r = JSON.parse('{"capability":"constructor","path":"__proto__","origin":{"toolName":"toString"}}') as Request;
    expect(cannotAssess(evaluate(empty, r, 'interactive')).code).toBe('unsupported-capability');
    const fs = JSON.parse('{"capability":"fs_read","path":"__proto__"}') as Request;
    expect(cannotAssess(evaluate(empty, fs, 'interactive')).code).toBe('conformance-pending');
  });
});

describe('evaluate: the result', () => {
  it('[5.16] does not change its input, which may be frozen', () => {
    const rs = deepFreeze({ rules: [], invalid: [{ line: 1, reason: 'x' }], unmodelled: [] } as RuleSet);
    const r = deepFreeze(req());
    expect(() => evaluate(rs, r, 'interactive')).not.toThrow();
  });

  it('[5.16] is plain data: it survives a serialize and parse round trip, and is the same when asked again', () => {
    const v = evaluate(flagged, req(), 'headless');
    expect(jsonEqual(JSON.parse(JSON.stringify(v)), v)).toBe(true);
    expect(jsonEqual(evaluate(flagged, req(), 'headless'), v)).toBe(true);
  });

  it('[5.16] the public evaluate is evaluateWith the default profile', () => {
    for (const r of [req(), req({ capability: 'shell' }), req({ path: null })]) expect(jsonEqual(publicEvaluate(empty, r, 'interactive'), evaluateWith(DEFAULT_PROFILE, empty, r, 'interactive'))).toBe(true);
  });

  it('[5.10] the reason of a pending verdict does not depend on the mode', () => {
    expect(cannotAssess(evaluate(empty, req(), 'interactive')).reason).toBe(cannotAssess(evaluate(empty, req(), 'headless')).reason);
  });
});

describe('evaluate: properties', () => {
  // What the checks say, written separately from the evaluator: the first check that applies decides.
  const expectedCode = (r: Request): CannotAssessCode => {
    if (r.capability === 'shell') return 'shell-deferred';
    if (r.capability !== 'fs_read' && r.capability !== 'fs_write') return 'unsupported-capability';
    if (r.path === null) return 'no-path';
    if (r.path === '' || r.path.includes('\u0000')) return 'bad-path';
    return 'conformance-pending';
  };

  it('P-E1 [5.1, 5.16] evaluate and evaluateWith never throw for any rule set, request and mode, and always return a well-formed Verdict', () => {
    fc.assert(
      fc.property(fc.anything(), fc.anything(), fc.anything(), (rs, r, mode) => {
        expect(wellFormed(evaluate(rs as RuleSet, r as Request, mode as never))).toBe(true);
        expect(wellFormed(evaluateWith(SYNTHETIC_TEST_PROFILE, rs as RuleSet, r as Request, mode as never))).toBe(true);
        return true;
      }),
    );
    fc.assert(
      fc.property(arbRuleSetWithExtras, fc.anything(), arbMode, (rs, r, mode) => wellFormed(evaluate(rs, r as Request, mode))),
    );
  });

  it('P-E2 [5.10, 5.11, 5.12, 6.1] with the default profile every well-formed request is cannot-assess, with the code that the first applicable check gives', () => {
    fc.assert(
      fc.property(arbRuleSetWithExtras, arbRequest, arbMode, (rs, r, mode) => {
        const v = evaluate(rs, r, mode);
        expect(v.status).toBe('cannot-assess');
        expect(cannotAssess(v).code).toBe(expectedCode(r));
        return true;
      }),
    );
  });

  it('P-E3 [5.13, 5.20] the two flags are on exactly when the rule set has invalid rules or unmodelled content', () => {
    fc.assert(
      fc.property(arbRuleSetWithExtras, arbRequest, arbMode, (rs, r, mode) => {
        const v = cannotAssess(evaluate(rs, r, mode));
        return v.invalidRulesPresent === rs.invalid.length > 0 && v.unmodelledPresent === rs.unmodelled.length > 0;
      }),
    );
  });

  it('P-E4 [5.9] the rules of the set do not change a cannot-assess verdict: only the flags can differ', () => {
    fc.assert(
      fc.property(arbRuleSetWithExtras, arbRuleSetWithExtras, arbRequest, arbMode, (a, b, r, mode) => {
        fc.pre(a.invalid.length > 0 === b.invalid.length > 0 && a.unmodelled.length > 0 === b.unmodelled.length > 0);
        return jsonEqual(evaluate(a, r, mode), evaluate(b, r, mode));
      }),
    );
  });

  it('P-E5 [5.10] the mode does not change a cannot-assess verdict', () => {
    fc.assert(fc.property(arbRuleSetWithExtras, arbRequest, (rs, r) => jsonEqual(evaluate(rs, r, 'interactive'), evaluate(rs, r, 'headless'))));
  });

  it('[9.2] the request generator reaches every code (fixed-seed sample)', () => {
    const codes = new Set(fc.sample(arbRequest, { numRuns: 400, seed: 20260112 }).map(expectedCode));
    expect(codes).toEqual(new Set(['shell-deferred', 'unsupported-capability', 'no-path', 'bad-path', 'conformance-pending']));
    const sets = fc.sample(arbRuleSetWithExtras, { numRuns: 200, seed: 1 });
    expect(sets.some((s) => s.invalid.length > 0 && s.unmodelled.length === 0)).toBe(true);
    expect(sets.some((s) => s.invalid.length === 0 && s.unmodelled.length > 0)).toBe(true);
    expect(sets.some((s) => s.invalid.length === 0 && s.unmodelled.length === 0)).toBe(true);
  });
});
