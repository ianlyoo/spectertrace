import { describe, expect, it } from 'vitest';
import { listFiles, readText, SOURCE_EXTENSIONS, stripComments } from './tree';

const FORBIDDEN: ReadonlyArray<readonly [string, RegExp]> = [
  ['fetch', /\bfetch\s*\(/],
  ['XMLHttpRequest', /XMLHttpRequest/],
  ['sendBeacon', /sendBeacon/],
  ['WebSocket', /WebSocket/],
  ['EventSource', /EventSource/],
  ['localStorage', /localStorage/],
  ['sessionStorage', /sessionStorage/],
  ['indexedDB', /indexedDB/i],
  ['caches', /\bcaches\b/],
  ['document.cookie', /document\s*\.\s*cookie/],
  ['serviceWorker', /serviceWorker/i],
  ['console', /\bconsole\s*\./],
  ['dangerouslySetInnerHTML', /dangerouslySetInnerHTML/],
  ['innerHTML', /innerHTML/],
  ['outerHTML', /outerHTML/],
  ['insertAdjacentHTML', /insertAdjacentHTML/],
  ['document.write', /document\s*\.\s*write/],
  ['eval', /\beval\s*\(/],
  ['new Function', /new\s+Function\b/],
  ['srcdoc', /srcdoc/i],
];

export const CLIPBOARD_FILE = 'src/ui/CopyButton.tsx';

// The forbidden APIs that `source` of `file` uses. Comments are not code, so they are not read.
export function findForbidden(file: string, source: string): string[] {
  const code = stripComments(source);
  const found = FORBIDDEN.filter(([, re]) => re.test(code)).map(([name]) => name);
  if (/navigator\s*\.\s*clipboard/.test(code) && file !== CLIPBOARD_FILE) found.push('navigator.clipboard');
  return found;
}

describe('[2.2, 2.3, 2.6] forbidden APIs', () => {
  it('[2.2, 2.3, 2.6] each pattern fails on a defective string', () => {
    const defects = [
      'fetch("x")', 'new XMLHttpRequest()', 'navigator.sendBeacon(u)', 'new WebSocket(u)', 'new EventSource(u)',
      'localStorage.getItem(k)', 'sessionStorage.x', 'window.indexedDB', 'caches.open(n)', 'document.cookie = a', 'navigator.serviceWorker.register(u)',
      'console.log(1)', '<div dangerouslySetInnerHTML={{}} />', 'el.innerHTML = s', 'el.outerHTML = s', 'el.insertAdjacentHTML("a", s)',
      'document.write(s)', 'eval(s)', 'new Function(s)', '<iframe srcdoc={s} />', 'navigator.clipboard.writeText(s)',
    ];
    for (const defect of defects) expect(findForbidden('src/a.tsx', defect), defect).not.toEqual([]);
  });

  it('[2.6] navigator.clipboard is allowed only in src/ui/CopyButton.tsx', () => {
    expect(findForbidden(CLIPBOARD_FILE, 'navigator.clipboard.writeText(s)')).toEqual([]);
    expect(findForbidden('src/ui/Other.tsx', 'navigator.clipboard.writeText(s)')).toEqual(['navigator.clipboard']);
  });

  it('ignores comments and ordinary words', () => {
    expect(findForbidden('src/a.ts', '// never fetch( or eval(\n/* console.log */\nconst fetchRows = 1; const prefetched = 2;')).toEqual([]);
  });

  it('[2.2, 2.3, 2.6] the real src/ passes', () => {
    const files = listFiles('src', SOURCE_EXTENSIONS);
    expect(files.length).toBeGreaterThan(0);
    const problems = files.flatMap((f) => findForbidden(f, readText(f)).map((p) => `${f}: ${p}`));
    expect(problems).toEqual([]);
  });
});
