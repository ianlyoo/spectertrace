// A Candidate: Core's reading of one Rule text (design 4.1). Wards reads no rule and judges none. Everything here is
// Core's answer, sorted into the lists that the page shows.
import { formatRules, lookupCheckedShape, parsePermissions } from '../core';
import type { InvalidRule, ParseError, Rule, RuleSet, ShapeLookup, UnmodelledItem } from '../core';

export type Name = 'A' | 'B';

export type ShapeReason = Extract<ShapeLookup, { checked: false }>['reason'];

export type CopyState =
  | { readonly checked: true; readonly versions: readonly string[]; readonly rows: readonly string[] }
  | { readonly checked: false; readonly reason: ShapeReason };

// One valid rule of a Candidate (3.9).
export interface RuleEntry {
  readonly rule: Rule;
  readonly line: number;
  // The rule as written by Core's `formatRules`, for display.
  readonly text: string;
  readonly copy: CopyState;
}

export interface Candidate {
  readonly name: Name;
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
  const copy: CopyState = shape.checked ? { checked: true, versions: shape.versions, rows: shape.rows } : { checked: false, reason: shape.reason };
  return { rule, line: rule.position.line, text: formatRules([rule]), copy };
}

// Core refuses a text over its size limit with one error and no rule. Core exports no limit and no code for it, so the
// refusal is recognised by Core's own wording (an open point for Core: export the limit).
const isOversize = (errors: readonly ParseError[]): ParseError | null => {
  const only = errors.length === 1 ? errors[0] : undefined;
  return only !== undefined && /^the text is larger than/.test(only.message) ? only : null;
};

// Reads `text` with Core's parser. A text that Core refuses for its size keeps `previous` (3.13).
export function parseCandidate(name: Name, text: string, previous: Candidate | null): Candidate {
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
