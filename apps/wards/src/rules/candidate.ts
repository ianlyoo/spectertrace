// A Candidate: Core's reading of one Rule text (design 4.1). Wards reads no rule and judges none. Everything here is
// Core's answer, sorted into the lists that the page shows.
import { formatRules, lookupCheckedShape, parsePermissions } from '../core';
import type { InvalidRule, ParseError, Rule, RuleSet, ShapeLookup, UnmodelledItem } from '../core';

export type Name = 'A' | 'B';
// The comparison's two editors, and the one editor of Permission Golf (14.2).
export type EditorName = Name | 'Golf';

export type ShapeReason = Extract<ShapeLookup, { checked: false }>['reason'];

export type CopyState =
  | { readonly checked: true; readonly versions: readonly string[]; readonly rows: readonly string[] }
  // `shape` is Core's reading of the rule's shape, null when it is not a rule (9.3).
  | { readonly checked: false; readonly reason: ShapeReason; readonly shape: Extract<ShapeLookup, { checked: false }>['shape'] };

// One valid rule of a Candidate (3.9).
export interface RuleEntry {
  readonly rule: Rule;
  readonly line: number;
  // The rule as written by Core's `formatRules`, for display.
  readonly text: string;
  readonly copy: CopyState;
}

export interface Candidate {
  readonly name: EditorName;
  readonly text: string;
  readonly ruleSet: RuleSet;
  readonly errors: readonly ParseError[];
  readonly invalid: readonly InvalidRule[];
  readonly unmodelled: readonly UnmodelledItem[];
  readonly entries: readonly RuleEntry[];
  // No rule and nothing to report (3.8): the Candidate is Kiro's built-in defaults only.
  readonly empty: boolean;
  // Set when this is the previous Candidate kept because the new text is larger than Core reads (3.13): Core's error.
  readonly keptPrevious: ParseError | null;
}

function entryOf(rule: Rule): RuleEntry {
  const shape = lookupCheckedShape(rule);
  const copy: CopyState = shape.checked ? { checked: true, versions: shape.versions, rows: shape.rows } : { checked: false, reason: shape.reason, shape: shape.shape };
  return { rule, line: rule.position.line, text: formatRules([rule]), copy };
}

// Core refuses a text over its size limit with one error that carries the code `text-too-large`.
const isOversize = (errors: readonly ParseError[]): ParseError | null => errors.find((e) => e.code === 'text-too-large') ?? null;

// Reads `text` with Core's parser. A text that Core refuses for its size keeps `previous` (3.13).
export function parseCandidate(name: EditorName, text: string, previous: Candidate | null): Candidate {
  const { ruleSet, errors } = parsePermissions(text, name);
  const oversize = isOversize(errors);
  if (oversize !== null && previous !== null) return { ...previous, keptPrevious: oversize };
  return {
    name,
    text,
    ruleSet,
    errors,
    invalid: ruleSet.invalid,
    unmodelled: ruleSet.unmodelled,
    entries: ruleSet.rules.map(entryOf),
    empty: ruleSet.rules.length === 0 && errors.length === 0 && ruleSet.invalid.length === 0 && ruleSet.unmodelled.length === 0,
    keptPrevious: null,
  };
}
