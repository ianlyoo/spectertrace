// Time text (4.9, 6.1). No locale formatting, no guessing.

export const TIME_UNKNOWN = 'time unknown';

export type TimeLike = { known: true; epochMs: number } | { known: false };

/** ISO-8601 UTC when the time is known, exactly `time unknown` otherwise. */
export function timeText(time: TimeLike): string {
  return time.known ? new Date(time.epochMs).toISOString() : TIME_UNKNOWN;
}
