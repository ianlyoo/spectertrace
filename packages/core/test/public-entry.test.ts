import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as core from '../src/index.js';
// A compile-only check: every exported type is imported here, so a name that the entry stops exporting breaks `tsc -p tsconfig.test.json`.
import type {
  AcpParseResult, Actor, BundledSample, CannotAssessCode, CompareInput, CompareReport, CompareRow, CompareSummary, ConformanceInfo, DecisionId, Decider, DeciderBasis, DisplayItem, DivergeInput, DivergenceResult, DivergenceRow,
  Effect, Event, EventBase, EventKind, FileRefusal, Format, HookRunData, HookRunEvent, InvalidRule, JsonObject, JsonValue, LoadFormat, LoadedLog, MessageData, MessageEvent, Mode, Origin,
  ParseError, ParseErrorCode, ParseResult, PatternFeature, PendingDecision, PermissionDecision, PermissionOption, PermissionOutcomeData, PermissionOutcomeEvent, PermissionRequestData,
  PermissionRequestEvent, PermissionTrigger, PermissionsParse, PointReason, PromptData, PromptEvent, Rejected, Request, RequestOrigin, Rule, RuleRef, RuleSet, RuleShape, RunStatus,
  SampleMoment, SanitizeCategory, SanitizeOptions, SanitizeReport, SanitizeResult, ShapeLookup, SourcePointer, Time, TimelineAction, TimelineState, ToolCallData, ToolCallUpdate,
  ToolCallEvent, ToolNameSource, ToolRef, ToolResultData, ToolResultEvent, TrailEntry, TurnBoundaryData, TurnBoundaryEvent, UnmodelledItem, UnmodelledKind,
  UnrecognizedData, UnrecognizedEvent, UnsupportedSchema, UsageData, UsageEvent, Verdict, VerdictEffect, Violation, ViolationCode, Warning,
} from '../src/index.js';
import { listFiles, readText, rel } from './support/files.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const NAMES = [
  'AcpParseResult', 'Actor', 'BundledSample', 'CannotAssessCode', 'CompareInput', 'CompareReport', 'CompareRow', 'CompareSummary', 'ConformanceInfo', 'DecisionId', 'Decider', 'DeciderBasis', 'DisplayItem', 'DivergeInput', 'DivergenceResult', 'DivergenceRow',
  'Effect', 'Event', 'EventBase', 'EventKind', 'FileRefusal', 'Format', 'HookRunData', 'HookRunEvent', 'InvalidRule', 'JsonObject', 'JsonValue', 'LoadFormat', 'LoadedLog', 'MessageData', 'MessageEvent', 'Mode', 'Origin',
  'ParseError', 'ParseErrorCode', 'ParseResult', 'PatternFeature', 'PendingDecision', 'PermissionDecision', 'PermissionOption', 'PermissionOutcomeData', 'PermissionOutcomeEvent', 'PermissionRequestData',
  'PermissionRequestEvent', 'PermissionTrigger', 'PermissionsParse', 'PointReason', 'PromptData', 'PromptEvent', 'Rejected', 'Request', 'RequestOrigin', 'Rule', 'RuleRef', 'RuleSet', 'RuleShape', 'RunStatus',
  'SampleMoment', 'SanitizeCategory', 'SanitizeOptions', 'SanitizeReport', 'SanitizeResult', 'ShapeLookup', 'SourcePointer', 'Time', 'TimelineAction', 'TimelineState', 'ToolCallData', 'ToolCallUpdate',
  'ToolCallEvent', 'ToolNameSource', 'ToolRef', 'ToolResultData', 'ToolResultEvent', 'TrailEntry', 'TurnBoundaryData', 'TurnBoundaryEvent', 'UnmodelledItem', 'UnmodelledKind',
  'UnrecognizedData', 'UnrecognizedEvent', 'UnsupportedSchema', 'UsageData', 'UsageEvent', 'Verdict', 'VerdictEffect', 'Violation', 'ViolationCode', 'Warning',
];
// Keeps the type imports in use.
export type Imported = [AcpParseResult, Actor, BundledSample, CannotAssessCode, CompareInput, CompareReport, CompareRow, CompareSummary, ConformanceInfo, DecisionId, Decider, DeciderBasis, DisplayItem, DivergeInput, DivergenceResult, DivergenceRow,
  Effect, Event, EventBase, EventKind, FileRefusal, Format, HookRunData, HookRunEvent, InvalidRule, JsonObject, JsonValue, LoadFormat, LoadedLog, MessageData, MessageEvent, Mode, Origin,
  ParseError, ParseErrorCode, ParseResult, PatternFeature, PendingDecision, PermissionDecision, PermissionOption, PermissionOutcomeData, PermissionOutcomeEvent, PermissionRequestData,
  PermissionRequestEvent, PermissionTrigger, PermissionsParse, PointReason, PromptData, PromptEvent, Rejected, Request, RequestOrigin, Rule, RuleRef, RuleSet, RuleShape, RunStatus,
  SampleMoment, SanitizeCategory, SanitizeOptions, SanitizeReport, SanitizeResult, ShapeLookup, SourcePointer, Time, TimelineAction, TimelineState, ToolCallData, ToolCallUpdate,
  ToolCallEvent, ToolNameSource, ToolRef, ToolResultData, ToolResultEvent, TrailEntry, TurnBoundaryData, TurnBoundaryEvent, UnmodelledItem, UnmodelledKind,
  UnrecognizedData, UnrecognizedEvent, UnsupportedSchema, UsageData, UsageEvent, Verdict, VerdictEffect, Violation, ViolationCode, Warning];

// The names that `export type { ... }` lists in the public entry.
function exportedTypes(): string[] {
  const text = readText(join(root, 'src/index.ts')).replace(/\/\/[^\n]*/g, '');
  const names: string[] = [];
  for (const m of text.matchAll(/export\s+type\s*\{([^}]*)\}/g)) {
    for (const part of (m[1] ?? '').split(',')) {
      const name = part.trim().split(/\s+as\s+/).pop() ?? '';
      if (name !== '') names.push(name);
    }
  }
  return names.sort();
}

describe('the public entry', () => {
  it('[10.1] the runtime exports are exactly the listed functions and values', () => {
    expect(Object.keys(core).sort()).toEqual([
      'MAX_PERMISSIONS_TEXT', 'bundledSamples', 'coalesceChunks', 'compareRun', 'conformanceInfo', 'createTimeline', 'detectFormat', 'diverge', 'evaluate', 'formatRules', 'lineAt', 'loadLog', 'loadSampleText', 'lookupCheckedShape',
      'parseAcpStream', 'parseApprovalLog', 'parsePermissions', 'parseSessionJsonl', 'reduceTimeline', 'refusalReason', 'requestWords', 'ruleKey', 'sameRuleSet', 'sanitize', 'validateEvents', 'verdictWords',
    ]);
    for (const name of Object.keys(core)) expect(typeof (core as Record<string, unknown>)[name], name).toMatch(/^(function|object|number)$/);
  });

  it('[10.1, 10.5, 10.6, 10.7, 10.8, 10.9] the exported types are exactly the ones that the compile-only list imports, with no repeat', () => {
    const listed = exportedTypes();
    expect(new Set(listed).size).toBe(listed.length);
    expect(listed).toEqual([...NAMES].sort());
  });

  it('[10.1] nothing private leaks: the profile, the tool table and the glob matcher are not exported', () => {
    for (const name of ['DEFAULT_PROFILE', 'RECORDED_PROFILE', 'PENDING_PROFILE', 'PENDING', 'evaluateWith', 'divergeWith', 'extractRequests', 'matchGlob', 'parseGlob', 'infoOf', 'lookupShapeWith']) {
      expect(Object.hasOwn(core, name), name).toBe(false);
    }
  });
});

describe('the built package', () => {
  const dist = join(root, 'dist');

  it('[10.3] the root scripts run each workspace script, and core is built before the apps', () => {
    const pkg = JSON.parse(readText(join(root, '../../package.json'))) as { scripts: Record<string, string>; workspaces: string[] };
    expect(pkg.scripts['test']).toMatch(/^npm run test --workspaces --if-present/);
    expect(pkg.scripts['build']).toBe('npm run build --workspaces --if-present');
    expect(pkg.workspaces.indexOf('packages/*')).toBeLessThan(pkg.workspaces.indexOf('apps/*'));
    const own = JSON.parse(readText(join(root, 'package.json'))) as { scripts: Record<string, string>; exports: Record<string, unknown> };
    expect(own.scripts['build']).toBeTruthy();
    expect(own.scripts['test']).toMatch(/^npm run build/);
    expect(Object.keys(own.exports)).toEqual(['.']);
  });

  it('[10.4] dist exists after npm run build, and has no Node-only API: node: imports, process, Buffer, require, fs, the clock, randomness, fetch', () => {
    expect(existsSync(join(dist, 'index.js')), 'run npm run build first (npm test does)').toBe(true);
    const forbidden: [string, RegExp][] = [
      ['node: import', /(?:from|import)\s*\(?\s*['"]node:/],
      ['bare node module', /(?:from|import)\s*\(?\s*['"](?:fs|path|os|url|util|crypto|child_process|buffer|stream|process)['"]/],
      ['process', /\bprocess\./],
      ['Buffer', /\bBuffer\b/],
      ['require', /\brequire\(/],
      ['fs', /\bfs\.\w+\(|\breadFileSync\b|\bwriteFileSync\b/],
      ['Date.now', /\bDate\.now\b/],
      ['Math.random', /\bMath\.random\b/],
      ['fetch', /\bfetch\(/],
    ];
    const problems: string[] = [];
    for (const file of listFiles(dist, '.js')) {
      readText(file).split('\n').forEach((line, i) => {
        const code = line.replace(/\/\/.*$/, '');
        for (const [rule, re] of forbidden) if (re.test(code)) problems.push(`${rel(root, file)}:${i + 1}: ${rule}`);
      });
    }
    expect(problems).toEqual([]);
  });

  it('[10.4] the only import that is not relative is the yaml package', () => {
    const external = new Set<string>();
    for (const file of listFiles(dist, '.js')) {
      for (const m of readText(file).matchAll(/^(?:import|export)\s[^;\n]*?\sfrom\s+['"]([^'"]+)['"]|^import\s+['"]([^'"]+)['"]/gm)) {
        const spec = m[1] ?? m[2] ?? '';
        if (!spec.startsWith('.')) external.add(spec);
      }
    }
    expect([...external]).toEqual(['yaml']);
  });
});
