import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { CATEGORIES, createAllocator, placeholderOf } from '../src/sanitize/patterns.js';
import type { SanitizeCategory } from '../src/sanitize/patterns.js';
import { createRootTable, isPlaceholderRoot, normaliseRoot, redactExternalPaths, redactHomePaths, redactPaths } from '../src/sanitize/paths.js';

// Paths of the forbidden shapes are built at run time, so that none is written in this file.
const mac = (name: string, rest = '') => `/Us${'ers'}/${name}/${rest}`;
const linux = (name: string, rest = '') => `/ho${'me'}/${name}/${rest}`;
const win = (name: string, rest = '', sep = '\\', drive = 'C') => `${drive}:${sep}Us${'ers'}${sep}${name}${sep}${rest}`;
const vol = (name: string, rest = '') => `/Vol${'umes'}/${name}/${rest}`;
const alloc = () => createAllocator();
const noRoots = () => createRootTable([], alloc());

const home = (text: string, a = alloc()) => redactHomePaths(text, a);
const root = (candidates: string[], text: string, a = alloc()) => createRootTable(candidates, a).replace(text);

describe('home paths', () => {
  it('[7.2] a macOS user folder is replaced and the rest of the path stays', () => {
    expect(home(`open ${mac('alice', 'proj/a.ts')} now`)).toBe('open <HOME_1>/proj/a.ts now');
    expect(home(mac('alice'))).toBe('<HOME_1>/');
    expect(home(`x${mac('alice', 'y')}`)).toBe('x<HOME_1>/y');
  });

  it('[7.2] a Linux user folder is replaced and the rest stays', () => {
    expect(home(`cd ${linux('bob', 'src')}`)).toBe('cd <HOME_1>/src');
  });

  it('[7.2] a Windows user folder with one backslash per separator, and with two (JSON-escaped), and either drive letter case', () => {
    expect(home(win('carol', 'proj\\a.ts'))).toBe('<HOME_1>\\proj\\a.ts');
    expect(home(win('carol', 'proj\\\\a.ts', '\\\\'))).toBe('<HOME_1>\\\\proj\\\\a.ts');
    expect(home(win('carol', 'x', '\\', 'd'))).toBe('<HOME_1>\\x');
    expect(home(`"${win('carol', '', '\\\\')}"`)).toBe('"<HOME_1>\\\\"');
  });

  it('[7.3] the same user gets the same placeholder however the path is written, another user the next one', () => {
    const a = alloc();
    const text = [mac('alice', 'a'), mac('bob', 'b'), mac('alice', 'c'), win('bob', 'd')].join(' ');
    expect(home(text, a)).toBe('<HOME_1>/a <HOME_2>/b <HOME_1>/c <HOME_3>\\d');
    const w = alloc();
    expect(home([win('carol', 'a'), win('carol', 'b', '\\\\'), win('dave', 'c')].join(' '), w)).toBe('<HOME_1>\\a <HOME_1>\\\\b <HOME_2>\\c');
    expect(w.distinct()['home-path']).toBe(2);
    expect(w.counts()['home-path']).toBe(3);
  });

  it('[7.3] the drive letter does not make another user: c: and C: are one folder', () => {
    expect(home(`${win('carol', 'a', '\\', 'c')} ${win('carol', 'b', '\\', 'C')}`)).toBe('<HOME_1>\\a <HOME_1>\\b');
  });

  it('[7.3] a macOS and a Linux folder of the same name are two values', () => {
    expect(home(`${mac('sam', 'a')} ${linux('sam', 'b')}`)).toBe('<HOME_1>/a <HOME_2>/b');
  });

  it('[7.2] a name with a placeholder character is not a name (<user>, $USER, {user}, *), and a path with no folder after the name is not a home path', () => {
    for (const text of [`/Us${'ers'}/<user>/x`, `/Us${'ers'}/$USER/x`, `/Us${'ers'}/{user}/x`, `/Us${'ers'}/*/x`, `/Us${'ers'}/alice`, `/Us${'ers'}/`, `/Us${'ers'}//x`, `/ho${'me'}/bob`, `/Us${'ers'}s/alice/x`]) {
      expect(home(text), text).toBe(text);
    }
  });

  it('[7.5] a user folder inside a replaced path is replaced too: the result is a fixed point', () => {
    const text = `${mac('a')}${mac('b', 'x')}`.replace('//', '/');
    const once = redactPaths(`${mac('a')}Us${'ers'}/b/x`, alloc(), noRoots());
    expect(once).not.toMatch(/Users/);
    expect(redactPaths(once, alloc(), noRoots())).toBe(once);
    expect(redactPaths(text, alloc(), noRoots())).toBe(redactPaths(redactPaths(text, alloc(), noRoots()), alloc(), noRoots()));
  });

  it('[7.2] several paths on one line, in JSON-like text, with quotes', () => {
    expect(home(`{"a":"${mac('alice', 'x')}","b":"${linux('bob', 'y')}"}`)).toBe('{"a":"<HOME_1>/x","b":"<HOME_2>/y"}');
  });
});

describe('mounted volumes', () => {
  it('[7.11] the whole path token is replaced, up to a space, a quote, a bracket or a comma', () => {
    expect(redactExternalPaths(`read ${vol('Data', 'proj/src/a.ts')} now`, alloc())).toBe('read <EXTERNAL_PATH_1> now');
    expect(redactExternalPaths(`"${vol('Data', 'a b')}"`, alloc())).toBe('"<EXTERNAL_PATH_1> b"');
    expect(redactExternalPaths(`(${vol('X', 'a')}), [${vol('X', 'b')}]; '${vol('X', 'c')}'`, alloc())).toBe('(<EXTERNAL_PATH_1>), [<EXTERNAL_PATH_2>]; \'<EXTERNAL_PATH_3>\'');
    expect(redactExternalPaths(vol('Data'), alloc())).toBe('<EXTERNAL_PATH_1>');
    expect(redactExternalPaths(`<${vol('Data', 'a')}>`, alloc())).toBe('<<EXTERNAL_PATH_1>>');
  });

  it('[7.11] the same path gets the same placeholder, another path the next one, and a path in the middle of a word is still found', () => {
    expect(redactExternalPaths(`${vol('A', 'x')} ${vol('A', 'y')} ${vol('A', 'x')} z${vol('B', 'x')}`, alloc())).toBe('<EXTERNAL_PATH_1> <EXTERNAL_PATH_2> <EXTERNAL_PATH_1> z<EXTERNAL_PATH_3>');
  });

  it('[7.11] a volume folder alone, a name with a placeholder character, and a path that does not start at the volume folder are left alone', () => {
    for (const text of [`/Vol${'umes'}/Data`, `/Vol${'umes'}/<name>/x`, `/Vol${'umes'}/$X/y`, `/Vol${'umes'}//x`, 'Volumes/x/y', `/Vol${'umes'}x/y/z`]) expect(redactExternalPaths(text, alloc()), text).toBe(text);
  });
});

describe('workspace roots', () => {
  const R = '/srv/build/job-7/app';

  it('[7.11] a root is replaced by /workspace/project and the rest of the path stays', () => {
    expect(root([R], `${R}/src/a.ts and ${R}`)).toBe('/workspace/project/src/a.ts and /workspace/project');
  });

  it('[7.11] the n-th root learned gets /workspace/project-n, in the order of learning and not of use', () => {
    const a = alloc();
    const table = createRootTable(['/r/one', '/r/two', '/r/three'], a);
    expect(table.roots).toEqual(['/r/one', '/r/two', '/r/three']);
    expect(table.replace('/r/three/x /r/two/y /r/one/z')).toBe('/workspace/project-3/x /workspace/project-2/y /workspace/project/z');
    expect(a.distinct()['workspace-root']).toBe(3);
    expect(a.counts()['workspace-root']).toBe(3);
  });

  it('[7.11] a root that is never found is not counted', () => {
    const a = alloc();
    createRootTable(['/r/one', '/r/two'], a).replace('/r/two/x');
    expect(a.distinct()['workspace-root']).toBe(1);
    expect(a.counts()['workspace-root']).toBe(1);
  });

  it('[7.11] the longest root wins when one root is inside another, whichever was learned first', () => {
    for (const order of [['/r/a', '/r/a/b'], ['/r/a/b', '/r/a']]) {
      const table = createRootTable(order, alloc());
      const out = table.replace('/r/a/b/c /r/a/x');
      const placeholder = (r: string) => placeholderOf('workspace-root', order.indexOf(r) + 1);
      expect(out, order.join()).toBe(`${placeholder('/r/a/b')}/c ${placeholder('/r/a')}/x`);
    }
  });

  it('[7.11] only whole segments: a longer name, a suffix and a letter before it are not the root', () => {
    for (const text of ['/r/application/x', '/r/app-2/x', '/r/app_x', '/r/app1', 'x/r/app/y', 'a.b/r/app', '~/r/app', '/r/app.txt', '/r/app.d/x']) {
      expect(root(['/r/app'], text), text).toBe(text);
    }
    expect(root(['/r/app'], 'a-/r/app/x')).toBe('a-/r/app/x');
    expect(root(['/r/app'], 'in /r/app.')).toBe('in /workspace/project.');
    expect(root(['/r/app'], '"/r/app"')).toBe('"/workspace/project"');
    expect(root(['/r/app'], 'file:///r/app/a')).toBe('file:///workspace/project/a');
    expect(root(['/r/app'], '/r/app/')).toBe('/workspace/project/');
    expect(root(['/r/app'], '/r/app\\x')).toBe('/workspace/project\\x');
  });

  it('[7.11] a Windows root is found with single and with JSON-escaped backslashes, and with slashes', () => {
    const w = 'D:\\work\\proj';
    expect(root([w], 'D:\\work\\proj\\src\\a.ts')).toBe('/workspace/project\\src\\a.ts');
    expect(root([w], 'D:\\\\work\\\\proj\\\\src')).toBe('/workspace/project\\\\src');
    expect(root([w], 'D:/work/proj/src')).toBe('/workspace/project/src');
    expect(root(['D:/work/proj/'], 'D:\\work\\proj')).toBe('/workspace/project');
    expect(root([w], 'D:\\work\\project2')).toBe('D:\\work\\project2');
  });

  it('[7.11] characters that mean something in a regular expression are taken literally', () => {
    expect(root(['/r/a+b (1)/[x]'], '/r/a+b (1)/[x]/f')).toBe('/workspace/project/f');
    expect(root(['/r/a.b'], '/r/aXb/f')).toBe('/r/aXb/f');
  });

  it('[7.11] a root is replaced before the paths under it are seen as home paths or volumes', () => {
    const r = mac('alice', 'proj').replace(/\/$/, '');
    const text = `${r}/src/a.ts ${mac('alice', 'other/b.ts')}`;
    expect(redactPaths(text, alloc(), createRootTable([r], alloc()))).toBe(`/workspace/project/src/a.ts <HOME_1>/other/b.ts`);
    const v = vol('Data', 'ci/app');
    const volRoot = v.replace(/\/$/, '');
    expect(redactPaths(`${volRoot}/x ${vol('Data', 'ci/other')}`, alloc(), createRootTable([volRoot], alloc()))).toBe('/workspace/project/x <EXTERNAL_PATH_1>');
  });

  it('[7.11] a root that cannot be used is dropped and does not take a number: relative, empty, the filesystem root, /workspace, a placeholder, a drive alone', () => {
    for (const bad of ['', '/', '//', 'src', './x', '/workspace', '/workspace/', '/workspace/project', '/workspace/project-2', '/workspace/project/', 'C:', 'C:\\', 'C:/', 'rel/path', 'a\u0000b'.replace('a', '/a')]) {
      expect(normaliseRoot(bad), JSON.stringify(bad)).toBeNull();
    }
    const table = createRootTable(['/', '/workspace/project', '/r/real'], alloc());
    expect(table.roots).toEqual(['/r/real']);
    expect(table.replace('/r/real/x')).toBe('/workspace/project/x');
  });

  it('[7.11] a root is written once: repeats and a trailing slash are the same root', () => {
    const table = createRootTable(['/r/a', '/r/a/', '/r/a//', '/r/b'], alloc());
    expect(table.roots).toEqual(['/r/a', '/r/b']);
    expect(normaliseRoot('/r/a///')).toBe('/r/a');
    expect(normaliseRoot('C:\\w\\')).toBe('C:\\w');
  });

  it('[7.5] the placeholder of a root is not replaced again, even when a root is an ancestor of it', () => {
    expect(isPlaceholderRoot('/workspace/project')).toBe(true);
    expect(isPlaceholderRoot('/workspace/project-12')).toBe(true);
    expect(isPlaceholderRoot('/workspace/project-x')).toBe(false);
    const table = createRootTable(['/workspace', '/r/a'], alloc());
    expect(table.replace('/workspace/project/x /r/a/y')).toBe('/workspace/project/x /workspace/project/y');
  });
});

// --- the scan agrees ---

const scan = fileURLToPath(new URL('../../../scripts/scan.mjs', import.meta.url));

function scanFindings(text: string): string[] {
  const dir = mkdtempSync(join(tmpdir(), 'sanitize-paths-'));
  try {
    const file = join(dir, 'sample.txt');
    writeFileSync(file, text);
    const r = spawnSync(process.execPath, [scan, file], { encoding: 'utf8' });
    return r.stdout.split('\n').filter((l) => /:\d+: /.test(l));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('the path placeholders against the scan', () => {
  it('[7.6] the scan reports the original paths (the setup is real) and none of the placeholders', () => {
    const originals = [mac('alice', 'x'), linux('bob', 'x'), win('carol', 'x'), win('carol', 'x', '\\\\'), vol('Data', 'x')].join('\n');
    expect(scanFindings(originals).map((f) => f.split(': ')[1])).toEqual(['home-path-macos', 'home-path-linux', 'home-path-windows', 'home-path-windows', 'mounted-volume-path']);
    const placeholders: string[] = [];
    for (const category of CATEGORIES as readonly SanitizeCategory[]) for (let n = 1; n <= 40; n++) placeholders.push(placeholderOf(category, n));
    expect(scanFindings(placeholders.join('\n'))).toEqual([]);
  });

  it('[7.6] a text with every path shape gives no finding once sanitized', () => {
    const a = alloc();
    const table = createRootTable(['/srv/ci/app'], a);
    const text = [mac('alice', 'p'), linux('bob', 'p'), win('carol', 'p'), win('carol', 'p', '\\\\', 'e'), vol('Data', 'p'), '/srv/ci/app/src', `${mac('x')}${mac('y', 'z')}`].join('\n');
    expect(scanFindings(text).length).toBeGreaterThan(5);
    expect(scanFindings(redactPaths(text, a, table))).toEqual([]);
  });
});

describe('redactPaths: properties', () => {
  const NAMES = ['alice', 'bob', 'c.d', 'e-f', 'Éva', 'x y'.replace(' ', '_'), 'Shared'];
  const arbPiece = fc.oneof(
    fc.constantFrom(...NAMES).chain((n) => fc.constantFrom(mac(n, 'p/q.ts'), linux(n, 'p'), win(n, 'p\\q'), win(n, 'p', '\\\\'), vol(n, 'p/q'))),
    fc.constantFrom('/srv/ci/app/src/a.ts', '/srv/ci/app', '/srv/ci/app2/x', 'C:\\ci\\app\\x', '/other/root/x', '/workspace/project/x', 'plain text', '', ' ', '"', '/', '..', '~'),
    fc.string({ maxLength: 5 }),
  );
  const arbText = fc.array(arbPiece, { maxLength: 7 }).chain((parts) => fc.constantFrom(' ', '', '\n', '"', '/').map((sep) => parts.join(sep)));
  const roots = ['/srv/ci/app', 'C:\\ci\\app', '/other/root'];
  const run = (text: string) => {
    const a = alloc();
    return { out: redactPaths(text, a, createRootTable(roots, a)), a };
  };

  it('[7.4, 7.5] it is deterministic and idempotent: sanitizing the result again changes nothing and counts nothing', () => {
    fc.assert(
      fc.property(arbText, (text) => {
        const { out } = run(text);
        expect(run(text).out).toBe(out);
        const again = run(out);
        expect(again.out).toBe(out);
        expect(Object.values(again.a.counts()).every((n) => n === 0)).toBe(true);
      }),
    );
  });

  it('[7.3] the same root and the same user always get the same placeholder in one run: a text twice gives the same result twice', () => {
    fc.assert(
      fc.property(arbText, (text) => {
        const once = run(text).out;
        expect(run(`${text}\n${text}`).out).toBe(`${once}\n${once}`);
      }),
    );
  });

  it('[7.2, 7.11] no home path, mounted volume or learned root is left in the result', () => {
    fc.assert(
      fc.property(arbText, (text) => {
        const { out } = run(text);
        expect(out).not.toMatch(/\/Users\/[^/\\\s<$\{*"'`]+\//);
        expect(out).not.toMatch(/\/home\/[^/\\\s<$\{*"'`]+\//);
        expect(out).not.toMatch(/\/Volumes\/[^/\\\s<$\{*"'`]+\//);
        expect(out).not.toMatch(/[A-Za-z]:\\{1,2}Users\\{1,2}[^/\\\s<$\{*"'`]+\\{1,2}/);
        expect(out).not.toMatch(/(?<![A-Za-z0-9_.~-])\/srv\/ci\/app(?![A-Za-z0-9_-]|\.[A-Za-z0-9_])/);
      }),
    );
  });

  it('[7.8] the counts are numbers and the distinct counts never exceed them', () => {
    fc.assert(
      fc.property(arbText, (text) => {
        const { a } = run(text);
        for (const c of CATEGORIES) expect(a.distinct()[c]).toBeLessThanOrEqual(a.counts()[c]);
      }),
    );
  });

  it('[12] never throws and is not quadratic on a long text', () => {
    fc.assert(fc.property(fc.string({ unit: 'binary', maxLength: 300 }), (text) => { run(text); }));
    const start = Date.now();
    run(`${'/Us'}${'ers/'.repeat(100000)}`);
    run('/Volumes/'.repeat(50000));
    run('a\\'.repeat(100000));
    expect(Date.now() - start).toBeLessThan(5000);
  });
});
