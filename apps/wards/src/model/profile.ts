// The line that says what the verdicts rest on (8.3, design 4.8).
import type { ConformanceInfo } from '../core';

export interface ProfileLine {
  readonly text: string;
  // Core's summaries of the decisions that are still pending, verbatim and in Core's order. A disclosure lists them.
  readonly pending: readonly string[];
}

// Core's version strings already start with the product name ("kiro-cli 3.5.0"), so none is added here (8.3, 9.2).
export function joinVersions(versions: readonly string[]): string {
  if (versions.length <= 1) return versions.join('');
  return `${versions.slice(0, -1).join(', ')} and ${versions[versions.length - 1]}`;
}

export function profileLine(info: ConformanceInfo): ProfileLine {
  const pending = info.pending.map((p) => p.summary);
  const n = pending.length;
  const count = `${n} ${n === 1 ? 'decision' : 'decisions'}`;
  if (info.versions.length === 0) {
    return { text: `No Kiro behaviour is recorded in this build yet (${count} pending): verdicts that need it show Cannot assess.`, pending };
  }
  const base = `Verdicts follow behaviour recorded in ${joinVersions(info.versions)}.`;
  return { text: n === 0 ? base : `${base} ${count} still pending: a verdict that needs one shows Cannot assess.`, pending };
}
