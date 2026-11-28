// The drawer (design: "Drawer content"). Every value is a Preact text child, never markup (6.14).
import type { RefObject } from 'preact';
import { lineAt } from '../core';
import type { Event, PermissionOutcomeEvent, SourcePointer } from '../core';
import type { DrawerView, MergedView } from '../app/view';
import type { SessionModel } from '../session/build';
import { DECIDER_EXPLANATION } from '../session/deciders';
import { KIND_WORDS, actorWordOf, describeSource, describeToolName, explainEvent, kindLabelOf } from '../session/describe';
import { blankLinesSummary } from '../session/issues';
import type { Issue } from '../session/issues';
import type { LinkGroup } from '../session/links';
import { RELATION_LABEL } from '../session/links';
import { timeText } from '../session/time';

export interface DrawerProps {
  readonly view: DrawerView;
  readonly session: SessionModel | null;
  readonly headingRef: RefObject<HTMLHeadingElement | null>;
  readonly onNavigate: (eventIndex: number) => void;
}

const json = (value: unknown): string => JSON.stringify(value, null, 2);

function headingText(view: DrawerView): string {
  if (view.kind === 'empty') return 'Drawer';
  if (view.kind === 'issue') {
    const i = view.issue;
    if (i.type === 'blank-lines') return blankLinesSummary(i.position, i.lastPosition, i.lineCount);
    return i.type === 'warning' ? 'Warning' : 'Rejected record';
  }
  const e = view.event;
  return e.kind === 'unrecognized' ? `#${e.order} unrecognized record` : `#${e.order} ${kindLabelOf(e)}`;
}

function Raw({ text, pointer, caption }: { text: string; pointer: SourcePointer; caption?: string }) {
  const line = lineAt(text, pointer);
  const where = pointer.unit === 'line' ? `line ${pointer.position}` : `stream index ${pointer.position}`;
  return (
    <section class="raw" aria-label={caption ?? 'Source record'}>
      <h3>
        {caption ?? 'Source record'}, {where} of {pointer.label}
      </h3>
      {line === null ? <p>The source line is not available.</p> : <pre class="raw-view">{line}</pre>}
    </section>
  );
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

function Stepper({ merged, onNavigate }: { merged: MergedView; onNavigate: (i: number) => void }) {
  return (
    <section class="merged" aria-label="Merged events">
      <p>
        Part {merged.part} of {merged.of}
      </p>
      <button type="button" aria-disabled={merged.previousIndex === null ? 'true' : undefined} onClick={() => merged.previousIndex !== null && onNavigate(merged.previousIndex)}>
        Previous part
      </button>
      <button type="button" aria-disabled={merged.nextIndex === null ? 'true' : undefined} onClick={() => merged.nextIndex !== null && onNavigate(merged.nextIndex)}>
        Next part
      </button>
      <h3>Merged text</h3>
      <pre class="raw-view">{merged.text}</pre>
    </section>
  );
}

function Facts({ event }: { event: Event }) {
  if (event.kind === 'unrecognized') {
    return (
      <dl class="facts">
        <dt>Order</dt>
        <dd>{event.order}</dd>
        <dt>Record type</dt>
        <dd>{event.data.recordType}</dd>
      </dl>
    );
  }
  const tool = event.kind === 'tool_call' || event.kind === 'tool_result' || event.kind === 'permission_request' ? event.data : null;
  return (
    <dl class="facts">
      <dt>Kind</dt>
      <dd>{KIND_WORDS[event.kind]}</dd>
      <dt>Actor</dt>
      <dd>{actorWordOf(event)}</dd>
      <dt>Time</dt>
      <dd>{timeText(event.time)}</dd>
      <dt>Order</dt>
      <dd>{event.order}</dd>
      {tool !== null ? (
        <>
          <dt>Tool</dt>
          <dd>{describeToolName(tool.tool)}</dd>
          <dt>Arguments</dt>
          <dd>{tool.args === null ? 'none recorded' : <pre class="raw-view">{json(tool.args)}</pre>}</dd>
        </>
      ) : null}
    </dl>
  );
}

function RequestDetails({ event, outcome }: { event: Extract<Event, { kind: 'permission_request' }>; outcome: PermissionOutcomeEvent | null }) {
  const d = event.data;
  const t = d.trigger;
  return (
    <section class="request" aria-label="Permission request">
      <h3>Permission request</h3>
      <dl class="facts">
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
            <dd>{t.matchedRule === null ? 'none recorded' : <pre class="raw-view">{json(t.matchedRule)}</pre>}</dd>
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
      <dl class="facts">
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
  return (
    <>
      <h2 id="drawer-heading" tabIndex={-1} ref={headingRef} data-event-order={order}>
        {headingText(view)}
      </h2>
      {view.kind === 'empty' ? (
        <p class="drawer-empty">No event is selected. Click a marker, press Right or Left on the timeline, or use the jump buttons.</p>
      ) : view.kind === 'issue' && session !== null ? (
        <IssueView issue={view.issue} session={session} />
      ) : view.kind === 'event' && session !== null ? (
        <div class="event-view">
          <p class="explain">{view.event.kind === 'unrecognized' ? 'This record is unrecognized. Autopsy does not interpret it.' : explainEvent(view.event)}</p>
          <Facts event={view.event} />
          <p>{describeSource(view.event.source)}</p>
          {view.event.kind === 'permission_request' ? <RequestDetails event={view.event} outcome={view.outcome} /> : null}
          {view.event.kind === 'permission_outcome' ? <OutcomeDetails event={view.event} /> : null}
          {view.warnings.map((w, i) => (
            <p class="warning" role="note" key={i}>
              Warning: {w}
            </p>
          ))}
          <Linked
            groups={view.links}
            events={session.events}
            onActivate={(o) => {
              onNavigate(o);
              headingRef.current?.focus();
            }}
          />
          {view.merged !== null ? <Stepper merged={view.merged} onNavigate={onNavigate} /> : null}
          <Raw text={session.text} pointer={view.event.source} />
        </div>
      ) : null}
    </>
  );
}
