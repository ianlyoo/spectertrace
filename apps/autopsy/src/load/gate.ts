// Size gate (1.10, 1.15). Pure: no file access, no DOM.

export const MAX_FILE_BYTES = 25_000_000;

export type SizeCheck =
  | { ok: true }
  | { ok: false; bytes: number; limit: number; message: string };

/** Decimal megabytes with one decimal, for example `25.0 MB`. */
export function mbText(bytes: number): string {
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

/** `ok: false` exactly when `bytes` is over `limit` and the user has not chosen to load anyway. */
export function checkSize(bytes: number, limit: number, override: boolean): SizeCheck {
  if (override || bytes <= limit) return { ok: true };
  return {
    ok: false,
    bytes,
    limit,
    message: `This file is ${mbText(bytes)}, which is over the ${mbText(limit)} limit.`,
  };
}
