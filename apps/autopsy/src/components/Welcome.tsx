import type { RefObject } from 'preact';
import { optionText } from '../load/options';
import type { SampleOption } from '../load/options';
import { HERO_SAMPLE_IDS, INCIDENT_SAMPLE_ID } from '../app/constants';
import { Icon } from './Icon';

export interface WelcomeProps {
  readonly samples: readonly SampleOption[];
  /** True while a file is dragged over the page. */
  readonly dragging: boolean;
  readonly fileRef: RefObject<HTMLInputElement | null>;
  readonly onSample: (id: string) => void;
}

/** The empty state: what Autopsy is for, one first action, and the drop target around the panel. */
export function Welcome({ samples, dragging, fileRef, onSample }: WelcomeProps) {
  const incident = samples.find((s) => s.id === INCIDENT_SAMPLE_ID) ?? samples[0];
  const hero = samples.filter((s) => s !== incident && HERO_SAMPLE_IDS.includes(s.id));
  const more = samples.filter((s) => !HERO_SAMPLE_IDS.includes(s.id));
  const list = (items: readonly SampleOption[]) => (
    <ul>
      {items.map((s) => (
        <li key={s.id}>
          <button type="button" class="link" onClick={() => onSample(s.id)}>
            {optionText(s)}
          </button>
        </li>
      ))}
    </ul>
  );
  return (
    <section class={dragging ? 'welcome is-over' : 'welcome'} aria-labelledby="welcome-heading" data-testid="welcome">
      <div class="welcome-panel">
        <h2 id="welcome-heading">Find the step that mattered</h2>
        <p>
          Autopsy replays one Kiro agent session on a single timeline. Every tool call, permission request, answer and hook run is there, with the record it came from and who decided it.
        </p>
        <p>The log is read in this browser tab and never leaves it. Drop a file anywhere on this page, or start with a sample.</p>
        <div class="welcome-actions">
          {incident !== undefined ? (
            <button type="button" class="primary target" onClick={() => onSample(incident.id)}>
              <Icon name="target" />
              <span>Open the Incident</span>
            </button>
          ) : null}
          <button type="button" class="target" onClick={() => fileRef.current?.click()}>
            <Icon name="open" />
            <span>Open a log file</span>
          </button>
        </div>
        {hero.length > 0 ? (
          <div class="welcome-others">
            <h3>More ways in</h3>
            {list(hero)}
          </div>
        ) : null}
        {more.length > 0 ? (
          <details class="welcome-more">
            <summary>More samples</summary>
            {list(more)}
          </details>
        ) : null}
      </div>
    </section>
  );
}
