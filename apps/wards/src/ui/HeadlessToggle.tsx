export interface HeadlessToggleProps {
  readonly checked: boolean;
  readonly onChange: (value: boolean) => void;
}

// The Headless toggle (6.7): a native checkbox with the switch role, off by default.
export function HeadlessToggle({ checked, onChange }: HeadlessToggleProps) {
  return (
    <label class="headless-toggle target">
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.currentTarget.checked)} /> Headless (non-interactive run)
    </label>
  );
}
