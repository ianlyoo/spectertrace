// Purity guard (design 11.4). Private to tests.
// `findForbidden` works on text so the guard itself can be tested without writing a forbidden file.

export interface PurityFinding {
  line: number;
  rule: string;
}

const FORBIDDEN: readonly { rule: string; re: RegExp }[] = [
  { rule: 'Date.now', re: /\bDate\.now\b/ },
  { rule: 'new Date() without arguments', re: /\bnew Date\(\s*\)/ },
  { rule: 'Math.random', re: /\bMath\.random\b/ },
  { rule: 'performance', re: /\bperformance\./ },
  { rule: 'fetch', re: /\bfetch\(/ },
  { rule: 'XMLHttpRequest', re: /\bXMLHttpRequest\b/ },
  { rule: 'localStorage', re: /\blocalStorage\b/ },
  { rule: 'node: import', re: /\bfrom\s+['"]node:/ },
  { rule: 'node: require', re: /\brequire\(\s*['"]node:/ },
  { rule: 'localeCompare', re: /\blocaleCompare\b/ },
  { rule: 'toLocale', re: /\btoLocale\w*\(/ },
  { rule: 'Intl', re: /\bIntl\./ },
  { rule: 'process', re: /\bprocess\./ },
];

export function findForbidden(text: string): PurityFinding[] {
  const findings: PurityFinding[] = [];
  text.split('\n').forEach((line, i) => {
    for (const { rule, re } of FORBIDDEN) {
      if (re.test(line)) findings.push({ line: i + 1, rule });
    }
  });
  return findings;
}

// Folders whose code may import only from their own folder and from contract/ (design 11.4).
export const ISOLATED_FOLDERS = ['permissions', 'reducer'] as const;

export function findCrossFolderImports(folder: string, text: string): PurityFinding[] {
  const findings: PurityFinding[] = [];
  text.split('\n').forEach((line, i) => {
    const m = /\bfrom\s+['"](\.[^'"]*)['"]/.exec(line);
    if (!m || m[1] === undefined) return;
    const spec = m[1];
    if (spec.startsWith('./')) return; // same folder
    const top = /^\.\.\/([^/]+)\//.exec(spec)?.[1];
    if (top === folder || top === 'contract') return;
    findings.push({ line: i + 1, rule: `import outside ${folder}/ and contract/` });
  });
  return findings;
}
