import { render, screen } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { lookupCheckedShape, parsePermissions } from '../../src/core';
import { EXAMPLE_EXCLUDE, EXAMPLE_MATCH, WINNER_TEXT, RULES_PLACEHOLDER, SYNTAX_FIELDS } from '../../src/model/syntax';
import { parseCandidate } from '../../src/rules/candidate';
import { RuleEditor } from '../../src/ui/RuleEditor';

describe('[3.14, 14.10] the rule syntax reference', () => {
  for (const [name, text] of [['match', EXAMPLE_MATCH], ['exclude', EXAMPLE_EXCLUDE]] as const) {
    it(`the ${name} example parses without a problem and is a shape that was checked`, () => {
      const { ruleSet, errors } = parsePermissions(text, 'A');
      expect(errors).toEqual([]);
      expect(ruleSet.invalid).toEqual([]);
      expect(ruleSet.unmodelled).toEqual([]);
      expect(ruleSet.rules).toHaveLength(1);
      expect(lookupCheckedShape(ruleSet.rules[0]!).checked).toBe(true);
    });
  }

  it('names the four fields, the values and the precedence', () => {
    expect(SYNTAX_FIELDS.map((f) => f.name)).toEqual(['capability', 'match', 'exclude', 'effect']);
    const all = SYNTAX_FIELDS.map((f) => f.text).join(' ');
    for (const word of ['fs_read', 'fs_write', 'allow', 'ask', 'deny']) expect(all).toContain(word);
    expect(WINNER_TEXT).toContain('deny beats ask and ask beats allow');
  });

  it('every editor has the disclosure, closed by default, and a placeholder', async () => {
    render(<RuleEditor candidate={parseCandidate('A', '', null)} text="" onText={() => undefined} />);
    const details = screen.getByText('Rule syntax').closest('details') as HTMLDetailsElement;
    expect(details.open).toBe(false);
    await userEvent.click(screen.getByText('Rule syntax'));
    expect(details.open).toBe(true);
    expect(details.textContent).toContain('exclude');
    expect((screen.getByLabelText(/Rule set A/) as HTMLTextAreaElement).placeholder).toBe(RULES_PLACEHOLDER);
  });
});
