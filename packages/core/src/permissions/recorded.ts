// The conformance profile that the recordings settle (design 8.1, 8.6.2). Each field is filled by the task that reads its
// rows; a field that no row settles stays PENDING. Task 40 makes this the profile of the public evaluator.
//
// Hand-written from the rows of `conformance/table.json`. A test checks that every filled field cites rows that exist and
// names exactly their Kiro versions (`citationProblems`), and the replay harness runs every row through the code.

import { DEFAULT_PROFILE } from './profile.js';
import type { ConformanceProfile } from './profile.js';

const CLI = ['kiro-cli 3.5.0'] as const;

export const RECORDED_PROFILE: ConformanceProfile = {
  ...DEFAULT_PROFILE,
  // P7: a top-level mapping; an unknown top-level key, anchors and aliases and policies: are accepted; a bare list and an
  // unquoted `*` pattern are refused. The YAML version is not recorded.
  layout: { value: null, rows: ['CT-FILE-008', 'CT-FILE-010', 'CT-FILE-011', 'CT-FILE-012', 'CT-FILE-013', 'CT-FILE-014', 'CT-FILE-015'], versions: CLI },
};
