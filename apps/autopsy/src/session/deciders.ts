// Plain-words explanations of Core's `deciderBasis` codes (6.5). Typed with Core's union, so a new member is a compile
// error until it has a sentence. There is no runtime fallback.
import type { Decider, DeciderBasis } from '../core';

export const DECIDER_EXPLANATION: Record<DeciderBasis, string> = {
  'ide-option-selected':
    "The IDE recorded an option being selected in a prompt shown to the user. The log has no field that names who chose, so 'user' is inferred from the record kind.",
  'no-selection-recorded': 'The session file shows no option being selected, so it does not say who answered.',
  'acp-no-decider-field': 'This log has no field that says who answered.',
};

// The Decider block text: the value, then the explanation. For `unknown` the text names neither a person nor a rule (6.6).
export function describeDecider(decider: Decider, basis: DeciderBasis): string {
  return `${decider}. ${DECIDER_EXPLANATION[basis]}`;
}
