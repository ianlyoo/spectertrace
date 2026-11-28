// The quick reference of permissions.yaml (3.14, 14.10). Only fields and values that the conformance profile checked are
// named, and both examples are shapes that were run in Kiro (a test parses them with Core and looks the shapes up).

export interface SyntaxField {
  readonly name: string;
  readonly text: string;
}

export const SYNTAX_FIELDS: readonly SyntaxField[] = [
  { name: 'capability', text: 'what the call does: fs_read (read a file) or fs_write (write a file).' },
  { name: 'match', text: 'a list of paths or patterns the rule covers, such as ".gitignore" or "src/**". Leave it out to cover every path.' },
  { name: 'exclude', text: 'a list of patterns the rule skips, even when match covers them.' },
  { name: 'effect', text: 'allow (run without asking), ask (prompt first) or deny (refuse). evaluate leaves the choice to Kiro at run time.' },
];

export const EXAMPLE_MATCH = 'rules:\n  - capability: fs_write\n    match: [".gitignore"]\n    effect: ask\n';
export const EXAMPLE_MATCH_NOTE = 'Asks before any write to .gitignore.';
export const EXAMPLE_EXCLUDE = 'rules:\n  - capability: fs_write\n    match: ["**"]\n    exclude: ["docs/**"]\n    effect: allow\n';
export const EXAMPLE_EXCLUDE_NOTE = 'Allows every write except those under docs/.';

export const WINNER_TEXT = 'When several rules cover a call, deny beats ask and ask beats allow. When none does, Kiro\'s built-in default applies. In a headless run nobody can answer an ask, so that call does not run.';

export const SYNTAX_SUMMARY = 'Rule syntax';
export const RULES_PLACEHOLDER = 'Write rules here, for example capability fs_write with effect ask. Open "Rule syntax" for the fields.';
