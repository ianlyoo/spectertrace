import { useEffect, useState } from 'preact/hooks';

/** Announcements are debounced by 150 ms, so a drag across many markers does not flood a screen reader (5.9). */
export function LiveRegion({ text, delayMs = 150 }: { readonly text: string; readonly delayMs?: number }) {
  const [shown, setShown] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setShown(text), delayMs);
    return () => clearTimeout(id);
  }, [text, delayMs]);
  return (
    <div class="visually-hidden" role="status" aria-live="polite" data-testid="live-region">
      {shown}
    </div>
  );
}
