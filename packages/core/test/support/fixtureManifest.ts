// The check of fixtures/manifest.json (design 11.3, requirement 7.10). Private to tests.

export interface ManifestEntry {
  path?: unknown;
  kind?: unknown;
  description?: unknown;
  sanitizedWith?: unknown;
  report?: unknown;
  reviewer?: unknown;
  sha256?: unknown;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
const isCountRecord = (v: unknown): boolean => isRecord(v) && Object.values(v).every(isCount);

// The problems of one entry, as `path: message`. A synthetic entry has no sanitizer fields. A sanitized entry has the
// version of the tool, the report that it printed (counts only) and a note by the reviewer with the date.
export function entryProblems(entry: unknown): string[] {
  if (!isRecord(entry)) return ['(entry): not an object'];
  const name = typeof entry['path'] === 'string' ? entry['path'] : '(no path)';
  const problems: string[] = [];
  const add = (message: string): void => void problems.push(`${name}: ${message}`);
  if (typeof entry['path'] !== 'string' || entry['path'] === '') add('path must be a non-empty string');
  if (typeof entry['description'] !== 'string' || entry['description'].length <= 10) add('description must be a sentence');
  const kind = entry['kind'];
  const has = (key: string): boolean => Object.hasOwn(entry, key);
  if (kind === 'synthetic') {
    for (const key of ['sanitizedWith', 'report', 'reviewer', 'sha256']) if (has(key)) add(`a synthetic entry has no ${key}`);
  } else if (kind === 'sanitized') {
    if (typeof entry['sanitizedWith'] !== 'string' || entry['sanitizedWith'] === '') add('a sanitized entry needs sanitizedWith (the version the tool printed)');
    const report = entry['report'];
    if (!isRecord(report)) add('a sanitized entry needs the report that the tool printed');
    else {
      if (!isCount(report['linesTotal']) || !isCount(report['linesChanged'])) add('report needs linesTotal and linesChanged as counts');
      if (!isCountRecord(report['categories']) || !isCountRecord(report['distinctValues'])) add('report needs categories and distinctValues as counts');
      for (const key of Object.keys(report)) if (!['linesTotal', 'linesChanged', 'categories', 'distinctValues'].includes(key)) add(`report has the unexpected key ${key}`);
    }
    const reviewer = entry['reviewer'];
    if (!isRecord(reviewer)) add('a sanitized entry needs a reviewer note');
    else {
      if (typeof reviewer['note'] !== 'string' || reviewer['note'].trim().length <= 10) add('reviewer.note must be a sentence');
      if (typeof reviewer['reviewedOn'] !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(reviewer['reviewedOn'])) add('reviewer.reviewedOn must be an ISO date');
    }
    if (has('sha256') && (typeof entry['sha256'] !== 'string' || !/^[0-9a-f]{64}$/.test(entry['sha256']))) add('sha256 must be 64 lowercase hex digits');
    if (typeof entry['path'] === 'string' && !entry['path'].startsWith('sanitized/')) add('a sanitized fixture lives under sanitized/');
  } else {
    add('kind must be synthetic or sanitized');
  }
  if (kind === 'synthetic' && typeof entry['path'] === 'string' && !entry['path'].startsWith('synthetic/')) add('a synthetic fixture lives under synthetic/');
  return problems;
}

export function manifestProblems(manifest: unknown): string[] {
  if (!isRecord(manifest) || !Array.isArray(manifest['files'])) return ['(manifest): files must be an array'];
  const files = manifest['files'] as unknown[];
  const problems = files.flatMap((f) => entryProblems(f));
  const paths = files.map((f) => (isRecord(f) ? f['path'] : undefined)).filter((p): p is string => typeof p === 'string');
  if (new Set(paths).size !== paths.length) problems.push('(manifest): a path is listed twice');
  if (paths.some((p, i) => i > 0 && (paths[i - 1] as string) > p)) problems.push('(manifest): paths are not in sorted order');
  return problems;
}
