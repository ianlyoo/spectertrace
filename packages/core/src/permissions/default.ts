// The profile of this build and its public view (5.21, 5.22, 10.9). The profile is the one that the Conformance rows settle
// (recorded.ts). Kept apart from profile.ts so that the recorded values can be built from the pending profile without a cycle.

import { infoOf, lookupShapeWith } from './profile.js';
import type { ConformanceInfo, ConformanceProfile, ShapeLookup } from './profile.js';
import { RECORDED_PROFILE } from './recorded.js';
import type { ShapeInput } from './shape.js';

export const DEFAULT_PROFILE: ConformanceProfile = RECORDED_PROFILE;

// Read-only information about the profile of this build: which Kiro versions its behaviour comes from, how many
// shapes it checks, and which decisions are still pending. A new object on every call.
export function conformanceInfo(): ConformanceInfo {
  return infoOf(DEFAULT_PROFILE);
}

// Whether the shape of a valid Rule is one that Kiro was seen to treat as the profile records, and if so which Kiro
// versions and which Conformance rows say so. It looks at the shape only. It never throws.
export function lookupCheckedShape(rule: ShapeInput): ShapeLookup {
  return lookupShapeWith(DEFAULT_PROFILE, rule);
}
