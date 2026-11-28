import type { ComponentChildren } from 'preact';
import { copyReason } from '../model/copy-reason';
import { joinVersions } from '../model/profile';
import type { Candidate, RuleEntry } from '../rules/candidate';
import { CheckedAgainst } from './CheckedAgainst';

export interface RuleListProps {
  readonly candidate: Candidate;
  // The copy button for a checked entry (task 21 provides it). Absent: no button.
  readonly renderCopy?: (entry: RuleEntry) => ComponentChildren;
}

const list = (items: readonly string[] | null): string => (items === null ? 'not set' : items.length === 0 ? 'empty list' : items.join(', '));

// The valid rules of a Candidate, one entry each (3.9). A checked shape (9.2) shows where it was checked; any other
// entry says "local simulation only" and has no button (9.3).
export function RuleList({ candidate, renderCopy }: RuleListProps) {
  if (candidate.entries.length === 0) return null;
  return (
    <ul class="rule-list" aria-label={`Valid rules of ${candidate.name}`}>
      {candidate.entries.map((entry, i) => (
        <li key={`${entry.line}-${i}`} class="rule-entry">
          <p>
            <strong>line {entry.line}</strong>: {entry.rule.capability}, match: {list(entry.rule.match)}, exclude: {list(entry.rule.exclude)}, effect: {entry.rule.effect}
          </p>
          {entry.copy.checked ? (
            <>
              <p class="checked">checked in {joinVersions(entry.copy.versions)}</p>
              <CheckedAgainst ids={entry.copy.rows} />
              {renderCopy === undefined ? null : renderCopy(entry)}
            </>
          ) : (
            <p class="unchecked">
              local simulation only. {copyReason(entry.copy)}.
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}
