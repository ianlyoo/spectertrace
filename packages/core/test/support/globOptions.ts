// Dialects for tests of the glob engine. Private to tests.
//
// ENGINE SEMANTICS, NOT KIRO. These options exist so that the engine can be tested; they are not what Kiro does.
// What Kiro does is decision P3, and it comes from the Conformance table.

import type { GlobOptions } from '../../src/permissions/glob.js';

// Everything on, dotfiles protected, children implicit: the shape of a typical shell glob.
export const ENGINE: GlobOptions = {
  caseSensitive: true,
  dot: false,
  braces: true,
  classes: true,
  question: true,
  escapes: true,
  implicitChildren: true,
  trailingSlash: 'children',
  unanchored: false,
  dropDotSegments: false,
};

export const withOptions = (over: Partial<GlobOptions>): GlobOptions => ({ ...ENGINE, ...over });

// Matches with no dot rule and no implicit children, so that results depend on the pattern and nothing else.
export const PLAIN: GlobOptions = withOptions({ dot: true, implicitChildren: false });
