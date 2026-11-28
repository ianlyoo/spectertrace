// The size gate (1.11). A file over the limit is not read until the user chooses to load it anyway.

export const MAX_FILE_BYTES = 25_000_000;

// Megabytes (10^6 bytes) with one decimal, for example "25.0 MB".
export function mbText(bytes: number): string {
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

export type SizeCheck =
  | { readonly ok: true }
  | { readonly ok: false; readonly size: number; readonly limit: number; readonly message: string };

// `ok: false` exactly when `size` is over the limit and the user has not chosen to load anyway.
export function checkSize(size: number, override: boolean, limit: number = MAX_FILE_BYTES): SizeCheck {
  if (override || size <= limit) return { ok: true };
  return {
    ok: false,
    size,
    limit,
    message: `This file is ${mbText(size)}, over the limit of ${mbText(limit)}. It is not loaded unless you choose to load it anyway.`,
  };
}
