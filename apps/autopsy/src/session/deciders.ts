// Plain-words explanations of Core's `deciderBasis` codes (6.5). Typed with Core's union, so a new member is a compile
// error until it has a sentence. There is no runtime fallback.
import type { Decider, DeciderBasis } from '../core';

export const DECIDER_EXPLANATION: Record<DeciderBasis, string> = {
  'ide-option-selected':
    "The IDE recorded an option being selected in a prompt shown to the user. The log has no field that names who chose, so 'user' is inferred from the record kind.",
  'no-selection-recorded': 'The session file shows no option being selected, so it does not say who answered.',
  'acp-no-decider-field': 'This log has no field that says who answered.',
  'acp-cancelled-no-responder':
    'The request was cancelled and no option was selected, as happens in a headless run. Nobody could answer it, and no rule decided it.',
  'approval-reviewer-recorded': "The approval log names the reviewer who decided, so the decider is the person the log records.",
  'approval-no-answer': 'The approval log records that nobody answered the review, so no one decided.',
};

// The Decider block text: the value, then the explanation. For `unknown` the text names neither a person nor a rule (6.6).
export function describeDecider(decider: Decider, basis: DeciderBasis): string {
  return `${decider}. ${DECIDER_EXPLANATION[basis]}`;
}
