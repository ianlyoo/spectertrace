// The evaluator (design 7.1, 7.4; requirements 5.1 to 5.13, 5.16, 5.18, 5.20, 6.1).
//
// `evaluate` says what Kiro would do with one recorded request under a rule set. It is a pure function: it reads no
// file, no clock and no network, and it never throws, whatever it is given. When it cannot say, it says so with a code
// and a reason, and never with a guess.

import { matchGlob, parseGlob, patternFeatures } from './glob.js';
import type { PatternFeature } from './glob.js';
import type { Glob, GlobOptions } from './glob.js';
import { normalisePath } from './path.js';
import { DEFAULT_PROFILE } from './default.js';
import { PENDING, pendingReason } from './profile.js';
import type { ConformanceProfile, DecisionField, PathPolicy } from './profile.js';
import { ruleKey } from './rules.js';
import type { Effect, Mode, Rule, RuleRef, RuleSet } from './rules.js';
import { readShapeInput } from './shape.js';

// What a Verdict says: the effect of a rule, `unanswered` (5.7): a headless run raised a permission request and
// cancelled it because nobody can answer, so the call does not run, or `refused-file` (5.25): Kiro refused the whole
// permissions file and denies every tool call. The last two are effects of their own, so that a rule's `deny`, an
// unanswered `ask`, a refused file and a person's rejection stay four different things, and `diverge` (8.2) compares them as such.
export type VerdictEffect = Effect | 'unanswered' | 'refused-file';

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
      // The effect that won, before the Mode was applied. It differs from `effect` only when the Mode turned it into `unanswered`.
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

export interface Flags {
  readonly invalidRulesPresent: boolean;
  readonly unmodelledPresent: boolean;
}

const NO_FLAGS: Flags = { invalidRulesPresent: false, unmodelledPresent: false };

function cannot(code: CannotAssessCode, reason: string, flags: Flags): Verdict {
  return { status: 'cannot-assess', code, reason, invalidRulesPresent: flags.invalidRulesPresent, unmodelledPresent: flags.unmodelledPresent };
}

// The flags of a rule set, or null when the value is not a rule set. Also used by `diverge`, for the rows that have no
// Request to evaluate.
export function flagsOf(ruleSet: unknown): Flags | null {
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

function readRefusal(ruleSet: unknown): { line: number; message: string } | null {
  const refusal = Object.hasOwn(ruleSet as object, 'refusal') ? (ruleSet as { refusal: unknown }).refusal : undefined;
  if (typeof refusal !== 'object' || refusal === null) return null;
  const line = Object.hasOwn(refusal, 'line') ? (refusal as { line: unknown }).line : undefined;
  const message = Object.hasOwn(refusal, 'message') ? (refusal as { message: unknown }).message : undefined;
  return { line: typeof line === 'number' && Number.isFinite(line) ? line : 1, message: typeof message === 'string' ? message : 'the file could not be read' };
}

function refusedReason(line: number, message: string, rows: readonly string[]): string {
  return `Kiro refused the permissions file (line ${line}: ${message}) and denies every tool call, reads included, until the file is fixed (${rows.join(', ')}). This is neither a deny by a rule, nor an ask that nobody answered, nor a rejection by a person`;
}

// Why Kiro refuses the permissions file that `ruleSet` was read from, in the words of a `refused-file` Verdict (requirement
// 14.9), or null when the rule set has no refusal. The Verdict of a refused file is worded by the same function.
export function refusalReason(ruleSet: RuleSet): string | null {
  try {
    const refusal = readRefusal(ruleSet);
    if (refusal === null) return null;
    return refusedReason(refusal.line, refusal.message, DEFAULT_PROFILE.refusedFile === PENDING ? [] : DEFAULT_PROFILE.refusedFile.rows);
  } catch {
    return null;
  }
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

  // Step 0b: Kiro refuses the whole file and denies every tool call, reads and shell included (CT-FILE rows, 5.25).
  const refusal = readRefusal(ruleSet);
  if (refusal !== null) {
    if (profile.refusedFile === PENDING) return cannot('conformance-pending', 'the permissions file is refused by Kiro, and the profile records no row that shows what Kiro does then', flags);
    return {
      status: 'effect', effect: 'refused-file', mode, ruleEffect: 'deny', decidedBy: null, alsoMatched: [],
      reason: refusedReason(refusal.line, refusal.message, profile.refusedFile.rows),
      invalidRulesPresent: flags.invalidRulesPresent, unmodelledPresent: flags.unmodelledPresent,
    };
  }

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
  if (profile.path === PENDING || profile.glob === PENDING) return cannot('conformance-pending', pendingReason(needed), flags);

  // Step 5: the path to match, and whether it is inside the workspace.
  const normalised = normalisePath(profile.path.value, read.path, read.workspaceRoot);
  if (!normalised.ok) return cannot(normalised.code === 'unrecorded' ? 'conformance-pending' : normalised.code, normalised.reason, flags);

  // Step 6: the rules that apply. First what no row covers (task 34): a rule of this capability that could apply to a path
  // outside the workspace, or that has a pattern that uses an unverified feature, makes the verdict unknown.
  const rules = readRules(ruleSet);
  if (typeof rules === 'string') return cannot('bad-request', rules, flags);
  const unrecorded = unrecordedCase(profile.path.value, profile.unverifiedFeatures, normalised.inside, rules.filter((e) => e.rule.capability === read.capability));
  if (unrecorded !== null) return cannot('conformance-pending', unrecorded, flags);
  let applicable: Applicable[] = [];
  for (const entry of rules) {
    if (entry.rule.capability !== read.capability) continue;
    const applies = ruleApplies(entry.rule, normalised.path, profile.glob.value);
    if (typeof applies !== 'boolean') return cannot(applies.code, applies.reason, flags);
    if (applies) applicable.push(entry);
  }

  // Step 6b: in a headless run an `evaluate` rule is not active (P5, CT-HEADLESS-008), so it does not apply and is not
  // listed. The reasons say how many were skipped.
  let skippedNote = '';
  if (mode === 'headless' && profile.headlessEvaluate !== PENDING && profile.headlessEvaluate.value === 'skipped') {
    const skipped = applicable.filter((e) => e.rule.effect === 'evaluate').length;
    if (skipped > 0) {
      applicable = applicable.filter((e) => e.rule.effect !== 'evaluate');
      skippedNote = `; ${skipped} evaluate rule${skipped === 1 ? ' was' : 's were'} skipped because Kiro does not run evaluate rules in a headless run`;
    }
  }

  // Step 7: no rule applies, so the built-in default decides.
  if (applicable.length === 0) {
    if (profile.noMatch === PENDING) return cannot('conformance-pending', pendingReason(['noMatch']), flags);
    const policy = Object.hasOwn(profile.noMatch.value, read.capability) ? profile.noMatch.value[read.capability] : undefined;
    if (policy === undefined) {
      return cannot('conformance-pending', `the profile records no default for the capability "${read.capability}" when no rule applies (decision P1)`, flags);
    }
    const effect = normalised.inside ? policy.inside : policy.outside;
    const where = normalised.inside ? 'inside' : 'outside';
    return finish(profile, mode, flags, effect, null, [], `no matching rule: Kiro's built-in default for ${read.capability} ${where} the workspace is ${effect}${skippedNote}`);
  }

  // Step 8: the most restrictive effect wins. The deciding rule is the smallest key among the rules with that effect.
  let winning: Effect = 'evaluate';
  for (const e of applicable) if (RANK[e.rule.effect] > RANK[winning]) winning = e.rule.effect;
  const decider = applicable.find((e) => e.rule.effect === winning) as Applicable;
  const alsoMatched = applicable.filter((e) => e !== decider).map((e) => e.ref);
  const count = applicable.length;
  const reason = `the most restrictive effect among the ${count} rule${count === 1 ? ' that applies' : 's that apply'} is ${winning}${skippedNote}`;
  return finish(profile, mode, flags, winning, decider.ref, alsoMatched, reason);
}

// --- steps 6 to 10 ---

// Restrictiveness (5.4): deny, then ask, then allow, then evaluate.
const RANK: Readonly<Record<Effect, number>> = { evaluate: 0, allow: 1, ask: 2, deny: 3 };

interface Applicable {
  readonly rule: Rule;
  readonly ref: RuleRef;
}

// The valid rules, once for each key (a repeated rule is the same rule), sorted by key; or the reason that the rules
// cannot be read. The reference of a repeated rule carries its smallest line, so that the order of the file does not
// show in it (5.9).
function readRules(ruleSet: RuleSet): Applicable[] | string {
  const byKey = new Map<string, Applicable>();
  const list: unknown = (ruleSet as { rules: unknown }).rules;
  if (!Array.isArray(list)) return 'the rule set has no list of rules';
  for (const item of list as unknown[]) {
    const shape = readShapeInput(item);
    const o = item as Record<string, unknown>;
    const position = shape === null ? null : Object.hasOwn(o, 'position') ? o['position'] : null;
    const line = typeof position === 'object' && position !== null && Object.hasOwn(position, 'line') ? (position as { line: unknown }).line : null;
    if (shape === null || typeof o['scope'] !== 'string' || typeof line !== 'number' || !Number.isFinite(line)) {
      return 'a rule of the rule set is not a rule';
    }
    const rule: Rule = { scope: o['scope'], capability: shape.capability, match: shape.match, exclude: shape.exclude, effect: shape.effect, position: { line } };
    const key = ruleKey(rule);
    const known = byKey.get(key);
    if (known === undefined || line < known.ref.position) byKey.set(key, { rule, ref: { scope: rule.scope, key, position: line } });
  }
  return [...byKey.values()].sort((x, y) => (x.ref.key < y.ref.key ? -1 : x.ref.key > y.ref.key ? 1 : 0));
}

const FEATURE_TEXT: Readonly<Partial<Record<PatternFeature, string>>> = {
  absolute: 'starts with a slash',
  tilde: 'starts with ~',
  escape: 'uses a backslash',
  'empty-segment': 'has an empty segment (a doubled slash)',
  'parent-segment': 'has a .. segment',
};

// A reason for a verdict that waits for a case that no Conformance row covers, or null. The rules are the ones of the
// Request's capability, sorted by key, and the patterns of a rule are sorted too, so the reason does not depend on order.
function unrecordedCase(policy: PathPolicy, unverified: readonly PatternFeature[], inside: boolean, candidates: readonly Applicable[]): string | null {
  if (candidates.length === 0) return null;
  if (!inside && policy.outsideMatching === 'unrecorded') {
    return 'a rule of this capability could apply to a path outside the workspace, and no Conformance row shows whether or how a pattern matches such a path (decision P3)';
  }
  for (const { rule } of candidates) {
    for (const pattern of [...new Set([...(rule.match ?? []), ...rule.exclude])].sort()) {
      const found = patternFeatures(pattern).find((f) => unverified.includes(f));
      if (found !== undefined) return `the pattern "${pattern}" ${FEATURE_TEXT[found] ?? `uses ${found}`}, and no Conformance row shows how Kiro matches such a pattern (decision P3)`;
    }
  }
  return null;
}

type Undecided = { readonly code: 'glob-budget' | 'bad-request'; readonly reason: string };

// One pattern against the path: true, false, or why the answer cannot be given. An over-budget match is never "no match".
function patternMatches(pattern: string, path: string, options: GlobOptions): boolean | Undecided {
  const parsed = parseGlob(pattern, options);
  if (!parsed.ok) return { code: 'bad-request', reason: `a pattern of a rule cannot be read under the glob dialect of the profile: ${parsed.reason}` };
  const result = matchGlob(parsed.glob as Glob, path, options);
  if (result === 'budget-exceeded') return { code: 'glob-budget', reason: 'matching a pattern against the path ran over the step budget, so the result is not known' };
  return result === 'match';
}

// Whether any of the patterns matches. Every pattern is tried, in sorted order, so that the answer and the reason for
// not having one do not depend on the order of the patterns (5.9).
function anyMatches(patterns: readonly string[], path: string, options: GlobOptions): boolean | Undecided {
  let found = false;
  for (const pattern of [...new Set(patterns)].sort()) {
    const r = patternMatches(pattern, path, options);
    if (typeof r !== 'boolean') return r;
    if (r) found = true;
  }
  return found;
}

// 5.3: the capability is already equal. The rule applies when its match is absent or some match glob matches, and no
// exclude glob matches.
function ruleApplies(rule: Rule, path: string, options: GlobOptions): boolean | Undecided {
  // An absent match and an empty list both apply to every path (CT-HEADLESS-001, CT-FILE-002).
  if (rule.match !== null && rule.match.length > 0) {
    const m = anyMatches(rule.match, path, options);
    if (m !== true) return m;
  }
  const x = anyMatches(rule.exclude, path, options);
  return typeof x === 'boolean' ? !x : x;
}

const UNANSWERED_REASON =
  "the winning effect is ask. In a headless run Kiro raises the permission request and cancels it because no interactive channel can answer it, so the tool call does not run. This is neither a deny by a rule nor a rejection by a person";

// Steps 9 and 10: the effect that won becomes the Verdict, by the Mode.
function finish(profile: ConformanceProfile, mode: Mode, flags: Flags, winning: Effect, decidedBy: RuleRef | null, alsoMatched: readonly RuleRef[], reason: string): Verdict {
  const done = (effect: VerdictEffect, why: string): Verdict => ({
    status: 'effect', effect, mode, ruleEffect: winning, decidedBy, alsoMatched, reason: why,
    invalidRulesPresent: flags.invalidRulesPresent, unmodelledPresent: flags.unmodelledPresent,
  });
  if (winning === 'evaluate') {
    const why = `${reason}. Kiro decides at run time`;
    if (mode === 'interactive') return done('evaluate', why);
    if (profile.headlessEvaluate === PENDING) return cannot('conformance-pending', pendingReason(['headlessEvaluate']), flags);
    const how = profile.headlessEvaluate.value;
    return done(how === 'skipped' ? 'evaluate' : how, why);
  }
  if (winning === 'ask' && mode === 'headless') return done('unanswered', `${reason}; in headless mode ${UNANSWERED_REASON}`);
  return done(winning, reason);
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
