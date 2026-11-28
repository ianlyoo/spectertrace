// Vitest setup for jsdom: layout stubs. Runtime guards are installed per test with installGuards().
import { afterAll } from 'vitest';
import { installLayoutStubs } from './support/guards';

installLayoutStubs();

// Preact runs the cleanup of an unmounted component's effects on a timer (about 35 ms). A file whose last test
// unmounted an App could end before the timer fired, and the cleanup then ran after jsdom was gone ("document is not
// defined", seen in about one run of ten). Waiting once at the end of each file lets the timer fire in time.
afterAll(() => new Promise<void>((resolve) => setTimeout(resolve, 150)));
