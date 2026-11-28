import { useEffect, useState } from 'preact/hooks';

export const DEBOUNCE_MS = 150;

// `value` after it has stayed the same for `ms`. The first value is returned at once. The editor shows the immediate
// text; the model sees this one (design 3.2).
export function useDebounced<T>(value: T, ms: number = DEBOUNCE_MS): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (Object.is(settled, value)) return undefined;
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms, settled]);
  return settled;
}
