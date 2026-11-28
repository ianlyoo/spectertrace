// A complete conformance profile for tests. NOT KIRO.
//
// Every value here is invented so that the evaluator can be tested end to end before the recordings are in. Nothing in
// it says what Kiro does, its rows are fake ids that no table holds, and its version is "synthetic". The real profile
// is DEFAULT_PROFILE, which has every decision pending until the tasks of Part I fill it from the Conformance table.

import type { ConformanceProfile, Filled } from '../../src/permissions/profile.js';
import { ENGINE } from './globOptions.js';

export const SYNTHETIC_VERSION = 'synthetic 0.0';
export const SYNTHETIC_ROWS = ['SYN-001'] as const;

export const filled = <T>(value: T): Filled<T> => ({ value, rows: [...SYNTHETIC_ROWS], versions: [SYNTHETIC_VERSION] });

export const SYNTHETIC_TEST_PROFILE: ConformanceProfile = {
  capabilities: ['fs_read', 'fs_write'],
  noMatch: filled({ fs_read: { inside: 'allow', outside: 'ask' }, fs_write: { inside: 'ask', outside: 'ask' } }),
  scopes: filled(null),
  path: filled({ relativeToRoot: true, dropDotSegments: true, resolveDotDot: true, collapseSeparators: true, stripTrailingSlash: true, tilde: 'unsupported', outsideMatching: 'as-given' }),
  glob: filled(ENGINE),
  tools: filled([]),
  declaredTools: [],
  headlessEvaluate: filled('evaluate'),
  headlessDeny: filled(null),
  layout: filled(null),
  invalidRules: filled(null),
  refusedFile: filled(null),
  unverifiedFeatures: [],
  checkedShapes: [
    { shape: { capability: 'fs_write', effect: 'ask', match: 'absent', exclude: 'absent' }, versions: [SYNTHETIC_VERSION], rows: [...SYNTHETIC_ROWS] },
    { shape: { capability: 'fs_write', effect: 'allow', match: ['globstar'], exclude: 'absent' }, versions: [SYNTHETIC_VERSION], rows: [...SYNTHETIC_ROWS] },
    { shape: { capability: 'fs_write', effect: 'ask', match: ['dotfile'], exclude: 'absent' }, versions: ['synthetic 0.1', SYNTHETIC_VERSION], rows: ['SYN-002', 'SYN-003'] },
  ],
};

export const profileWith = (over: Partial<ConformanceProfile>): ConformanceProfile => ({ ...SYNTHETIC_TEST_PROFILE, ...over });
