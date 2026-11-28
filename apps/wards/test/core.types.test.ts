// Compile-time checks (run by `tsc -p tsconfig.test.json`): each name has the shape that the design uses.
import { describe, expect, expectTypeOf, it } from 'vitest';
import * as core from '../src/core';
import type { BundledSample, DivergenceResult, DivergenceRow, LoadedLog, Mode, ParseError, PermissionsParse, RuleSet, ShapeLookup, Verdict } from '../src/core';

describe('[3.12] core facade', () => {
  it('[3.12] parsePermissions(text, scope) returns ruleSet and errors', () => {
    expectTypeOf(core.parsePermissions).parameters.toEqualTypeOf<[string, string]>();
    expectTypeOf(core.parsePermissions).returns.toEqualTypeOf<PermissionsParse>();
    expectTypeOf<PermissionsParse>().toHaveProperty('ruleSet').toEqualTypeOf<RuleSet>();
    expectTypeOf<PermissionsParse['errors']>().toEqualTypeOf<readonly ParseError[]>();
    expectTypeOf<RuleSet>().toHaveProperty('rules');
    expectTypeOf<RuleSet>().toHaveProperty('invalid');
    expectTypeOf<RuleSet>().toHaveProperty('unmodelled');
  });

  it('[3.12] a Verdict is a union of effect and cannot-assess, both with the two flags', () => {
    expectTypeOf<Verdict['status']>().toEqualTypeOf<'effect' | 'cannot-assess'>();
    expectTypeOf<Verdict>().toHaveProperty('unmodelledPresent').toEqualTypeOf<boolean>();
    expectTypeOf<Verdict>().toHaveProperty('invalidRulesPresent').toEqualTypeOf<boolean>();
    expectTypeOf<Extract<Verdict, { status: 'cannot-assess' }>['code']>().toEqualTypeOf<core.CannotAssessCode>();
    expectTypeOf<Extract<Verdict, { status: 'effect' }>['effect']>().toEqualTypeOf<core.VerdictEffect>();
  });

  it('[3.12] ShapeLookup has the checked discriminant with versions and rows', () => {
    expectTypeOf<ShapeLookup['checked']>().toEqualTypeOf<boolean>();
    expectTypeOf<Extract<ShapeLookup, { checked: true }>>().toHaveProperty('versions');
    expectTypeOf<Extract<ShapeLookup, { checked: true }>>().toHaveProperty('rows');
    expectTypeOf<Extract<ShapeLookup, { checked: false }>>().toHaveProperty('reason');
  });

  it('[3.12] diverge takes a, b, events, mode and an optional root, and returns rows with the first difference', () => {
    expectTypeOf(core.diverge).returns.toEqualTypeOf<DivergenceResult>();
    expectTypeOf(core.diverge).parameter(0).toHaveProperty('mode').toEqualTypeOf<Mode>();
    expectTypeOf(core.diverge).parameter(0).toHaveProperty('events');
    expectTypeOf<DivergenceResult['firstDifference']>().toEqualTypeOf<number | null>();
    expectTypeOf<DivergenceResult['rows']>().toEqualTypeOf<readonly DivergenceRow[]>();
    expectTypeOf<DivergenceRow>().toHaveProperty('comparable').toEqualTypeOf<boolean>();
    expectTypeOf<DivergenceRow['request']>().toEqualTypeOf<core.Request | null>();
  });

  it('[3.12] loadLog and the samples have the fields the design reads', () => {
    expectTypeOf(core.loadLog).returns.toEqualTypeOf<LoadedLog>();
    expectTypeOf<LoadedLog>().toHaveProperty('events').toEqualTypeOf<core.Event[]>();
    expectTypeOf<LoadedLog['runStatus']>().toEqualTypeOf<core.RunStatus | null>();
    expectTypeOf<LoadedLog['unsupportedSchema']>().toEqualTypeOf<core.UnsupportedSchema | null>();
    expectTypeOf<LoadedLog>().toHaveProperty('fellBack').toEqualTypeOf<boolean>();
    expectTypeOf<BundledSample['label']>().toEqualTypeOf<'synthetic' | 'sanitized'>();
    expectTypeOf<BundledSample['moment']['toolCallId']>().toEqualTypeOf<string>();
    expectTypeOf<BundledSample['workspaceRoot']>().toEqualTypeOf<string>();
    expectTypeOf(core.formatRules).returns.toEqualTypeOf<string>();
  });

  it('[3.12] the values exist', () => {
    for (const name of ['bundledSamples', 'conformanceInfo', 'createTimeline', 'diverge', 'evaluate', 'formatRules', 'loadLog', 'lookupCheckedShape', 'parsePermissions', 'ruleKey', 'sameRuleSet', 'validateEvents'] as const) {
      expect(core[name], name).toBeDefined();
    }
    expect(core.bundledSamples.map((s) => s.id)).toContain('incident-gitignore');
  });
});
