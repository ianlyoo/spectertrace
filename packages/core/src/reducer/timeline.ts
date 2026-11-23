// Timeline state and its reducer (design 6.1, Requirement 4).
//
// The state is what an app needs to scrub through one log: the Events, a cursor, the selected Event. The reducer is
// a pure function of (state, action): no clock, no randomness, no I/O, and it never changes its inputs (4.1, 4.7).
// Same Events and same actions give deeply equal states, every time (4.8).
//

import type { Event } from '../contract/event.js';
import { validateEvents } from '../contract/validate.js';
import { buildTrail, trailAt } from './trail.js';
import type { TrailEntry } from './trail.js';

export interface TimelineState {
  // The Events of the log, as given. Validated at creation.
  readonly events: readonly Event[];
  // An index into `events`, from 0 to events.length - 1. -1 only when there are no Events.
  readonly cursor: number;
  // The Event the user picked, or null. It is independent of the cursor.
  readonly selected: Event | null;
  // The decisions up to the cursor: the permission requests and outcomes at or before it, in order, each with the
  // tool call it gates and who decided (4.5). Recomputed when the cursor moves.
  readonly trail: readonly TrailEntry[];
  // The decisions of the whole log, computed once. `trail` is the part of it that the cursor has reached.
  readonly trailAll: readonly TrailEntry[];
}

export type TimelineAction =
  // Move the cursor to an index. The number is truncated toward zero and clamped to the valid range (4.4).
  | { readonly type: 'moveCursor'; readonly to: number }
  // Move the cursor by an offset. Exactly `moveCursor` to `cursor + by`, so a step is a cursor move (4.9).
  | { readonly type: 'step'; readonly by: number }
  // Select the Event whose `order` is given. An order that no Event has changes nothing (4.6).
  | { readonly type: 'select'; readonly order: number };

// Creates the state for a log of Events: the cursor on the first Event (or -1 when there are none) and nothing
// selected (4.3). The Events must satisfy the log contract: adapter output always does. This is the one function
// of the core that throws, and only for Events that no adapter can produce, with a message that names the first
// violation.
export function createTimeline(events: readonly Event[]): TimelineState {
  const violations = validateEvents(events);
  const first = violations[0];
  if (first !== undefined) {
    const where = first.order === null ? first.field : `event ${first.order}, ${first.field}`;
    throw new TypeError(`createTimeline: the events do not satisfy the log contract (${violations.length} violation(s)); first: ${first.code} at ${where}: ${first.message}`);
  }
  const trailAll = buildTrail(events);
  const start = events[0];
  return { events, cursor: events.length === 0 ? -1 : 0, selected: null, trail: start === undefined ? [] : trailAt(trailAll, start.order), trailAll };
}

// Truncates toward zero, then clamps to [0, last]. NaN has no position, so it gives null. -0 becomes 0.
function clampIndex(to: number, last: number): number | null {
  if (Number.isNaN(to)) return null;
  const clamped = Math.min(Math.max(Math.trunc(to), 0), last);
  return clamped === 0 ? 0 : clamped;
}

function moveTo(state: TimelineState, to: number): TimelineState {
  if (state.events.length === 0) return state;
  const next = clampIndex(to, state.events.length - 1);
  if (next === null || next === state.cursor) return state;
  const at = state.events[next] as Event;
  return { ...state, cursor: next, trail: trailAt(state.trailAll, at.order) };
}

// Events are in increasing `order` (the contract guarantees it), so a binary search finds one.
function indexOfOrder(events: readonly Event[], order: number): number {
  let low = 0;
  let high = events.length - 1;
  while (low <= high) {
    const mid = (low + high) >>> 1;
    const found = (events[mid] as Event).order;
    if (found === order) return mid;
    if (found < order) low = mid + 1;
    else high = mid - 1;
  }
  return -1;
}

function selectOrder(state: TimelineState, order: number): TimelineState {
  if (!Number.isSafeInteger(order)) return state;
  const index = indexOfOrder(state.events, order);
  if (index < 0) return state;
  const event = state.events[index] as Event;
  return state.selected === event ? state : { ...state, selected: event };
}

// Returns the new state, or the same object when the action changes nothing.
export function reduceTimeline(state: TimelineState, action: TimelineAction): TimelineState {
  switch (action.type) {
    case 'moveCursor':
      return moveTo(state, action.to);
    case 'step':
      // An empty log has no cursor to step from.
      return state.cursor < 0 ? state : moveTo(state, state.cursor + action.by);
    case 'select':
      return selectOrder(state, action.order);
    default:
      // An action of an unknown type (a caller that bypasses the types) changes nothing.
      return state;
  }
}
