// Tones and icon names per kind, actor and decision (design: "Visual system"). Pure tables, no JSX, so the view model and
// the tests can read them. The tables are total, so a new Core kind is a compile error.
import type { Actor, Event, EventKind } from '../core';

export type Tone = 'call' | 'result' | 'ask' | 'accept' | 'reject' | 'nobody' | 'hook' | 'say' | 'unrec';

export const TONES: readonly Tone[] = ['call', 'result', 'ask', 'accept', 'reject', 'nobody', 'hook', 'say', 'unrec'];

export const ICON_NAMES = [
  'prompt',
  'message',
  'thought',
  'tool-call',
  'tool-result',
  'request',
  'outcome-accept',
  'outcome-reject',
  'outcome-nobody',
  'hook',
  'usage',
  'turn',
  'unrecognized',
  'user',
  'agent',
  'policy',
  'nobody',
  'unknown',
  'mark',
  'open',
  'chevron',
  'chevron-left',
  'chevron-right',
  'copy',
  'check',
  'external',
  'source',
  'target',
] as const;

export type IconName = (typeof ICON_NAMES)[number];

/** The icon of a kind, before the refinements of `iconOf` (reasoning messages, outcomes). */
export const KIND_ICON: Record<EventKind, IconName> = {
  prompt: 'prompt',
  message: 'message',
  tool_call: 'tool-call',
  tool_result: 'tool-result',
  permission_request: 'request',
  permission_outcome: 'outcome-accept',
  hook_run: 'hook',
  usage: 'usage',
  turn_boundary: 'turn',
  unrecognized: 'unrecognized',
};

export const KIND_TONE: Record<EventKind, Tone> = {
  prompt: 'say',
  message: 'say',
  tool_call: 'call',
  tool_result: 'result',
  permission_request: 'ask',
  permission_outcome: 'accept',
  hook_run: 'hook',
  usage: 'say',
  turn_boundary: 'say',
  unrecognized: 'unrec',
};

/** Who or what answered, as an icon. `nobody` is a cancelled request: no person and no rule answered it. */
export type DeciderKey = Actor | 'unknown' | 'nobody';

export const ACTOR_ICON: Record<DeciderKey, IconName> = {
  user: 'user',
  agent: 'agent',
  hook: 'hook',
  policy: 'policy',
  unknown: 'unknown',
  nobody: 'nobody',
};

export const DECIDER_ICON: Record<'user' | 'policy' | 'hook' | 'nobody' | 'unknown', IconName> = {
  user: 'user',
  policy: 'policy',
  hook: 'hook',
  nobody: 'nobody',
  unknown: 'unknown',
};

/** Tone of a permission decision. Accepted and answered are green, rejected is red; nobody, unknown and unresolved are violet. */
export function decisionTone(decision: string | null): 'accept' | 'reject' | 'nobody' | 'ask' {
  if (decision === 'accept' || decision === 'accepted' || decision === 'answered') return 'accept';
  if (decision === 'reject' || decision === 'rejected') return 'reject';
  if (decision === 'pending') return 'ask';
  return 'nobody';
}

export function toneOf(event: Event): Tone {
  return event.kind === 'permission_outcome' ? decisionTone(event.data.decision) : KIND_TONE[event.kind];
}

export function iconOf(event: Event): IconName {
  switch (event.kind) {
    case 'message':
      return event.data.channel === 'reasoning' ? 'thought' : 'message';
    case 'permission_outcome': {
      const tone = decisionTone(event.data.decision);
      return tone === 'accept' ? 'outcome-accept' : tone === 'reject' ? 'outcome-reject' : 'outcome-nobody';
    }
    default:
      return KIND_ICON[event.kind];
  }
}

/** Actor key for the icon: a cancelled outcome has actor `policy` in Core, but nobody answered it. */
export function actorKeyOf(event: Event): DeciderKey {
  return event.kind === 'permission_outcome' && event.data.decision === 'cancelled' ? 'nobody' : event.actor;
}
