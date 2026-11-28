import type { ComponentChildren, RefObject } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import type { Format } from '../session/build';
import { optionText } from '../load/options';
import type { SampleOption } from '../load/options';
import { HERO_SAMPLE_IDS, REPO_URL, WARDS_HREF } from '../app/constants';
import { Icon } from './Icon';

export interface LoadControlsProps {
  readonly id: string;
  readonly samples: readonly SampleOption[];
  /** The id of the open sample, or '' when a file or nothing is open. The Sample select shows it. */
  readonly sampleId: string;
  readonly choice: 'auto' | Format;
  readonly canRetryAsAcp: boolean;
  /** Narrow screens: the group is shown only while this is true. CSS decides; the markup is the same at every width. */
  readonly open: boolean;
  readonly fileRef: RefObject<HTMLInputElement | null>;
  readonly onFile: (file: File) => void;
  readonly onSample: (id: string) => void;
  readonly onFormat: (choice: 'auto' | Format) => void;
}

/** The select keeps the browser's own list for keyboard and screen readers; only the closed control is drawn here (10.10). */
function Select({ label, value, onChange, children }: { label: string; value: string; onChange: (e: Event) => void; children: ComponentChildren }) {
  return (
    <label class="field">
      <span class="field-label">{label}</span>
      <span class="select-wrap">
        <select value={value} onChange={onChange}>
          {children}
        </select>
        <Icon name="chevron" class="select-chevron" />
      </span>
    </label>
  );
}

/**
 * The Options popover is a `details` element. It closes on a click or focus outside it, on Escape (focus goes back to
 * its button) and when another sample is chosen (11.10).
 */
function useClosingPopover(sampleId: string) {
  const ref = useRef<HTMLDetailsElement | null>(null);
  useEffect(() => {
    const details = ref.current;
    if (details === null) return;
    const outside = (e: Event) => {
      if (details.open && e.target instanceof Node && !details.contains(e.target)) details.open = false;
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !details.open) return;
      details.open = false;
      details.querySelector('summary')?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
    };
  }, []);
  useEffect(() => {
    if (ref.current !== null) ref.current.open = false;
  }, [sampleId]);
  return ref;
}

export function LoadControls(props: LoadControlsProps) {
  const options = useClosingPopover(props.sampleId);
  return (
    <div class={props.open ? 'controls is-open' : 'controls'} id={props.id}>
      <label class="btn open-file target">
        <Icon name="open" />
        <span>Open</span>
        <input
          ref={props.fileRef}
          class="file-input"
          type="file"
          aria-label="Open a log file"
          onChange={(e) => {
            const input = e.currentTarget as HTMLInputElement;
            const file = input.files?.[0];
            if (file) props.onFile(file);
            input.value = '';
          }}
        />
      </label>
      <Select
        label="Sample"
        value={props.sampleId}
        onChange={(e) => {
          const select = e.currentTarget as HTMLSelectElement;
          if (select.value !== '') props.onSample(select.value);
          else select.value = props.sampleId;
        }}
      >
        <option value="">Choose a sample</option>
        <optgroup label="Samples">
          {props.samples.filter((s) => HERO_SAMPLE_IDS.includes(s.id)).map((s) => (
            <option key={s.id} value={s.id}>
              {optionText(s)}
            </option>
          ))}
        </optgroup>
        <optgroup label="More samples">
          {props.samples.filter((s) => !HERO_SAMPLE_IDS.includes(s.id)).map((s) => (
            <option key={s.id} value={s.id}>
              {optionText(s)}
            </option>
          ))}
        </optgroup>
      </Select>
      {props.canRetryAsAcp ? (
        <button type="button" onClick={() => props.onFormat('acp-stream')}>
          Try as ACP stream
        </button>
      ) : null}
      <details class="options" ref={options}>
        <summary class="btn target">
          <span>Options</span>
          <Icon name="chevron" />
        </summary>
        <div class="options-body">
          <Select label="Format" value={props.choice} onChange={(e) => props.onFormat((e.currentTarget as HTMLSelectElement).value as 'auto' | Format)}>
            <option value="auto">Auto</option>
            <option value="session-jsonl">Session JSONL</option>
            <option value="acp-stream">ACP stream</option>
            <option value="approval-log">Approval log</option>
          </Select>
        </div>
      </details>
      <a class="btn target" href={WARDS_HREF}>
        <span>Wards</span>
        <Icon name="external" />
      </a>
      <a class="btn target" href={REPO_URL}>
        <span>Source</span>
        <Icon name="source" />
      </a>
    </div>
  );
}
