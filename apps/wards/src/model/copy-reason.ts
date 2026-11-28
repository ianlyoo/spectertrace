// Why a valid rule has no copy button (9.3), in words that name its shape. Core says which shape it read; Wards only
// describes it. The words come from the shape's fields and never from a list of checked shapes (9.1).
import type { CopyState } from '../rules/candidate';

type Unchecked = Extract<CopyState, { checked: false }>;
type Shape = NonNullable<Unchecked['shape']>;

const patterns = (field: string, features: Shape['match']): string => (features === 'absent' ? `no ${field}` : `${field} patterns (${features.join(', ')})`);

// "an allow rule on fs_write with exclude patterns (dotfile, globstar) and no match".
export function describeShape(shape: Shape): string {
  const article = /^[aeiou]/.test(shape.effect) ? 'an' : 'a';
  const parts = [patterns('match', shape.match), patterns('exclude', shape.exclude)].filter((p) => !p.startsWith('no exclude'));
  const [first, ...rest] = parts;
  return `${article} ${shape.effect} rule on ${shape.capability} with ${[first, ...rest].join(' and ')}`;
}

export function copyReason(copy: Unchecked): string {
  if (copy.shape === null) return 'no copy button: this is not a rule that Wards can read';
  if (copy.reason === 'capability-not-modelled') return `no copy button: Wards does not simulate rules on ${copy.shape.capability}, so none of its rules was checked against Kiro`;
  return `no copy button: ${describeShape(copy.shape)} was not among the shapes checked against Kiro`;
}
