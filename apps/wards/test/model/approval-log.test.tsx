import { render, screen } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { diverge } from '../../src/core';
import { sessionOf } from '../../src/load/start';
import { buildView } from '../../src/model/view';
import { DECLARED_NOTE } from '../../src/model/plain';
import { parseCandidate } from '../../src/rules/candidate';
import { ResultsTable } from '../../src/ui/ResultsTable';

// A synthetic approval log (replay-core 13): one write and one action that no row covers.
const LOG = [
  { type: 'submitted', itemId: 'R-1', at: '2026-01-01T09:00:00Z', requestedBy: 'bot', action: 'write', target: '/workspace/project/docs/a.md' },
  { type: 'decided', itemId: 'R-1', at: '2026-01-01T09:04:00Z', reviewer: 'person-1', decision: 'approve' },
  { type: 'submitted', itemId: 'R-2', at: '2026-01-01T09:10:00Z', requestedBy: 'bot', action: 'deploy', target: 'prod' },
]
  .map((r) => JSON.stringify(r))
  .join('\n');

describe('[1.15, 4.16] an approval log', () => {
  const session = sessionOf(LOG, 'approvals.jsonl', null, null);
  const a = parseCandidate('A', 'rules:\n  - capability: fs_write\n    effect: ask\n', null);
  const b = parseCandidate('B', '', null);
  const result = diverge({ a: a.ruleSet, b: b.ruleSet, events: session.events, mode: 'interactive', workspaceRoot: '/workspace/project' });
  const view = buildView({ session, a, b, result, mode: 'interactive' });

  it('is read in its own format', () => {
    expect(session.format).toBe('approval-log');
  });

  it('carries the declared row into both cells, with a plain sentence and the id only in "checked against"', async () => {
    const row = view.rows[0]!;
    expect(row.a.declaredNote).toBe(DECLARED_NOTE);
    expect(row.b.declaredNote).toBe(DECLARED_NOTE);
    expect(row.a.ids).toContain('APPROVAL-2');
    expect(row.a.explanation).not.toContain('APPROVAL-2');
    expect(row.a.explanation).not.toContain('declared by the adapter');
    expect(view.rows[1]!.a.declaredNote).toBeNull();
  });

  it('shows the note in the explanation', async () => {
    const { container } = render(<ResultsTable view={view} headless={false} lead={null} />);
    await userEvent.click(screen.getAllByRole('button', { name: /^ask/ })[0]!);
    const text = container.querySelector('.why-row')?.textContent ?? '';
    expect(text).toContain('names an action');
    const details = container.querySelector('.why-row details.checked-against');
    expect(details?.textContent).toContain('checked against');
    expect(details?.textContent).toContain('APPROVAL-2');
  });
});
