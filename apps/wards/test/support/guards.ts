// Runtime guards and jsdom stubs for tests (13.3). The guards replace the APIs that the app must never use with
// recorders that throw, so a test fails at the call and the call is kept for assertions.

export interface GuardCall {
  readonly api: string;
}

export interface Guards {
  readonly calls: GuardCall[];
  restore(): void;
}

type Target = Record<string, unknown>;

interface Saved {
  readonly target: object;
  readonly key: string;
  readonly descriptor: PropertyDescriptor | undefined;
}

const CONSOLE_METHODS = ['log', 'info', 'warn', 'error', 'debug', 'trace', 'dir', 'table', 'assert', 'group', 'groupEnd', 'time', 'timeEnd', 'count'] as const;
const STORAGE_METHODS = ['getItem', 'setItem', 'removeItem', 'clear', 'key'] as const;

export function installGuards(): Guards {
  const calls: GuardCall[] = [];
  const saved: Saved[] = [];
  const recorder = (api: string) =>
    function guarded(): never {
      calls.push({ api });
      throw new Error(`guarded API used: ${api}`);
    };
  const replace = (target: object, key: string, api: string): void => {
    saved.push({ target, key, descriptor: Object.getOwnPropertyDescriptor(target, key) });
    Object.defineProperty(target, key, { configurable: true, writable: true, value: recorder(api) });
  };

  const g = globalThis as unknown as Target;
  for (const name of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'indexedDB', 'caches']) replace(g, name, name);
  replace(navigator, 'sendBeacon', 'navigator.sendBeacon');
  for (const key of STORAGE_METHODS) replace(Storage.prototype, key, `Storage.${key}`);
  for (const key of CONSOLE_METHODS) replace(console, key, `console.${key}`);

  // `cookie` lives on Document.prototype in jsdom; an own property on `document` shadows it and is removed on restore.
  saved.push({ target: document, key: 'cookie', descriptor: Object.getOwnPropertyDescriptor(document, 'cookie') });
  Object.defineProperty(document, 'cookie', {
    configurable: true,
    get: recorder('document.cookie (get)'),
    set: recorder('document.cookie (set)'),
  });

  return {
    calls,
    restore(): void {
      for (const { target, key, descriptor } of saved.reverse()) {
        if (descriptor === undefined) Reflect.deleteProperty(target, key);
        else Object.defineProperty(target, key, descriptor);
      }
    },
  };
}

export interface LayoutStubs {
  // The width that every element reports as `clientWidth`.
  width: number;
  readonly scrolled: Element[];
  restore(): void;
}

// jsdom has no layout. These stubs give `clientWidth`, a `ResizeObserver`, `scrollIntoView`, and leave `matchMedia`
// absent on purpose, so that code must not rely on it.
export function installLayoutStubs(initialWidth = 1024): LayoutStubs {
  const stubs: LayoutStubs = { width: initialWidth, scrolled: [], restore: () => undefined };
  const g = globalThis as unknown as Target;
  const proto = Element.prototype as unknown as Target;
  const savedWidth = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth');
  const savedScroll = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');
  const savedObserver = Object.getOwnPropertyDescriptor(g, 'ResizeObserver');
  const savedMedia = Object.getOwnPropertyDescriptor(g, 'matchMedia');
  Object.defineProperty(Element.prototype, 'clientWidth', { configurable: true, get: () => stubs.width });
  Object.defineProperty(proto, 'scrollIntoView', {
    configurable: true,
    writable: true,
    value(this: Element): void {
      stubs.scrolled.push(this);
    },
  });
  class StubResizeObserver {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }
  Object.defineProperty(g, 'ResizeObserver', { configurable: true, writable: true, value: StubResizeObserver });
  Reflect.deleteProperty(g, 'matchMedia');
  stubs.restore = (): void => {
    const put = (target: object, key: string, d: PropertyDescriptor | undefined): void => {
      if (d === undefined) Reflect.deleteProperty(target, key);
      else Object.defineProperty(target, key, d);
    };
    put(Element.prototype, 'clientWidth', savedWidth);
    put(Element.prototype, 'scrollIntoView', savedScroll);
    put(g, 'ResizeObserver', savedObserver);
    put(g, 'matchMedia', savedMedia);
  };
  return stubs;
}

// Freezes `value` and everything reachable from it, so that a function that changes its input throws in strict mode.
export function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Reflect.ownKeys(value)) deepFreeze((value as Record<PropertyKey, unknown>)[key]);
  }
  return value;
}

export interface FakeClipboard {
  // What was written, in order. A rejected write is recorded too, because it was attempted.
  readonly written: string[];
  // `resolve`: writeText resolves. `reject`: it rejects. `absent`: navigator.clipboard is undefined.
  mode: 'resolve' | 'reject' | 'absent';
  restore(): void;
}

export function installFakeClipboard(mode: FakeClipboard['mode'] = 'resolve'): FakeClipboard {
  const saved = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const fake: FakeClipboard = { written: [], mode, restore: () => undefined };
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    get(): unknown {
      if (fake.mode === 'absent') return undefined;
      return {
        writeText(text: string): Promise<void> {
          fake.written.push(text);
          return fake.mode === 'reject' ? Promise.reject(new Error('clipboard refused')) : Promise.resolve();
        },
      };
    },
  });
  fake.restore = (): void => {
    if (saved === undefined) Reflect.deleteProperty(navigator, 'clipboard');
    else Object.defineProperty(navigator, 'clipboard', saved);
  };
  return fake;
}
