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

// The text of the editor of `key` (a Golf fixture), after it has stayed the same for `ms`. When `key` changes the text
// is returned at once, so that one fixture's rules are never scored against another fixture's run.
export function useDebouncedFor(key: string, text: string, ms: number = DEBOUNCE_MS): string {
  const pair = useDebounced(`${key}\u0000${text}`, ms);
  const cut = pair.indexOf('\u0000');
  return pair.slice(0, cut) === key ? pair.slice(cut + 1) : text;
}
