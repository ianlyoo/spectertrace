export interface KeyBinding {
  /** `KeyboardEvent.key` value. */
  readonly key: string;
  readonly shift: boolean;
  /** Text the shortcuts list shows for the key. */
  readonly keyLabel: string;
  /** Text describing the action. */
  readonly label: string;
}

export const KEY_BINDINGS: readonly KeyBinding[] = [
  { key: 'p', shift: false, keyLabel: 'p', label: 'Next permission request' },
  { key: 'P', shift: true, keyLabel: 'Shift+P', label: 'Previous permission request' },
  { key: 'i', shift: false, keyLabel: 'i', label: 'Next issue' },
  { key: 'I', shift: true, keyLabel: 'Shift+I', label: 'Previous issue' },
];

export interface KeyEventLike {
  readonly target: EventTarget | null;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly defaultPrevented: boolean;
}

const TEXT_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as Partial<HTMLElement> | null;
  if (!el || typeof el.tagName !== 'string') return false;
  if (TEXT_TAGS.has(el.tagName.toUpperCase())) return true;
  if (el.isContentEditable === true) return true;
  const attr = typeof el.getAttribute === 'function' ? el.getAttribute('contenteditable') : null;
  return attr !== null && attr.toLowerCase() !== 'false';
}

/** True when a shortcut may act on this keydown event (5.8). */
export function shouldHandle(event: KeyEventLike): boolean {
  if (event.defaultPrevented) return false;
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  return !isEditableTarget(event.target);
}
