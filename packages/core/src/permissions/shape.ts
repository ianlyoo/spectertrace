// Rule shapes (design 7.7, requirements 5.21 and 5.22).
//
// Wards offers a copy button, and the words "checked in Kiro", only for a rule that Kiro was seen to treat as the
// profile records. That is decided by the shape of the rule: its capability, its effect, and the syntax its patterns
// use. The shape is deliberately coarse and exact: a rule is a checked shape only when its whole shape equals a
// listed one. Nothing here depends on a Request, a Mode or a Verdict.

import { patternFeatures } from './glob.js';
import type { PatternFeature } from './glob.js';
import { EFFECTS } from './rules.js';
import type { Effect, Rule } from './rules.js';

export type { PatternFeature } from './glob.js';

export interface RuleShape {
  readonly capability: string;
  readonly effect: Effect;
  // `absent` for a rule with no match field; otherwise the sorted union of the features of its patterns (an empty list
  // gives the empty union).
  readonly match: 'absent' | readonly PatternFeature[];
  // `absent` for no exclude (an empty list is no exclude); otherwise the sorted union of the features.
  readonly exclude: 'absent' | readonly PatternFeature[];
}

// What the profile lists for a shape that was run in Kiro: the Kiro versions, and the Conformance rows that show it.
export interface CheckedShapeEntry {
  readonly shape: RuleShape;
  readonly versions: readonly string[];
  readonly rows: readonly string[];
}

export type ShapeInput = Pick<Rule, 'capability' | 'match' | 'exclude' | 'effect'>;

function featuresOf(patterns: readonly string[]): PatternFeature[] {
  return [...new Set(patterns.flatMap((p) => patternFeatures(p)))].sort() as PatternFeature[];
}

export function shapeOf(rule: ShapeInput): RuleShape {
  return {
    capability: rule.capability,
    effect: rule.effect,
    match: rule.match === null ? 'absent' : featuresOf(rule.match),
    exclude: rule.exclude.length === 0 ? 'absent' : featuresOf(rule.exclude),
  };
}

// Two shapes are the same shape exactly when their keys are equal.
export function shapeKey(shape: RuleShape): string {
  return JSON.stringify([shape.capability, shape.effect, shape.match, shape.exclude]);
}

const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

// Reads a value as the input of `shapeOf`, or null when it is not a Rule-like value: an object with a non-empty
// capability, one of the four effects, a match that is null or a list of texts (an empty list is a rule that applies to
// every path, CT-FILE-002), and an exclude list of texts.
// Reads own properties only and never throws.
export function readShapeInput(value: unknown): ShapeInput | null {
  try {
    if (typeof value !== 'object' || value === null) return null;
    const own = (key: string): unknown => (Object.hasOwn(value, key) ? (value as Record<string, unknown>)[key] : undefined);
    const capability = own('capability');
    const effect = own('effect');
    const match = own('match');
    const exclude = own('exclude');
    if (typeof capability !== 'string' || capability === '') return null;
    if (typeof effect !== 'string' || !(EFFECTS as readonly string[]).includes(effect)) return null;
    if (!(match === null || isStringArray(match))) return null;
    if (!isStringArray(exclude)) return null;
    return { capability, effect: effect as Effect, match, exclude };
  } catch {
    return null;
  }
}
