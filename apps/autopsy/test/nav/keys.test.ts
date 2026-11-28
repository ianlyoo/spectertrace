import { describe, expect, it } from 'vitest';
import { KEY_BINDINGS, shouldHandle } from '../../src/nav/keys';

function press(target: EventTarget | null, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key: 'p', bubbles: true, cancelable: true, ...init });
  Object.defineProperty(event, 'target', { value: target });
  return event;
}

describe('shortcut guard', () => {
  it.each(['input', 'textarea', 'select'])('[5.8] false when target is %s', (tag) => {
    expect(shouldHandle(press(document.createElement(tag)))).toBe(false);
  });

  it('[5.8] false when target is contenteditable', () => {
    const div = document.createElement('div');
    div.setAttribute('contenteditable', 'true');
    expect(shouldHandle(press(div))).toBe(false);
  });

  it.each(['ctrlKey', 'metaKey', 'altKey'] as const)('[5.8] false when %s is down', (mod) => {
    expect(shouldHandle(press(document.body, { [mod]: true }))).toBe(false);
  });

  it('[5.8] false when defaultPrevented', () => {
    const event = press(document.body);
    event.preventDefault();
    expect(shouldHandle(event)).toBe(false);
  });

  it('[5.8] true for a plain element, a button, and Shift alone', () => {
    expect(shouldHandle(press(document.body))).toBe(true);
    expect(shouldHandle(press(document.createElement('button')))).toBe(true);
    expect(shouldHandle(press(document.body, { shiftKey: true, key: 'P' }))).toBe(true);
    expect(shouldHandle(press(null))).toBe(true);
  });

  it('[5.8] every binding has a non-empty label and key label', () => {
    expect(KEY_BINDINGS.map((b) => b.keyLabel)).toEqual(['p', 'Shift+P', 'i', 'Shift+I']);
    for (const b of KEY_BINDINGS) {
      expect(b.label.trim()).not.toBe('');
      expect(b.keyLabel.trim()).not.toBe('');
    }
  });
});
