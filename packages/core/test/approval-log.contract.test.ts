import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { parseApprovalLog } from '../src/index.js';
import { adapterContract } from './support/adapterContract.js';
import { arbApprovalLogText } from './support/arbitraries-text.js';
import { readText } from './support/files.js';
const fixture = (name: string): string => readText(join(fileURLToPath(new URL('..', import.meta.url)), 'fixtures/synthetic', name));
adapterContract({
  name: 'approval-log',
  origin: 'approval-log',
  parse: parseApprovalLog,
  label: 'approvals.jsonl',
  valid: [fixture('approval-log.jsonl')],
  arbText: arbApprovalLogText,
});
