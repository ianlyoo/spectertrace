// Rule types and rule identity (design 7.1, 7.3; requirements 5.1, 5.9, 8.6, 10.9).
//
// A Rule is plain data. Its identity is its canonical content (`ruleKey`), never its place in the file: two rules with
// the same key are interchangeable, and the evaluator picks among rules by key, so the result does not depend on the
// order of the file (5.9).

// The effect of a rule (5.4). A Verdict can also say `unanswered` (5.7); that is a Verdict effect, not a rule's.
export type Effect = 'allow' | 'ask' | 'deny' | 'evaluate';

export const EFFECTS: readonly Effect[] = ['allow', 'ask', 'deny', 'evaluate'];

export type Mode = 'interactive' | 'headless';

export interface Rule {
  // Where the rule came from. An opaque label until the scopes are recorded (P2).
  readonly scope: string;
  readonly capability: string;
  // Glob patterns. `null` means the field is absent: in every recorded row such a rule applied to every path tried
  // (CT-HEADLESS-001 to 004). An empty list applied to every path tried too (CT-FILE-002). The two have different keys,
  // because they are different texts of a file.
  readonly match: readonly string[] | null;
  // Glob patterns; empty when absent.
  readonly exclude: readonly string[];
  readonly effect: Effect;
  // Information for display only. It is not part of the rule's identity.
  readonly position: { readonly line: number };
}

// A rule that was read but cannot be used (5.13). It is reported and never evaluated.
export interface InvalidRule {
  readonly line: number;
  readonly reason: string;
}

// Content of a permissions file that is valid but that Core does not evaluate (5.19).
export type UnmodelledKind = 'policies' | 'workspace-trusted' | 'unknown-key' | 'capability' | 'meta-capability';

export interface UnmodelledItem {
  readonly kind: UnmodelledKind;
  readonly line: number;
  // The key or capability name the item is about, when it has one.
  readonly key: string | null;
  readonly reason: string;
}

// Why Kiro refuses the file the rule set came from: the first parse error that has `kiroRefuses` (design 7.2).
export interface FileRefusal {
  // From 1.
  readonly line: number;
  readonly message: string;
}

export interface RuleSet {
  // Present only when Kiro refuses the file (CT-FILE-001, 003, 005, 007, 008, 009, 013). Kiro then denies every tool call,
  // so the evaluator gives every request the verdict `refused-file` and reads no rule.
  readonly refusal?: FileRefusal;
  // The valid rules, which are evaluated.
  readonly rules: readonly Rule[];
  readonly invalid: readonly InvalidRule[];
  readonly unmodelled: readonly UnmodelledItem[];
}

// A reference to the rule that decided, or that also applied. `key` is the identity, `position` the line (information only).
export interface RuleRef {
  readonly scope: string;
  readonly key: string;
  readonly position: number;
}

// Sorted by UTF-16 code unit (the default order of Array.prototype.sort for strings, with no locale involved) and
// without repeats, so that the order and repetition of patterns in a file never change a rule's identity.
function canonicalPatterns(patterns: readonly string[]): string[] {
  return [...new Set(patterns)].sort();
}

type Identity = Pick<Rule, 'scope' | 'capability' | 'match' | 'exclude' | 'effect'>;

// The canonical identity of a rule: a JSON array of scope, capability, match (null or sorted, without repeats),
// exclude (sorted, without repeats) and effect. `position` is not in it. `null` and `[]` give different keys.
export function ruleKey(rule: Identity): string {
  return JSON.stringify([
    rule.scope,
    rule.capability,
    rule.match === null ? null : canonicalPatterns(rule.match),
    canonicalPatterns(rule.exclude),
    rule.effect,
  ]);
}

export function ruleRef(rule: Rule): RuleRef {
  return { scope: rule.scope, key: ruleKey(rule), position: rule.position.line };
}

// The sorted keys of the valid rules, without repeats.
function keySet(ruleSet: Pick<RuleSet, 'rules'>): string[] {
  return [...new Set(ruleSet.rules.map(ruleKey))].sort();
}

// True when two rule sets evaluate alike: the same valid rules, in any order, with any repeats (two refused files are alike). Invalid rules and
// unmodelled content are never evaluated, so they are not part of this; the Verdict flags (5.13, 5.20) carry them.
export function sameRuleSet(a: Pick<RuleSet, 'rules' | 'refusal'>, b: Pick<RuleSet, 'rules' | 'refusal'>): boolean {
  // A refused file evaluates as `refused-file` whatever its rules, so it is never the same as a file that is read.
  if ((a.refusal !== undefined) !== (b.refusal !== undefined)) return false;
  if (a.refusal !== undefined) return true;
  const x = keySet(a);
  const y = keySet(b);
  return x.length === y.length && x.every((key, i) => key === y[i]);
}
