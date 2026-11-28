import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { parseAcpStream } from '../src/index.js';
import { adapterContract } from './support/adapterContract.js';
import { arbAcpText } from './support/arbitraries-text.js';
import { readText } from './support/files.js';

const fixture = (name: string): string => readText(join(fileURLToPath(new URL('..', import.meta.url)), 'fixtures/synthetic', name));

adapterContract({
  name: 'acp-stream',
  origin: 'acp-stream',
  parse: parseAcpStream,
  label: 'stream.jsonl',
  valid: ['acp-approvals', 'acp-tools', 'acp-run-finished', 'acp-diagnostics', 'acp-incomplete', 'acp-run-error'].map((n) => fixture(`${n}.jsonl`)),
  arbText: arbAcpText,
});
