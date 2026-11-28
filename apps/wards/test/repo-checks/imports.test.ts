import { describe, expect, it } from 'vitest';
import { checkImports, findImports } from './imports';
import { CODE_EXTENSIONS, listFiles, readText } from './tree';

const check = (file: string, source: string): string[] => checkImports(file, findImports(source));

describe('[11.4] import boundary', () => {
  it('finds static, re-export, side-effect, dynamic and require imports', () => {
    const source = [
      "import a from 'one';",
      "import { b } from \"two\";",
      "import type { C } from 'three';",
      "export { d } from 'four';",
      "export * from 'five';",
      "import 'six';",
      "const x = await import('seven');",
      "const y = require('eight');",
      "import {\n  e,\n  f,\n} from 'nine';",
    ].join('\n');
    expect(findImports(source).sort()).toEqual(['eight', 'five', 'four', 'nine', 'one', 'seven', 'six', 'three', 'two']);
  });

  it('[11.4] defective snippets fail', () => {
    expect(check('src/a.ts', "import x from '../../../packages/core/src/index';")).not.toEqual([]);
    expect(check('src/a.ts', "import x from '@spectertrace/core/src/index';")).not.toEqual([]);
    expect(check('src/a.ts', "import x from 'core/src/index';")).not.toEqual([]);
    expect(check('src/a.ts', "import x from '../../autopsy/src/a';")).not.toEqual([]);
    expect(check('src/a.ts', "const m = await import('@spectertrace/autopsy');")).not.toEqual([]);
    expect(check('src/a.ts', "import x from 'lodash';")).not.toEqual([]);
    expect(check('src/a.ts', "import x from '@spectertrace/core';")).not.toEqual([]);
    expect(check('src/a.ts', "import x from '../../outside';")).not.toEqual([]);
    expect(check('src/a.ts', "const m = require('yaml');")).not.toEqual([]);
    expect(check('e2e/a.spec.ts', "import x from 'preact';")).not.toEqual([]);
    expect(check('test/a.test.ts', "import x from '../../autopsy/a';")).not.toEqual([]);
  });

  it('[11.4] valid snippets pass', () => {
    expect(check('src/core.ts', "export { parsePermissions } from '@spectertrace/core';")).toEqual([]);
    expect(check('src/a.tsx', "import { useState } from 'preact/hooks';\nimport { h } from 'preact';\nimport { x } from './b';\nimport { y } from '../core';")).toEqual([]);
    expect(check('test/a.test.ts', "import { parsePermissions } from '@spectertrace/core';\nimport { it } from 'vitest';\nimport { z } from '../src/a';")).toEqual([]);
    expect(check('e2e/a.spec.ts', "import { test } from '@playwright/test';\nimport { createServer } from 'node:http';")).toEqual([]);
  });

  it('[11.4, 12.6] the real tree passes (src, e2e and tests outside repo-checks)', () => {
    const files = [...listFiles('src', CODE_EXTENSIONS), ...listFiles('e2e', CODE_EXTENSIONS), ...listFiles('test', CODE_EXTENSIONS).filter((f) => !f.startsWith('test/repo-checks/'))];
    expect(files.length).toBeGreaterThan(0);
    const problems = files.flatMap((f) => check(f, readText(f)));
    expect(problems).toEqual([]);
  });
});
