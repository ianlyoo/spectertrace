import { render } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { ICON_PATHS, ICON_STROKE, Icon } from '../src/components/Icon';
import { ACTOR_ICON, DECIDER_ICON, ICON_NAMES, KIND_ICON, KIND_TONE, TONES, decisionTone, iconOf, toneOf } from '../src/session/tones';
import { ev, KINDS } from './support/event-samples';

describe('icons', () => {
  it('[10.11] every icon name draws at least one path, and the path table has no extra name', () => {
    expect(Object.keys(ICON_PATHS).sort()).toEqual([...ICON_NAMES].sort());
    for (const n of ICON_NAMES) {
      expect(ICON_PATHS[n].length).toBeGreaterThan(0);
      for (const d of ICON_PATHS[n]) expect(d).toMatch(/^M[-\d. a-zA-Z]+$/);
    }
  });

  it('[10.9] every icon shares one grid, one stroke width, no fill and the current colour', () => {
    for (const n of ICON_NAMES) {
      const { container } = render(<Icon name={n} />);
      const svg = container.querySelector('svg')!;
      expect(svg.getAttribute('viewBox')).toBe('0 0 16 16');
      expect(svg.getAttribute('stroke-width')).toBe(String(ICON_STROKE));
      expect(svg.getAttribute('fill')).toBe('none');
      expect(svg.getAttribute('stroke')).toBe('currentColor');
      expect(svg.querySelectorAll('path').length).toBe(ICON_PATHS[n].length);
    }
  });

  it('[11.7] a decorative icon is hidden, and an icon with a label is an image with that name', () => {
    const { container } = render(
      <div>
        <Icon name="user" />
        <Icon name="user" label="decided by a user" />
      </div>,
    );
    const [plain, named] = Array.from(container.querySelectorAll('svg'));
    expect(plain!.getAttribute('aria-hidden')).toBe('true');
    expect(plain!.getAttribute('role')).toBeNull();
    expect(named!.getAttribute('role')).toBe('img');
    expect(named!.getAttribute('aria-label')).toBe('decided by a user');
    expect(named!.getAttribute('aria-hidden')).toBeNull();
  });

  it('[10.11] every kind and every decider has an icon from the list, and the kinds look different', () => {
    for (const k of KINDS) expect(ICON_NAMES).toContain(KIND_ICON[k]);
    expect(new Set(Object.values(KIND_ICON)).size).toBe(KINDS.length);
    for (const d of ['user', 'policy', 'hook', 'nobody', 'unknown'] as const) expect(ICON_NAMES).toContain(DECIDER_ICON[d]);
    for (const a of ['user', 'agent', 'hook', 'policy', 'unknown', 'nobody'] as const) expect(ICON_NAMES).toContain(ACTOR_ICON[a]);
    expect(new Set(Object.values(DECIDER_ICON)).size).toBe(5);
  });
});

describe('tones', () => {
  it('[10.9] every kind has a tone from the list, and the tone list has the nine tones', () => {
    expect(Object.keys(KIND_TONE).sort()).toEqual([...KINDS].sort());
    for (const k of KINDS) expect(TONES).toContain(KIND_TONE[k]);
    expect(TONES.length).toBe(9);
  });

  it('[10.9] outcomes: accept and answered are green, reject is red, cancelled, unknown and no outcome are violet', () => {
    const o = (decision: string) => ev('permission_outcome', 1, { decision });
    expect(toneOf(o('accept'))).toBe('accept');
    expect(toneOf(o('answered'))).toBe('accept');
    expect(toneOf(o('reject'))).toBe('reject');
    expect(toneOf(o('cancelled'))).toBe('nobody');
    expect(toneOf(o('unknown'))).toBe('nobody');
    expect(decisionTone('unresolved')).toBe('nobody');
    expect(decisionTone(null)).toBe('nobody');
    expect(decisionTone('pending')).toBe('ask');
  });

  it('[10.11] tool call is blue, result slate, request amber, hook teal, unrecognized dashed grey', () => {
    expect(toneOf(ev('tool_call'))).toBe('call');
    expect(toneOf(ev('tool_result'))).toBe('result');
    expect(toneOf(ev('permission_request'))).toBe('ask');
    expect(toneOf(ev('hook_run'))).toBe('hook');
    expect(toneOf(ev('unrecognized'))).toBe('unrec');
  });

  it('[10.11] iconOf refines message channel and outcome decision', () => {
    expect(iconOf(ev('message', 0, { channel: 'reasoning' }))).toBe('thought');
    expect(iconOf(ev('message', 0, { channel: 'say' }))).toBe('message');
    expect(iconOf(ev('permission_outcome', 0, { decision: 'reject' }))).toBe('outcome-reject');
    expect(iconOf(ev('permission_outcome', 0, { decision: 'cancelled' }))).toBe('outcome-nobody');
    expect(iconOf(ev('permission_outcome', 0, { decision: 'accept' }))).toBe('outcome-accept');
    expect(iconOf(ev('unrecognized'))).toBe('unrecognized');
  });
});
