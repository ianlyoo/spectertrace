// The sentence that is announced when the mode or the point changes (11.10).
import type { Mode } from '../core';
import { pointText } from './point';
import type { Point } from './point';

export function announcement(mode: Mode, point: Point | null): string {
  const lead = mode === 'headless' ? 'Headless is on.' : 'Headless is off.';
  const where = point === null ? 'No point where A and B differ.' : `The divergence point is request ${point.index + 1}: ${pointText(point)}.`;
  return `${lead} ${where}`;
}

export const loadedText = (label: string, requests: number): string => `Loaded ${label}: ${requests} recorded requests`;
