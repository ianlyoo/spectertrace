// Runtime guards (requirement 13.4, design: no-network and no-storage enforcement, layer 3).
// Each guarded API records the call and throws. Tests assert `calls` is empty.

export interface GuardCall {
  api: string;
  args: unknown[];
}

export interface Guards {
  calls: GuardCall[];
  restore(): void;
}

const CONSOLE_METHODS = [
  'assert', 'clear', 'count', 'countReset', 'debug', 'dir', 'dirxml', 'error', 'group',
  'groupCollapsed', 'groupEnd', 'info', 'log', 'table', 'time', 'timeEnd', 'timeLog',
  'trace', 'warn',
] as const;

const STORAGE_METHODS = ['setItem', 'getItem', 'removeItem', 'clear'] as const;

type Target = Record<string, unknown>;

/** Replaces the guarded APIs with recorders that throw. Call `restore()` to undo. */
export function installGuards(): Guards {
  const calls: GuardCall[] = [];
  const undo: Array<() => void> = [];

  const recorder =
    (api: string) =>
    (...args: unknown[]): never => {
      calls.push({ api, args });
      throw new Error(`Guarded API used: ${api}`);
    };

  /** Replaces `target[key]`; restores the original descriptor (or deletes the key) later. */
  const replace = (target: object, key: string, descriptor: PropertyDescriptor): void => {
    const original = Object.getOwnPropertyDescriptor(target, key);
    Object.defineProperty(target, key, { configurable: true, ...descriptor });
    undo.push(() => {
      if (original) Object.defineProperty(target, key, original);
      else delete (target as Target)[key];
    });
  };

  const value = (api: string, ctor = false): PropertyDescriptor => ({
    value: ctor ? function guarded(this: unknown, ...a: unknown[]) { return recorder(api)(...a); } : recorder(api),
    writable: true,
  });

  const g = globalThis as unknown as Target;
  for (const name of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource']) {
    replace(g, name, value(name, name !== 'fetch'));
  }
  replace(navigator, 'sendBeacon', value('navigator.sendBeacon'));
  for (const name of ['indexedDB', 'caches']) {
    replace(g, name, {
      get: () => {
        recorder(name)();
      },
    });
  }
  for (const m of STORAGE_METHODS) {
    replace(Storage.prototype, m, value(`Storage.${m}`));
  }
  replace(Document.prototype, 'cookie', {
    get: () => recorder('document.cookie get')(),
    set: (v: unknown) => {
      recorder('document.cookie set')(v);
    },
  });
  for (const m of CONSOLE_METHODS) {
    replace(console, m, value(`console.${m}`));
  }

  return {
    calls,
    restore() {
      for (const u of undo.splice(0).reverse()) u();
    },
  };
}

/** jsdom has no layout; give elements a fixed size so virtual windows have a viewport. */
export function installLayoutStubs(width = 800, height = 600): void {
  for (const [key, v] of [
    ['clientWidth', width],
    ['clientHeight', height],
  ] as const) {
    Object.defineProperty(HTMLElement.prototype, key, { configurable: true, get: () => v });
  }
}

/** Freezes `value` and everything reachable from it, so mutation throws in strict mode. */
export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Reflect.ownKeys(value)) {
      deepFreeze((value as Target)[key as string]);
    }
  }
  return value;
}
