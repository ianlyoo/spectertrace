// Words for Core's messages (3.4a, 4.7, 4.16, design 5.1 "Words"). Core writes its reasons for people who read the
// Conformance table, with row ids and decision ids in brackets. Wards shows the sentence without them and keeps the ids
// for a "checked against" disclosure. This file only removes and repairs; it never decides or rewrites a meaning.

// A row id has the shape CT-FILE-001: capitals, then dashed parts. The patterns are literals (the model holds no dynamic regular expression).
// "(CT-FILE-001)", "(CT-HEADLESS-001, CT-FILE-002)", "(CT-HEADLESS-001 to 004)".
const ROW_IDS = /\s*\(([A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+(?:[,\s]+(?:[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+|\d+|to|and))*)\)/g;
const ONE_ID = /[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+/g;
// "(decision P3)".
const DECISION = /\s*\(decision (P\d)\)/g;
// The sentence that `diverge` adds for a Request built from a declared tool row (replay-core design 5.10).
const DECLARED_SENTENCE = /\s*The tool mapping for this request is declared by the adapter(?: \([^)]*\))?, not recorded in Kiro\./;
// Core's count sentence is "the most restrictive effect among the 1 rule that apply".
const ONE_RULE = /\b(the 1 rule) that apply\b/g;

export interface Plain {
  readonly text: string;
  // The ids that were taken out, in order of first appearance, without repeats.
  readonly ids: readonly string[];
}

const idsIn = (group: string): string[] => group.match(ONE_ID) ?? [];

// The message without ids and with the number agreeing with its noun. `declared` drops the sentence that the declared-row
// note replaces (4.16).
export function plain(message: string, options: { readonly declared?: boolean } = {}): Plain {
  const ids: string[] = [];
  let text = message;
  if (options.declared === true) text = text.replace(DECLARED_SENTENCE, '');
  text = text.replace(ROW_IDS, (_all, group: string) => {
    ids.push(...idsIn(group));
    return '';
  });
  text = text.replace(DECISION, (_all, id: string) => {
    ids.push(id);
    return '';
  });
  text = text.replace(ONE_RULE, '$1 that applies');
  return { text, ids: [...new Set(ids)] };
}

// The sentence of 4.16.
export const DECLARED_NOTE =
  "This log names an action (read or write) and not a Kiro tool. Wards reads it as reading or writing a file, and Kiro's own recordings do not show that mapping.";
