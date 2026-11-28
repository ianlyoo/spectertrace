import { afterEach, describe, expect, it } from 'vitest';
import { deepFreeze, installGuards, type Guards } from './guards';

let guards: Guards | undefined;
afterEach(() => {
  guards?.restore();
  guards = undefined;
});

describe('runtime guards', () => {
  const cases: Array<[string, () => unknown]> = [
    ['fetch', () => (globalThis as any).fetch('x')],
    ['XMLHttpRequest', () => new (globalThis as any).XMLHttpRequest()],
    ['navigator.sendBeacon', () => navigator.sendBeacon('x')],
    ['WebSocket', () => new (globalThis as any).WebSocket('x')],
    ['EventSource', () => new (globalThis as any).EventSource('x')],
    ['Storage.setItem', () => Storage.prototype.setItem.call(window.localStorage, 'k', 'v')],
    ['Storage.getItem', () => window.localStorage.getItem('k')],
    ['Storage.removeItem', () => window.sessionStorage.removeItem('k')],
    ['Storage.clear', () => window.localStorage.clear()],
    ['indexedDB', () => (globalThis as any).indexedDB],
    ['caches', () => (globalThis as any).caches],
    ['document.cookie get', () => document.cookie],
    ['document.cookie set', () => { document.cookie = 'a=b'; }],
    ['console.log', () => console.log('x')],
    ['console.error', () => console.error('x')],
  ];

  it.each(cases)('[13.4] %s records a call and throws', (api, use) => {
    guards = installGuards();
    expect(use).toThrow();
    expect(guards.calls.map((c) => c.api)).toEqual([api]);
  });

  it('[13.4] restore removes the guards', () => {
    installGuards().restore();
    expect(() => document.cookie).not.toThrow();
  });
});

describe('deepFreeze', () => {
  it('[13.4] makes nested mutation throw', () => {
    const o = deepFreeze({ a: { b: [1, 2] } });
    expect(() => { o.a.b.push(3); }).toThrow();
    expect(() => { (o.a as { b: number[] }).b = []; }).toThrow();
  });
});
