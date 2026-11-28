import { RovingList } from './RovingList';
import type { IssueRowView } from '../app/view';
import { describeSource } from '../session/describe';
import { blankLinesSummary } from '../session/issues';
import type { Issue } from '../session/issues';
import { Icon } from './Icon';

export interface IssuesListProps {
  readonly rows: readonly IssueRowView[];
  readonly onActivate: (key: string) => void;
}

const TYPE_TEXT: Record<Issue['type'], string> = {
  rejected: 'Rejected record',
  'blank-lines': 'Blank lines',
  unrecognized: 'Unrecognized event',
  warning: 'Warning',
};

export function issueRowText(issue: Issue): { type: string; where: string; detail: string } {
  return {
    type: TYPE_TEXT[issue.type],
    where: describeSource(issue.source),
    detail: issue.type === 'blank-lines' ? blankLinesSummary(issue.position, issue.lastPosition, issue.lineCount) : issue.summary,
  };
}

export function IssuesList({ rows, onActivate }: IssuesListProps) {
  if (rows.length === 0) return <p class="issues-empty">No issues found.</p>;
  const current = rows.findIndex((r) => r.active);
  return (
    <RovingList
      id="issues"
      label="Issues"
      count={rows.length}
      current={current >= 0 ? current : null}
      onActivate={(i) => onActivate(rows[i]!.issue.key)}
      rowClass={(i) => `issue-row tone-${rows[i]!.issue.type === 'warning' ? 'ask' : 'unrec'}`}
      renderRow={(i) => {
        const t = issueRowText(rows[i]!.issue);
        return (
          <>
            <span class="row-title with-icon">
              <Icon name="unrecognized" />
              <span>{t.type}</span>
            </span>
            <span>{t.where}</span>
            <span>{t.detail}</span>
          </>
        );
      }}
    />
  );
}
