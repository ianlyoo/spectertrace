export interface HeadlessToggleProps {
  readonly checked: boolean;
  readonly onChange: (value: boolean) => void;
}

// The mode control (6.7): a native checkbox with the switch role, off by default, drawn as a two-option segmented
// control. The checkbox keeps the keyboard (Space), the name and the state; a click on either drawn option sets that mode.
export function HeadlessToggle({ checked, onChange }: HeadlessToggleProps) {
  return (
    <div class="mode-control" data-mode={checked ? 'headless' : 'interactive'}>
      <input type="checkbox" role="switch" class="mode-input" aria-label="Headless (non-interactive run)" checked={checked} onChange={(e) => onChange(e.currentTarget.checked)} />
      <span class="segment" data-active={checked ? 'false' : 'true'} aria-hidden="true" onClick={() => onChange(false)}>
        Interactive
      </span>
      <span class="segment" data-active={checked ? 'true' : 'false'} aria-hidden="true" onClick={() => onChange(true)}>
        Headless
      </span>
    </div>
  );
}
