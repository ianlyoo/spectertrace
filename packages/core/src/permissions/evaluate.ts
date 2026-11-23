// The evaluator (design 7.1, 7.4; requirements 5.1 to 5.13, 5.16, 5.18, 5.20, 6.1).
//
// `evaluate` says what Kiro would do with one recorded request under a rule set. It is a pure function: it reads no
// file, no clock and no network, and it never throws, whatever it is given. When it cannot say, it says so with a code
// and a reason, and never with a guess.

import { DEFAULT_PROFILE, PENDING, pendingReason } from './profile.js';
import type { ConformanceProfile, DecisionField } from './profile.js';
import type { Effect, Mode, RuleRef, RuleSet } from './rules.js';

// What a Verdict says: the effect of a rule, or `unanswered` (5.7): a headless run raised a permission request and
// cancelled it because nobody can answer, so the call does not run.
export type VerdictEffect = Effect | 'unanswered';

export type CannotAssessCode =
  | 'unsupported-capability'
  | 'shell-deferred'
  | 'no-path'
  | 'bad-path'
  | 'bad-request'
  | 'no-workspace-root'
  | 'glob-budget'
  | 'unknown-tool'
  | 'missing-argument'
  | 'conformance-pending';

export interface RequestOrigin {
  readonly toolName: string | null;
  readonly toolCallId: string | null;
  readonly eventOrder: number | null;
}

// One recorded request. Every field is present; `null` means the log does not say.
export interface Request {
  readonly capability: string;
  // For the filesystem capabilities.
  readonly path: string | null;
  // For shell, which is deferred (Requirement 6).
  readonly command: string | null;
  // The root of the run, from the log (5.18).
  readonly workspaceRoot: string | null;
  readonly origin: RequestOrigin;
}

export type Verdict =
  | {
      readonly status: 'effect';
      readonly effect: VerdictEffect;
      readonly mode: Mode;
      // The effect that won, before the Mode was applied. It differs from `effect` only when a headless `ask` became `unanswered`.
      readonly ruleEffect: Effect;
      // null when the built-in default decided and no rule did.
      readonly decidedBy: RuleRef | null;
      // Every other rule that applied, sorted by canonical key.
      readonly alsoMatched: readonly RuleRef[];
      readonly reason: string;
      // 5.13, 5.20
      readonly invalidRulesPresent: boolean;
      readonly unmodelledPresent: boolean;
    }
  | {
      readonly status: 'cannot-assess';
      readonly code: CannotAssessCode;
      readonly reason: string;
      readonly invalidRulesPresent: boolean;
      readonly unmodelledPresent: boolean;
    };

interface Flags {
  readonly invalidRulesPresent: boolean;
  readonly unmodelledPresent: boolean;
}

const NO_FLAGS: Flags = { invalidRulesPresent: false, unmodelledPresent: false };

function cannot(code: CannotAssessCode, reason: string, flags: Flags): Verdict {
  return { status: 'cannot-assess', code, reason, invalidRulesPresent: flags.invalidRulesPresent, unmodelledPresent: flags.unmodelledPresent };
}

// The flags of a rule set, or null when the value is not a rule set.
function flagsOf(ruleSet: unknown): Flags | null {
  if (typeof ruleSet !== 'object' || ruleSet === null) return null;
  const own = (key: string): unknown => (Object.hasOwn(ruleSet, key) ? (ruleSet as Record<string, unknown>)[key] : undefined);
  if (!Array.isArray(own('rules'))) return null;
  const invalid = own('invalid');
  const unmodelled = own('unmodelled');
  return {
    invalidRulesPresent: Array.isArray(invalid) && invalid.length > 0,
    unmodelledPresent: Array.isArray(unmodelled) && unmodelled.length > 0,
  };
}

// A value as a Request, or the reason that it is not one. A missing text field is read as null; a field of the wrong
// type is not accepted.
function readRequest(value: unknown): Request | string {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return 'the request is not an object';
  const own = (o: object, key: string): unknown => (Object.hasOwn(o, key) ? (o as Record<string, unknown>)[key] : undefined);
  const text = (o: object, key: string): string | null | 'wrong' => {
    const v = own(o, key);
    if (v === undefined || v === null) return null;
    return typeof v === 'string' ? v : 'wrong';
  };
  const capability = own(value, 'capability');
  if (typeof capability !== 'string' || capability === '') return 'the request has no capability name';
  const path = text(value, 'path');
  const command = text(value, 'command');
  const workspaceRoot = text(value, 'workspaceRoot');
  if (path === 'wrong') return 'the path of the request is not text';
  if (command === 'wrong') return 'the command of the request is not text';
  if (workspaceRoot === 'wrong') return 'the workspace root of the request is not text';
  const originValue = own(value, 'origin');
  let origin: RequestOrigin = { toolName: null, toolCallId: null, eventOrder: null };
  if (originValue !== undefined && originValue !== null) {
    if (typeof originValue !== 'object' || Array.isArray(originValue)) return 'the origin of the request is not an object';
    const toolName = text(originValue, 'toolName');
    const toolCallId = text(originValue, 'toolCallId');
    const order = own(originValue, 'eventOrder');
    if (toolName === 'wrong' || toolCallId === 'wrong') return 'the origin of the request has a field that is not text';
    if (!(order === undefined || order === null || (typeof order === 'number' && Number.isSafeInteger(order) && order >= 0))) return 'the event order of the request is not a position';
    origin = { toolName, toolCallId, eventOrder: order === undefined ? null : (order as number | null) };
  }
  return { capability, path, command, workspaceRoot, origin };
}

function evaluateChecked(profile: ConformanceProfile, ruleSet: RuleSet, request: Request, mode: Mode): Verdict {
  // Step 0: the input is what it should be.
  const flags = flagsOf(ruleSet);
  if (flags === null) return cannot('bad-request', 'the rule set is not a rule set', NO_FLAGS);
  if (mode !== 'interactive' && mode !== 'headless') return cannot('bad-request', 'the mode must be "interactive" or "headless"', flags);
  const read = readRequest(request);
  if (typeof read === 'string') return cannot('bad-request', read, flags);

  // Step 1: shell is a later requirement.
  if (read.capability === 'shell') {
    return cannot('shell-deferred', 'shell commands are not evaluated yet: shell support is a later requirement (Requirement 6)', flags);
  }
  // Step 2: only the capabilities that Core models.
  if (!profile.capabilities.includes(read.capability)) {
    return cannot('unsupported-capability', `the capability "${read.capability}" is not modelled; Core evaluates ${profile.capabilities.join(' and ')} only`, flags);
  }
  // Step 3: a path that can be read.
  if (read.path === null) return cannot('no-path', 'the request has no path', flags);
  if (read.path === '') return cannot('bad-path', 'the path of the request is empty', flags);
  if (read.path.includes('\u0000')) return cannot('bad-path', 'the path of the request holds a NUL character', flags);

  // Step 4: behaviour that is still pending. Path normalisation and glob matching are needed for every evaluation.
  const needed: DecisionField[] = [];
  if (profile.path === PENDING) needed.push('path');
  if (profile.glob === PENDING) needed.push('glob');
  if (needed.length > 0) return cannot('conformance-pending', pendingReason(needed), flags);

  // Effect resolution (design 7.4 steps 5 to 10) is the next task. Only a test profile gets here: the default profile
  // has these fields pending.
  return cannot('conformance-pending', 'the effect resolution is not part of this build yet', flags);
}

// Evaluates one request against a rule set under a profile. Never throws.
export function evaluateWith(profile: ConformanceProfile, ruleSet: RuleSet, request: Request, mode: Mode): Verdict {
  try {
    return evaluateChecked(profile, ruleSet, request, mode);
  } catch {
    return cannot('bad-request', 'the input could not be read', NO_FLAGS);
  }
}

// What Kiro would do with `request` under `ruleSet` in `mode`, by the conformance profile of this build.
export function evaluate(ruleSet: RuleSet, request: Request, mode: Mode): Verdict {
  return evaluateWith(DEFAULT_PROFILE, ruleSet, request, mode);
}
