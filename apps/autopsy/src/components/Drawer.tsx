// The drawer (design: "Drawer content"). Every value is a Preact text child, never markup (6.14).
import type { RefObject } from 'preact';
import type { Event, PermissionOutcomeEvent, SourcePointer } from '../core';
import type { DrawerView, MergedView } from '../app/view';
import type { SessionModel } from '../session/build';
import { DECIDER_EXPLANATION } from '../session/deciders';
import { KIND_WORDS, actorWordOf, describeNameSource, describeSource, describeToolName, explainEvent, kindLabelOf } from '../session/describe';
import { blankLinesSummary } from '../session/issues';
import type { Issue } from '../session/issues';
import type { LinkGroup } from '../session/links';
import { RELATION_LABEL } from '../session/links';
import { shortLabel } from '../session/labels';
import { ACTOR_ICON, DECIDER_ICON, actorKeyOf, iconOf, toneOf } from '../session/tones';
import { ArgumentsView } from './ArgumentsView';
import { LongText } from './LongText';
import { Raw } from './Raw';
import { SourceRecords } from './SourceRecords';
import { Icon } from './Icon';
import { timeText } from '../session/time';

export interface DrawerProps {
  readonly view: DrawerView;
  readonly session: SessionModel | null;
  readonly headingRef: RefObject<HTMLHeadingElement | null>;
  readonly onNavigate: (eventIndex: number) => void;
}

const json = (value: unknown): string => JSON.stringify(value, null, 2);

function headingText(view: DrawerView, session: SessionModel | null): string {
  if (view.kind === 'empty') return 'Drawer';
  if (view.kind === 'issue') {
    const i = view.issue;
    if (i.type === 'blank-lines') return blankLinesSummary(i.position, i.lastPosition, i.lineCount);
    return i.type === 'warning' ? 'Warning' : 'Rejected record';
  }
  const e = view.event;
  return session === null ? `#${e.order} ${kindLabelOf(e)}` : `#${e.order} ${shortLabel(e, session.labels)}`;
}

function DeciderBlock({ outcome, requestResolved }: { outcome: PermissionOutcomeEvent | null; requestResolved: boolean }) {
  if (outcome === null) return <p class="decider">{requestResolved ? 'Decider: not shown here.' : 'Decider: no answer was recorded.'}</p>;
  const { decider, deciderBasis } = outcome.data;
  return (
    <div class="decider">
      <p>
        Decider: <strong>{decider}</strong>
      </p>
      <p>
        Basis: <code>{deciderBasis}</code>
      </p>
      <p>{DECIDER_EXPLANATION[deciderBasis]}</p>
    </div>
  );
}

function Linked({ groups, events, onActivate }: { groups: readonly LinkGroup[]; events: readonly Event[]; onActivate: (order: number) => void }) {
  if (groups.length === 0) return null;
  return (
    <section class="linked" aria-label="Linked events">
      <h3>Linked events</h3>
      {groups.map((g) => (
        <div key={g.relation}>
          <h4>{RELATION_LABEL[g.relation]}</h4>
          <ul>
            {g.orders.map((o) => {
              const e = events[o]!;
              const tool = e.kind === 'tool_call' || e.kind === 'tool_result' || e.kind === 'permission_request' ? e.data.tool?.name : undefined;
              return (
                <li key={o}>
                  <button type="button" onClick={() => onActivate(o)}>
                    #{o} {KIND_WORDS[e.kind]}
                    {tool ? `: ${tool}` : ''}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}

/** The text of a message that is a single chunk, shown the way a merged message's text is (6.21). */
function MessageText({ text }: { text: string }) {
  return (
    <section class="merged message-text" aria-label="Message text">
      <h3>Text</h3>
      <LongText text={text} />
    </section>
  );
}

function Stepper({ merged, onNavigate }: { merged: MergedView; onNavigate: (i: number) => void }) {
  return (
    <section class="merged" aria-label="Merged events">
      <p>
        Part {merged.part} of {merged.of}
      </p>
      <div class="stepper-nav">
        <button type="button" aria-disabled={merged.previousIndex === null ? 'true' : undefined} onClick={() => merged.previousIndex !== null && onNavigate(merged.previousIndex)}>
          Previous part
        </button>
        <button type="button" aria-disabled={merged.nextIndex === null ? 'true' : undefined} onClick={() => merged.nextIndex !== null && onNavigate(merged.nextIndex)}>
          Next part
        </button>
      </div>
      <h3>Merged text</h3>
      <LongText text={merged.text} />
    </section>
  );
}

/** Who decided, as a word and an icon. `nobody` is a cancelled or unanswered request. */
function deciderOf(event: Event, outcome: PermissionOutcomeEvent | null): { word: string; icon: 'user' | 'policy' | 'hook' | 'nobody' | 'unknown' } | null {
  const o = event.kind === 'permission_outcome' ? event : event.kind === 'permission_request' ? outcome : null;
  if (event.kind !== 'permission_request' && event.kind !== 'permission_outcome') return null;
  if (o === null) return { word: 'nobody (no answer recorded)', icon: 'nobody' };
  if (o.data.decision === 'cancelled') return { word: 'nobody (nobody could answer)', icon: 'nobody' };
  const d = o.data.decider;
  return { word: d, icon: d === 'user' ? 'user' : d === 'policy' ? 'policy' : 'unknown' };
}

function Facts({ event, session, outcome }: { event: Event; session: SessionModel; outcome: PermissionOutcomeEvent | null }) {
  if (event.kind === 'unrecognized') {
    return (
      <dl class="facts fields">
        <dt>Order</dt>
        <dd>{event.order}</dd>
        <dt>Record type</dt>
        <dd>{event.data.recordType}</dd>
        <dt>Source</dt>
        <dd>{describeSource(event.source)}</dd>
      </dl>
    );
  }
  const tool = event.kind === 'tool_call' || event.kind === 'tool_result' || event.kind === 'permission_request' ? event.data : null;
  const decided = deciderOf(event, outcome);
  return (
    <dl class="facts fields">
      <dt>Kind</dt>
      <dd>{KIND_WORDS[event.kind]}</dd>
      <dt>Actor</dt>
      <dd>{actorWordOf(event)}</dd>
      <dt>Time</dt>
      <dd>{timeText(event.time)}</dd>
      <dt>Order</dt>
      <dd class="num">{event.order}</dd>
      {event.kind === 'hook_run' ? (
        <>
          <dt>Hook name</dt>
          <dd>{event.data.hookName ?? 'not recorded'}</dd>
          <dt>Action type</dt>
          <dd>{event.data.actionType ?? 'not recorded'}</dd>
          <dt>Status</dt>
          <dd>{event.data.status ?? 'not recorded'}</dd>
        </>
      ) : null}
      {tool !== null ? (
        <>
          <dt>Tool</dt>
          <dd>{describeToolName(tool.tool)}</dd>
          <dt>Target</dt>
          <dd>{targetOfEvent(event, session)}</dd>
          <dt>Arguments</dt>
          <dd>{tool.args === null ? 'none recorded' : <ArgumentsView args={tool.args} />}</dd>
        </>
      ) : null}
      {decided !== null ? (
        <>
          <dt>Outcome</dt>
          <dd>{outcomeWord(event, outcome)}</dd>
          <dt>Decider</dt>
          <dd class="with-icon">
            <Icon name={DECIDER_ICON[decided.icon]} />
            <span>{decided.word}</span>
          </dd>
        </>
      ) : null}
      <dt>Source</dt>
      <dd>{describeSource(event.source)}</dd>
      {tool !== null ? (
        <>
          <dt class="details-row">Details</dt>
          <dd class="details-row">
            <details class="event-details">
              <summary>Name source</summary>
              <p>
                <code>{describeNameSource(tool.tool)}</code>
              </p>
            </details>
          </dd>
        </>
      ) : null}
    </dl>
  );
}

function targetOfEvent(event: Event, session: SessionModel): string {
  if (event.kind !== 'tool_call' && event.kind !== 'tool_result' && event.kind !== 'permission_request') return 'none recorded';
  const id = event.data.toolCallId;
  const found = typeof id === 'string' ? session.labels.tools.get(id) : undefined;
  return found?.target ?? 'none recorded';
}

function outcomeWord(event: Event, outcome: PermissionOutcomeEvent | null): string {
  if (event.kind === 'permission_outcome') return event.data.decision === 'cancelled' ? 'cancelled: nobody could answer' : event.data.decision;
  if (event.kind === 'permission_request') {
    if (outcome === null) return 'no answer recorded';
    return outcome.data.decision === 'cancelled' ? 'cancelled: nobody could answer' : outcome.data.decision;
  }
  return '';
}

function RequestDetails({ event, outcome }: { event: Extract<Event, { kind: 'permission_request' }>; outcome: PermissionOutcomeEvent | null }) {
  const d = event.data;
  const t = d.trigger;
  return (
    <section class="request" aria-label="Permission request">
      <h3>Permission request</h3>
      <dl class="facts fields">
        <dt>Interaction</dt>
        <dd>{d.interaction}</dd>
        {d.question !== null ? (
          <>
            <dt>Question</dt>
            <dd>{d.question}</dd>
          </>
        ) : null}
        {d.consentRound !== null ? (
          <>
            <dt>Round</dt>
            <dd>{d.consentRound}</dd>
          </>
        ) : null}
        {d.options.length > 0 ? (
          <>
            <dt>Options</dt>
            <dd>
              <ul>
                {d.options.map((o) => (
                  <li key={o.optionId}>
                    {o.name ?? o.optionId}
                    {o.kind !== null ? ` (${o.kind})` : ''}
                  </li>
                ))}
              </ul>
            </dd>
          </>
        ) : null}
        {t !== null ? (
          <>
            <dt>Capability</dt>
            <dd>{t.capability ?? 'not recorded'}</dd>
            <dt>Resource</dt>
            <dd>{t.resource ?? 'not recorded'}</dd>
            <dt>Matched rule</dt>
            <dd>{t.matchedRule === null ? 'none recorded' : <LongText text={json(t.matchedRule)} />}</dd>
          </>
        ) : null}
      </dl>
      {!d.resolved ? <p>No answer was recorded.</p> : null}
      {d.gatesOrder === null && d.interaction !== 'tool_approval' ? <p>This request gates no tool call.</p> : null}
      <DeciderBlock outcome={outcome} requestResolved={d.resolved} />
    </section>
  );
}

function OutcomeDetails({ event }: { event: PermissionOutcomeEvent }) {
  const d = event.data;
  return (
    <section class="outcome" aria-label="Permission outcome">
      <h3>Permission outcome</h3>
      <dl class="facts fields">
        <dt>Decision</dt>
        <dd>{d.decision === 'cancelled' ? 'cancelled: nobody could answer this request' : d.decision}</dd>
        <dt>Selected option</dt>
        <dd>{d.selectedOption ?? 'none'}</dd>
        <dt>Option kind</dt>
        <dd>{d.optionKind ?? 'not recorded'}</dd>
        <dt>Applies to</dt>
        <dd>{d.appliesTo ?? 'not recorded'}</dd>
      </dl>
      <DeciderBlock outcome={event} requestResolved />
    </section>
  );
}

function IssueView({ issue, session }: { issue: Issue; session: SessionModel }) {
  const lines: SourcePointer[] =
    issue.type === 'blank-lines'
      ? Array.from({ length: issue.lineCount }, (_, k) => ({ ...issue.source, position: issue.source.position + k }))
      : [issue.source];
  return (
    <div class="issue-view">
      <p>{describeSource(issue.source)}</p>
      <p>{issue.type === 'blank-lines' ? `${issue.lineCount} blank ${issue.lineCount === 1 ? 'line' : 'lines'}` : issue.summary}</p>
      {lines.map((p) => (
        <Raw key={p.position} text={session.text} pointer={p} caption={issue.type === 'blank-lines' ? 'Blank line' : 'Source record'} />
      ))}
    </div>
  );
}

export function Drawer({ view, session, headingRef, onNavigate }: DrawerProps) {
  const order = view.kind === 'event' ? view.index : undefined;
  const event = view.kind === 'event' ? view.event : null;
  const decided = event !== null ? deciderOf(event, view.kind === 'event' ? view.outcome : null) : null;
  const tone = event === null ? 'say' : toneOf(event);
  return (
    <>
      <div class={`drawer-head tone-${tone}`}>
        {event !== null ? (
          <span class="drawer-icon">
            <Icon name={iconOf(event)} />
          </span>
        ) : null}
        <h2 id="drawer-heading" tabIndex={-1} ref={headingRef} data-event-order={order}>
          {headingText(view, session)}
        </h2>
        {event !== null && event.kind !== 'unrecognized' ? (
          <p class="drawer-who">
            <span class="with-icon">
              <Icon name={ACTOR_ICON[actorKeyOf(event)]} />
              <span>{actorWordOf(event)}</span>
            </span>
            {decided !== null ? (
              <span class="with-icon">
                <Icon name={DECIDER_ICON[decided.icon]} />
                <span>decider: {decided.word}</span>
              </span>
            ) : null}
          </p>
        ) : null}
      </div>
      {view.kind === 'empty' ? (
        <p class="drawer-empty">No event is selected. Click a marker, press Right or Left on the timeline, or use the jump buttons.</p>
      ) : view.kind === 'issue' && session !== null ? (
        <IssueView issue={view.issue} session={session} />
      ) : view.kind === 'event' && session !== null ? (
        <div class="event-view" key={view.event.order}>
          <p class="explain">{view.event.kind === 'unrecognized' ? 'This record is unrecognized. Autopsy does not interpret it.' : explainEvent(view.event)}</p>
          <div class="col-main">
            <Facts event={view.event} session={session} outcome={view.outcome} />
            {view.event.kind === 'permission_request' ? <RequestDetails event={view.event} outcome={view.outcome} /> : null}
            {view.event.kind === 'permission_outcome' ? <OutcomeDetails event={view.event} /> : null}
            {view.warnings.map((w, i) => (
              <p class="warning" role="note" key={i}>
                Warning: {w}
              </p>
            ))}
            {view.merged !== null ? <Stepper merged={view.merged} onNavigate={onNavigate} /> : null}
            {view.merged === null && view.event.kind === 'message' ? <MessageText text={view.event.data.text} /> : null}
          </div>
          <div class="col-side">
            <Linked
              groups={view.links}
              events={session.events}
              onActivate={(o) => {
                onNavigate(o);
                headingRef.current?.focus();
              }}
            />
            {view.event.kind === 'tool_call' && view.event.data.updates.length > 0 ? (
              <SourceRecords key={view.event.order} event={view.event} text={session.text} />
            ) : (
              <Raw text={session.text} pointer={view.event.source} />
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}
