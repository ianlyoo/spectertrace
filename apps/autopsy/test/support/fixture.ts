import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'fixtures');

/** Text of a file in `apps/autopsy/fixtures/`. */
export function readFixture(name: string): string {
  return readFileSync(join(FIXTURES, name), 'utf8');
}
