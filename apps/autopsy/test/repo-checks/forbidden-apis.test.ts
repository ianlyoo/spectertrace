import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Joins fragments at run time, so this file never holds a forbidden token as one literal. */
const j = (...parts: string[]) => parts.join('');

interface Rule {
  id: string;
  re: RegExp;
}

const rule = (id: string, source: string): Rule => ({ id, re: new RegExp(source) });

/** Network, storage and console APIs (2.3, 2.6, 13.4). */
export const NETWORK_STORAGE_RULES: Rule[] = [
  rule('fetch', String.raw`\bfetch\s*\(`),
  rule('XMLHttpRequest', String.raw`\bXMLHttpRequest\b`),
  rule('sendBeacon', String.raw`\bsendBeacon\b`),
  rule('WebSocket', String.raw`\bWebSocket\b`),
  rule('EventSource', String.raw`\bEventSource\b`),
  rule('localStorage', String.raw`\blocalStorage\b`),
  rule('sessionStorage', String.raw`\bsessionStorage\b`),
  rule('indexedDB', String.raw`\bindexedDB\b`),
  rule('caches', String.raw`\bcaches\b`),
  rule('cookie', String.raw`\bdocument\s*\.\s*cookie\b`),
  rule('serviceWorker', String.raw`\bserviceWorker\b`),
  rule('BroadcastChannel', String.raw`\bBroadcastChannel\b`),
  rule('console', String.raw`\bconsole\s*\.`),
  rule('clipboard', String.raw`\bclipboard\b`),
  rule('remote-script', String.raw`<script[^>]*\bsrc\s*=\s*["']https?:`),
];

/** HTML and code sinks (6.14). */
export const HTML_SINK_RULES: Rule[] = [
  rule('dangerouslySetInnerHTML', String.raw`\bdangerouslySetInnerHTML\b`),
  rule('innerHTML', String.raw`\binnerHTML\b`),
  rule('outerHTML', String.raw`\bouterHTML\b`),
  rule('insertAdjacentHTML', String.raw`\binsertAdjacentHTML\b`),
  rule('document.write', String.raw`\bdocument\s*\.\s*write(ln)?\s*\(`),
  rule('eval', String.raw`\beval\s*\(`),
  rule('new Function', String.raw`\bnew\s+Function\b`),
  rule('srcdoc', String.raw`\bsrcdoc\b`),
];

/** Viewport-dependent logic (10.2 keeps one layout driven by CSS only). */
export const VIEWPORT_RULES: Rule[] = [
  rule('matchMedia', String.raw`\bmatchMedia\b`),
  rule('innerWidth', String.raw`\binnerWidth\b`),
];

/** Wards features that the viewer must not carry (10.2). */
export const WARDS_FEATURE_RULES: Rule[] = [
  rule('evaluate', String.raw`\bevaluate\s*\(`),
  rule('diverge', String.raw`\bdiverge\s*\(`),
  rule('parsePermissions', String.raw`\bparsePermissions\s*\(`),
];

export const ALL_RULES: Rule[] = [
  ...NETWORK_STORAGE_RULES,
  ...HTML_SINK_RULES,
  ...VIEWPORT_RULES,
  ...WARDS_FEATURE_RULES,
];

/** Removes block and line comments. A `//` that follows `:` (a URL) is kept. */
export function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

/** Returns the ids of the rules that match `source`, comments excluded. */
export function scanForbidden(source: string, rules: Rule[] = ALL_RULES): string[] {
  const code = stripComments(source);
  return rules.filter((r) => r.re.test(code)).map((r) => r.id);
}

/** Files that may use a rule that is banned everywhere else. The copy button is the only clipboard user (10.13). */
export const ALLOWED_IN: Record<string, string[]> = { 'src/components/CopyButton.tsx': ['clipboard'] };

/** Findings for one file of src/, after the per-file allowances. */
export function scanFile(path: string, source: string): string[] {
  const allowed = ALLOWED_IN[path] ?? [];
  return scanForbidden(source).filter((id) => !allowed.includes(id));
}

const CORE_NAMES = ['lineAt', 'detectFormat', 'coalesceChunks'];

/** Names declared locally that Core already provides (13.14). Imports and calls are fine. */
export function findLocalCoreReplacements(source: string): string[] {
  const code = stripComments(source);
  const found: string[] = [];
  for (const name of CORE_NAMES) {
    const declared = new RegExp(
      String.raw`\b(?:function\s*\*?|const|let|var|class)\s+${name}\b|^\s*(?:export\s+)?(?:async\s+)?${name}\s*\([^)]*\)\s*(?::[^={;]+)?\{`,
      'm',
    );
    if (declared.test(code)) found.push(name);
  }
  return found;
}

/** Top-level `let`, `var` and empty or `new` collections held in module scope (2.5). */
export function findModuleState(source: string): string[] {
  const code = stripComments(source);
  const found: string[] = [];
  for (const line of code.split('\n')) {
    if (/^(?:export\s+)?(?:let|var)\s/.test(line)) found.push(line.trim());
    else if (
      /^(?:export\s+)?const\s+\w+(?:\s*:[^=]+)?\s*=\s*(?:new\s+(?:Map|Set|WeakMap|WeakSet|Array)\b|\[\s*\]|\{\s*\})/.test(
        line,
      )
    ) {
      found.push(line.trim());
    }
  }
  return found;
}

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

const rel = (p: string) => relative(ROOT, p).split(sep).join('/');
const srcFiles = walk(join(ROOT, 'src'));
const read = (p: string) => readFileSync(p, 'utf8');

describe('forbidden API scanner', () => {
  const samples: Array<[string, string, string]> = [
    ['fetch', j('fet', 'ch', '("x")'), 'fetch'],
    ['XMLHttpRequest', j('new XML', 'HttpRequest()'), 'XMLHttpRequest'],
    ['sendBeacon', j('navigator.send', 'Beacon("x")'), 'sendBeacon'],
    ['WebSocket', j('new Web', 'Socket("x")'), 'WebSocket'],
    ['EventSource', j('new Event', 'Source("x")'), 'EventSource'],
    ['localStorage', j('local', 'Storage.getItem("k")'), 'localStorage'],
    ['sessionStorage', j('session', 'Storage.setItem("k","v")'), 'sessionStorage'],
    ['indexedDB', j('indexed', 'DB.open("d")'), 'indexedDB'],
    ['caches', j('cach', 'es.open("c")'), 'caches'],
    ['cookie', j('document.', 'cookie = "a=b"'), 'cookie'],
    ['serviceWorker', j('navigator.service', 'Worker.register("w")'), 'serviceWorker'],
    ['BroadcastChannel', j('new Broadcast', 'Channel("c")'), 'BroadcastChannel'],
    ['console', j('con', 'sole.log(1)'), 'console'],
    ['clipboard', j('navigator.clip', 'board.writeText("x")'), 'clipboard'],
    ['remote-script', j('<script src="ht', 'tps://example.test/a.js"></script>'), 'remote-script'],
  ];

  it.each(samples)('[2.3, 2.6, 13.4] flags %s on a defective string', (_n, text, id) => {
    expect(scanForbidden(text)).toContain(id);
  });

  const sinks: Array<[string, string]> = [
    ['dangerouslySetInnerHTML', j('<div dangerously', 'SetInnerHTML={{ __html: x }} />')],
    ['innerHTML', j('el.inner', 'HTML = x')],
    ['outerHTML', j('el.outer', 'HTML = x')],
    ['insertAdjacentHTML', j('el.insertAdjacent', 'HTML("beforeend", x)')],
    ['document.write', j('document.wri', 'te(x)')],
    ['eval', j('ev', 'al(x)')],
    ['new Function', j('new Func', 'tion("return 1")')],
    ['srcdoc', j('<iframe src', 'doc="x"></iframe>')],
  ];

  it.each(sinks)('[6.14] flags the %s sink', (id, text) => {
    expect(scanForbidden(text)).toContain(id);
  });

  it.each([
    ['matchMedia', j('window.match', 'Media("(max-width: 1px)")')],
    ['innerWidth', j('window.inner', 'Width < 400')],
    ['evaluate', j('eval', 'uate(rules, session)')],
    ['diverge', j('dive', 'rge(a, b)')],
    ['parsePermissions', j('parse', 'Permissions(text)')],
  ])('[10.2] flags %s', (id, text) => {
    expect(scanForbidden(text)).toContain(id);
  });

  it('[10.13] the clipboard is allowed in CopyButton.tsx only', () => {
    const text = j('navigator.clip', 'board.writeText("x")');
    expect(scanFile('src/components/CopyButton.tsx', text)).toEqual([]);
    expect(scanFile('src/components/Drawer.tsx', text)).toEqual(['clipboard']);
    expect(scanFile('src/components/CopyButton.tsx', j('fet', 'ch("x")'))).toEqual(['fetch']);
  });

  it('[2.3] ignores forbidden words inside comments and unrelated identifiers', () => {
    const text = [
      j('// fet', 'ch(', ') is not allowed'),
      j('/* con', 'sole.log */'),
      j('const prefet', 'ch = 1;'),
      j('const evalu', 'ated = 1;'),
    ].join('\n');
    expect(scanForbidden(text)).toEqual([]);
  });

  it('[2.3, 2.6, 6.14, 10.2, 13.4] passes on the real src/ and index.html', () => {
    expect(srcFiles.length).toBeGreaterThan(0);
    const problems: string[] = [];
    for (const f of [...srcFiles, join(ROOT, 'index.html')]) {
      for (const id of scanFile(rel(f), read(f))) problems.push(`${rel(f)}: ${id}`);
    }
    expect(problems).toEqual([]);
  });
});

describe('Core replacement check', () => {
  it('[13.14] flags a file that defines function lineAt', () => {
    expect(findLocalCoreReplacements(j('export function line', 'At(s: string, n: number) {}'))).toEqual([
      'lineAt',
    ]);
  });

  it('[13.14] flags const and method forms of the other names', () => {
    expect(findLocalCoreReplacements(j('const detect', 'Format = () => 1;'))).toEqual(['detectFormat']);
    expect(findLocalCoreReplacements(j('class A {\n  coalesce', 'Chunks(x: string[]) {\n  }\n}'))).toEqual([
      'coalesceChunks',
    ]);
  });

  it('[13.14] accepts importing and calling the Core functions', () => {
    const text = [
      j("import { line", "At, detect", "Format } from '../core';"),
      j('const a = line', 'At(text, 1);'),
      j('const b = detect', 'Format(text);'),
    ].join('\n');
    expect(findLocalCoreReplacements(text)).toEqual([]);
  });

  it('[13.14] passes on the real src/', () => {
    const problems = srcFiles.flatMap((f) => findLocalCoreReplacements(read(f)).map((n) => `${rel(f)}: ${n}`));
    expect(problems).toEqual([]);
  });
});

describe('module state check', () => {
  it('[2.5] flags top-level let, var and empty collections', () => {
    expect(findModuleState('let cache = 1;')).toHaveLength(1);
    expect(findModuleState('export var x = 1;')).toHaveLength(1);
    expect(findModuleState('const seen = new Map();')).toHaveLength(1);
    expect(findModuleState('const items = [];')).toHaveLength(1);
    expect(findModuleState('const bag = {};')).toHaveLength(1);
  });

  it('[2.5] accepts constants and block-scoped let', () => {
    const text = ["const LIMIT = 10;", 'export function f() {', '  let n = 0;', '  return n;', '}'].join('\n');
    expect(findModuleState(text)).toEqual([]);
  });

  it('[2.5] passes on src/load and src/session', () => {
    const files = [...walk(join(ROOT, 'src', 'load')), ...walk(join(ROOT, 'src', 'session'))];
    const problems = files.flatMap((f) => findModuleState(read(f)).map((l) => `${rel(f)}: ${l}`));
    expect(problems).toEqual([]);
  });
});
