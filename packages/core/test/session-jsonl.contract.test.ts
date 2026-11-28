import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { parseSessionJsonl } from '../src/index.js';
import { adapterContract } from './support/adapterContract.js';
import { arbSessionText } from './support/arbitraries-text.js';
import { readText } from './support/files.js';

const fixture = (name: string): string => readText(join(fileURLToPath(new URL('..', import.meta.url)), 'fixtures/synthetic', name));

adapterContract({
  name: 'session-jsonl',
  origin: 'session-jsonl',
  parse: parseSessionJsonl,
  label: 'session.jsonl',
  valid: [fixture('session-basic.jsonl'), fixture('session-approvals.jsonl'), fixture('session-hook.jsonl')],
  arbText: arbSessionText,
});
