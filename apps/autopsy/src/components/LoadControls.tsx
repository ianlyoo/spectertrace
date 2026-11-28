import type { Format } from '../session/build';
import { optionText } from '../load/options';
import type { SampleOption } from '../load/options';

export interface LoadControlsProps {
  readonly samples: readonly SampleOption[];
  readonly choice: 'auto' | Format;
  readonly canRetryAsAcp: boolean;
  readonly onFile: (file: File) => void;
  readonly onSample: (id: string) => void;
  readonly onFormat: (choice: 'auto' | Format) => void;
}

export function LoadControls(props: LoadControlsProps) {
  return (
    <div class="load-controls">
      <h1>Autopsy</h1>
      <label class="target">
        Open a file{' '}
        <input
          type="file"
          onChange={(e) => {
            const input = e.currentTarget as HTMLInputElement;
            const file = input.files?.[0];
            if (file) props.onFile(file);
            input.value = '';
          }}
        />
      </label>
      <label>
        Sample{' '}
        <select
          value=""
          onChange={(e) => {
            const select = e.currentTarget as HTMLSelectElement;
            if (select.value !== '') props.onSample(select.value);
            select.value = '';
          }}
        >
          <option value="">Choose a sample</option>
          {props.samples.map((s) => (
            <option key={s.id} value={s.id}>
              {optionText(s)}
            </option>
          ))}
        </select>
      </label>
      <label>
        Format{' '}
        <select value={props.choice} onChange={(e) => props.onFormat((e.currentTarget as HTMLSelectElement).value as 'auto' | Format)}>
          <option value="auto">Auto</option>
          <option value="session-jsonl">Session JSONL</option>
          <option value="acp-stream">ACP stream</option>
        </select>
      </label>
      {props.canRetryAsAcp ? (
        <button type="button" onClick={() => props.onFormat('acp-stream')}>
          Try as ACP stream
        </button>
      ) : null}
    </div>
  );
}
