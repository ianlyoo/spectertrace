// The view model: plain data that components read (design: "State model"). Pure, so properties run without a DOM.
import type { Event, PermissionOutcomeEvent, TrailEntry } from '../core';
import type { AppState } from './state';
import type { SessionModel } from '../session/build';
import type { Issue } from '../session/issues';
import type { LinkGroup } from '../session/links';
import type { MarkerText } from '../session/describe';
import { shortLabel } from '../session/labels';
import { momentEventOf, momentWords } from '../session/moment';
import { ACTOR_ICON, actorKeyOf, iconOf, toneOf } from '../session/tones';
import type { IconName, Tone } from '../session/tones';
import { describeItem, describeMarker } from '../session/describe';
import { jumpStates } from '../nav/jumps';
import type { JumpName, JumpState } from '../nav/jumps';

export interface MarkerView {
  readonly type: 'marker';
  readonly key: string;
  readonly itemIndex: number;
  readonly firstEvent: number;
  readonly text: MarkerText;
  /** The accessible name. */
  readonly label: string;
  /** The visible short label read from the Event. */
  readonly short: string;
  readonly tone: Tone;
  readonly icon: IconName;
  readonly actorIcon: IconName;
  /** A turn boundary is drawn as a rule, not a chip. */
  readonly rule: boolean;
  /** True for the Marker of the sample's Moment. */
  readonly moment: boolean;
  readonly cursor: boolean;
  readonly selected: boolean;
  readonly open: boolean;
  readonly unrecognized: boolean;
  readonly permission: boolean;
  readonly issueCount: number;
}
export interface GapView {
  readonly type: 'gap';
  readonly key: string;
  readonly issueKey: string;
  readonly issueType: Issue['type'];
  readonly text: string;
}
export type SlotView = MarkerView | GapView;

export interface MergedView {
  readonly part: number;
  readonly of: number;
  readonly previousIndex: number | null;
  readonly nextIndex: number | null;
  readonly text: string;
}

export type DrawerView =
  | { readonly kind: 'empty' }
  | { readonly kind: 'issue'; readonly issue: Issue }
  | {
      readonly kind: 'event';
      readonly event: Event;
      readonly index: number;
      readonly merged: MergedView | null;
      readonly links: readonly LinkGroup[];
      readonly outcome: PermissionOutcomeEvent | null;
      readonly warnings: readonly string[];
    };

export type AnswerWord = 'accepted' | 'rejected' | 'answered' | 'cancelled' | 'unknown' | 'pending' | 'unresolved';

export interface TrailRow {
  readonly key: string;
  readonly startOrder: number;
  readonly question: string;
  readonly answer: AnswerWord;
  readonly gated: string | null;
  readonly decider: 'user' | 'policy' | 'unknown' | null;
  readonly entry: TrailEntry;
}
export interface DeciderCounts {
  readonly user: number;
  readonly policy: number;
  readonly unknown: number;
  readonly unresolved: number;
}

export type EmptyState = 'no-session' | 'zero-events' | 'empty-file' | 'whitespace-only' | 'all-rejected' | null;

export interface IssueRowView {
  readonly issue: Issue;
  readonly active: boolean;
}

export interface ViewModel {
  readonly hasSession: boolean;
  readonly slots: readonly SlotView[];
  readonly cursor: number;
  readonly drawer: DrawerView;
  readonly trail: readonly TrailRow[];
  readonly trailCounts: DeciderCounts;
  readonly issues: readonly IssueRowView[];
  readonly empty: EmptyState;
  readonly controls: Record<JumpName, JumpState>;
  /** Order of the Moment's Event and the sentence for the callout, or null. */
  readonly moment: { readonly event: number; readonly description: string } | null;
}

const ANSWER: Record<string, AnswerWord> = { accept: 'accepted', reject: 'rejected', answered: 'answered', cancelled: 'cancelled', unknown: 'unknown' };

export function answerWord(entry: TrailEntry): AnswerWord {
  if (entry.outcome === null) return entry.request !== null && !entry.request.data.resolved ? 'unresolved' : 'pending';
  return ANSWER[entry.decision] ?? 'unknown';
}

function questionOf(entry: TrailEntry): string {
  const req = entry.request;
  if (req === null) return 'no request recorded';
  const d = req.data;
  const trigger = d.question ?? (d.tool ? `permission to run ${d.tool.name}` : null);
  return trigger ?? `${d.interaction} request`;
}

export function trailRows(trail: readonly TrailEntry[]): TrailRow[] {
  return trail.map((entry) => {
    const start = (entry.request ?? entry.outcome) as Event;
    return {
      key: `trail:${start.order}`,
      startOrder: start.order,
      question: questionOf(entry),
      answer: answerWord(entry),
      gated: entry.gates?.data.tool?.name ?? null,
      decider: entry.decider,
      entry,
    };
  });
}

export function deciderCounts(trail: readonly TrailEntry[]): DeciderCounts {
  let user = 0;
  let policy = 0;
  let unknown = 0;
  let unresolved = 0;
  for (const e of trail) {
    if (e.decider === null) unresolved++;
    else if (e.decider === 'user') user++;
    else if (e.decider === 'policy') policy++;
    else unknown++;
  }
  return { user, policy, unknown, unresolved };
}

function emptyKind(session: SessionModel | null): EmptyState {
  if (session === null) return 'no-session';
  if (session.events.length > 0) return null;
  if (session.text.length === 0) return 'empty-file';
  if (session.text.trim().length === 0) return 'whitespace-only';
  if (session.rejected.length > 0) return 'all-rejected';
  return 'zero-events';
}

function slotViews(session: SessionModel, cursorItem: number, selectedItem: number, momentItem: number): SlotView[] {
  const gapKey = new Map(session.issues.map((i) => [i.key, i] as const));
  const out: SlotView[] = [];
  const slots = session.slots;
  for (let s = 0; s < slots.length; s++) {
    const slot = slots[s]!;
    if (slot.type === 'gap') {
      const issue = gapKey.get(slot.issueKey)!;
      out.push({
        type: 'gap',
        key: `gap:${slot.issueKey}`,
        issueKey: slot.issueKey,
        issueType: issue.type,
        text: issue.type === 'blank-lines' ? `blank ×${issue.lineCount}` : 'rejected',
      });
      continue;
    }
    let issueCount = 0;
    for (let n = s + 1; n < slots.length && slots[n]!.type === 'gap'; n++) issueCount++;
    const item = session.items[slot.itemIndex]!;
    const firstEvent = session.firstEventOfItem[slot.itemIndex]!;
    const first = session.events[firstEvent]!;
    const text = describeMarker(first, item.eventOrders.length);
    out.push({
      type: 'marker',
      key: `item:${slot.itemIndex}`,
      itemIndex: slot.itemIndex,
      firstEvent,
      text,
      short: shortLabel(first, session.labels),
      tone: toneOf(first),
      icon: iconOf(first),
      actorIcon: ACTOR_ICON[actorKeyOf(first)],
      rule: first.kind === 'turn_boundary',
      moment: slot.itemIndex === momentItem,
      label:
        describeItem(first, { position: firstEvent + 1, total: session.events.length, mergedCount: item.eventOrders.length, issueCount }) +
        (slot.itemIndex === momentItem ? ', the moment of this sample' : '') +
        (slot.itemIndex === selectedItem ? ', selected' : ''),
      cursor: slot.itemIndex === cursorItem,
      selected: slot.itemIndex === selectedItem,
      open: text.open,
      unrecognized: first.kind === 'unrecognized',
      permission: first.kind === 'permission_request',
      issueCount,
    });
  }
  return out;
}

function mergedView(session: SessionModel, index: number): MergedView | null {
  const itemIndex = session.itemOfEvent[index]!;
  const item = session.items[itemIndex]!;
  if (item.eventOrders.length < 2) return null;
  const part = item.eventOrders.indexOf(index);
  const text = item.eventOrders
    .map((o) => {
      const e = session.events[o]!;
      return e.kind === 'message' ? e.data.text : '';
    })
    .join('');
  return {
    part: part + 1,
    of: item.eventOrders.length,
    previousIndex: part > 0 ? item.eventOrders[part - 1]! : null,
    nextIndex: part < item.eventOrders.length - 1 ? item.eventOrders[part + 1]! : null,
    text,
  };
}

function drawerView(state: AppState, session: SessionModel): DrawerView {
  if (state.activeIssue !== null) {
    const issue = session.issues.find((i) => i.key === state.activeIssue);
    if (issue) return { kind: 'issue', issue };
  }
  const selected = state.timeline?.selected ?? null;
  if (selected === null) return { kind: 'empty' };
  const index = selected.order;
  let outcome: PermissionOutcomeEvent | null = null;
  if (selected.kind === 'permission_request') {
    const group = session.links.of(selected.order).find((g) => g.relation === 'outcome');
    const o = group ? session.events[group.orders[0]!] : undefined;
    outcome = o?.kind === 'permission_outcome' ? o : null;
  }
  const warnings = session.warnings
    .filter((w) => w.source.unit === selected.source.unit && w.source.position === selected.source.position)
    .map((w) => w.message);
  return { kind: 'event', event: selected, index, merged: mergedView(session, index), links: session.links.of(selected.order), outcome, warnings };
}

const NO_JUMPS = jumpStates({ events: [], issues: [] }, -1, null);
const NO_COUNTS: DeciderCounts = { user: 0, policy: 0, unknown: 0, unresolved: 0 };

export function selectView(state: AppState): ViewModel {
  const session = state.session;
  const timeline = state.timeline;
  if (session === null || timeline === null) {
    return { hasSession: false, slots: [], cursor: -1, drawer: { kind: 'empty' }, trail: [], trailCounts: NO_COUNTS, issues: [], empty: 'no-session', controls: NO_JUMPS, moment: null };
  }
  const cursorItem = timeline.cursor >= 0 ? session.itemOfEvent[timeline.cursor]! : -1;
  const selectedItem = timeline.selected !== null ? session.itemOfEvent[timeline.selected.order]! : -1;
  const momentEvent = momentEventOf(session);
  const momentItem = momentEvent === null ? -1 : session.itemOfEvent[momentEvent]!;
  return {
    hasSession: true,
    slots: slotViews(session, cursorItem, selectedItem, momentItem),
    cursor: timeline.cursor,
    drawer: drawerView(state, session),
    trail: trailRows(timeline.trail),
    trailCounts: deciderCounts(timeline.trail),
    issues: session.issues.map((issue) => ({ issue, active: issue.key === state.activeIssue })),
    empty: emptyKind(session),
    controls: jumpStates(session, timeline.cursor, state.activeIssue),
    moment: momentEvent === null ? null : { event: momentEvent, description: momentWords(session, momentEvent) },
  };
}
