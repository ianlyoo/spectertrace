// The two query parameters Autopsy reads once at start (10.12, 12.7): `sample` (a bundled sample id) and `event` (a tool call id).
// Pure. It never throws, and a value is used only when it is one non-empty string of at most 200 characters.

export interface DeepLink {
  readonly sample: string | null;
  readonly event: string | null;
}

export const MAX_PARAM = 200;

function one(params: URLSearchParams, name: string): string | null {
  const all = params.getAll(name);
  if (all.length !== 1) return null;
  const v = all[0]!;
  return v.length > 0 && v.length <= MAX_PARAM ? v : null;
}

export function parseDeepLink(search: unknown): DeepLink {
  if (typeof search !== 'string') return { sample: null, event: null };
  try {
    const params = new URLSearchParams(search);
    return { sample: one(params, 'sample'), event: one(params, 'event') };
  } catch {
    return { sample: null, event: null };
  }
}
