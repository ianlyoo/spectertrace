import { afterEach, describe, expect, it } from 'vitest';
import { deepFreeze, installFakeClipboard, installGuards, installLayoutStubs } from './support/guards';
import type { FakeClipboard, Guards, LayoutStubs } from './support/guards';

let guards: Guards | undefined;
let stubs: LayoutStubs | undefined;
let clip: FakeClipboard | undefined;
afterEach(() => {
  guards?.restore();
  stubs?.restore();
  clip?.restore();
  guards = stubs = clip = undefined;
});

describe('[13.3] guards', () => {
  const uses: ReadonlyArray<readonly [string, () => unknown]> = [
    ['fetch', () => (globalThis as unknown as { fetch: (u: string) => unknown }).fetch('x')],
    ['XMLHttpRequest', () => (globalThis as unknown as { XMLHttpRequest: () => unknown }).XMLHttpRequest()],
    ['navigator.sendBeacon', () => navigator.sendBeacon('x')],
    ['WebSocket', () => (globalThis as unknown as { WebSocket: () => unknown }).WebSocket()],
    ['EventSource', () => (globalThis as unknown as { EventSource: () => unknown }).EventSource()],
    ['Storage.getItem', () => window.localStorage.getItem('k')],
    ['Storage.setItem', () => window.sessionStorage.setItem('k', 'v')],
    ['indexedDB', () => (globalThis as unknown as { indexedDB: () => unknown }).indexedDB()],
    ['caches', () => (globalThis as unknown as { caches: () => unknown }).caches()],
    ['document.cookie (get)', () => document.cookie],
    ['document.cookie (set)', () => void (document.cookie = 'a=b')],
    ['console.log', () => console.log('x')],
    ['console.error', () => console.error('x')],
  ];

  it.each(uses)('[13.3] %s records a call and throws', (api, use) => {
    guards = installGuards();
    expect(use).toThrow(/guarded API used/);
    expect(guards.calls.map((c) => c.api)).toEqual([api]);
  });

  it('[13.3] restore puts the APIs back', () => {
    const before = console.log;
    installGuards().restore();
    expect(console.log).toBe(before);
    expect(() => document.cookie).not.toThrow();
  });
});

describe('[13.3] layout stubs and helpers', () => {
  it('gives clientWidth, a ResizeObserver and scrollIntoView, and no matchMedia', () => {
    stubs = installLayoutStubs(700);
    const el = document.createElement('div');
    expect(el.clientWidth).toBe(700);
    stubs.width = 300;
    expect(el.clientWidth).toBe(300);
    expect(typeof ResizeObserver).toBe('function');
    el.scrollIntoView();
    expect(stubs.scrolled).toEqual([el]);
    expect('matchMedia' in globalThis).toBe(false);
  });

  it('deepFreeze makes mutation throw, at any depth', () => {
    const value = deepFreeze({ a: { b: [1, { c: 2 }] } });
    expect(() => {
      (value.a.b as unknown[]).push(3);
    }).toThrow();
    expect(() => {
      (value.a.b[1] as { c: number }).c = 5;
    }).toThrow();
  });

  it('the fake clipboard records only what it is given, and can reject or be absent', async () => {
    clip = installFakeClipboard();
    await navigator.clipboard.writeText('one');
    clip.mode = 'reject';
    await expect(navigator.clipboard.writeText('two')).rejects.toThrow();
    expect(clip.written).toEqual(['one', 'two']);
    clip.mode = 'absent';
    expect(navigator.clipboard).toBeUndefined();
    expect(clip.written).toEqual(['one', 'two']);
  });
});
