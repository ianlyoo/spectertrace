// Counting and the summary sentences (5.1 to 5.7, design 4.5). Every number comes from `countUpTo`, which reads only the
// rows up to the Divergence point. The length of the later rows is the one thing it takes from them (N).
import type { DivergenceRow, Verdict } from '../core';
import type { Point } from './point';

// What counting needs of a row.
export interface CountRow {
  readonly comparable: boolean;
  readonly differs: boolean;
  // Core's codes of the sides that cannot be assessed, A first, without repeats. Empty for a row with no request whose
  // sides Core did assess.
  readonly codes: readonly string[];
}

export const NO_REQUEST_KEY = 'no request';

export function codesOf(a: Verdict, b: Verdict): string[] {
  const codes: string[] = [];
  for (const v of [a, b]) if (v.status === 'cannot-assess' && !codes.includes(v.code)) codes.push(v.code);
  return codes;
}

export const countRowOf = (row: Pick<DivergenceRow, 'comparable' | 'differs' | 'a' | 'b'>): CountRow => ({
  comparable: row.comparable,
  differs: row.differs,
  codes: codesOf(row.a, row.b),
});

// The reason of a not comparable row: its codes, or "no request" when it has none.
export const reasonKey = (row: CountRow): string => (row.codes.length === 0 ? NO_REQUEST_KEY : row.codes.join(' + '));

export interface Counted {
  // Rows counted: up to and including the point, or all of them.
  readonly k: number;
  // All rows.
  readonly n: number;
  readonly differing: number;
  readonly notComparable: number;
  readonly compared: number;
  // The counted not comparable rows, by reason (4.9). The counts add up to `notComparable`.
  readonly reasons: ReadonlyMap<string, number>;
}

export function countUpTo(rows: readonly CountRow[], point: Point | null): Counted {
  const counted = point === null ? rows : rows.slice(0, point.index + 1);
  let differing = 0;
  let notComparable = 0;
  const reasons = new Map<string, number>();
  for (const row of counted) {
    if (row.differs) differing += 1;
    if (!row.comparable) {
      notComparable += 1;
      const key = reasonKey(row);
      reasons.set(key, (reasons.get(key) ?? 0) + 1);
    }
  }
  return { k: counted.length, n: rows.length, differing, notComparable, compared: counted.length - notComparable, reasons };
}

export interface Sentences {
  readonly headline: string;
  // "compared C, differing D, not comparable M", over the counted rows. Empty when there are no rows.
  readonly detail: string;
  // The reasons, as text, for the counted not comparable rows. Empty when there are none.
  readonly reasons: string;
}

export function sentences(counted: Counted, point: Point | null): Sentences {
  const { k, n, differing, notComparable, compared } = counted;
  if (n === 0) return { headline: 'No recorded requests in this session.', detail: '', reasons: '' };
  const detail = `compared ${compared}, differing ${differing}, not comparable ${notComparable}`;
  const reasons = [...counted.reasons].map(([key, count]) => `${key} ${count}`).join(', ');
  if (point === null) {
    const tail = notComparable > 0 ? ` ${notComparable} not comparable.` : '';
    return { headline: `A vs B over ${n} recorded requests: no difference.${tail}`, detail, reasons };
  }
  const head = `A vs B over the first ${k} of ${n} recorded requests; later rows are not counted.`;
  const at = point.index + 1;
  const tail = point.reason === 'differ' ? `They differ at request ${at}.` : `The call at request ${at} does not run, because nobody could answer.`;
  return { headline: `${head} ${tail}`, detail, reasons };
}
