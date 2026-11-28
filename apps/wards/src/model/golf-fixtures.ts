// The three Golf fixtures (14.1, 14.7): synthetic ACP streams in apps/wards/fixtures, bundled at build time and read
// through the same function as any file (`sessionOf`, which calls Core's `loadLog`). Each is loaded once, when it is first chosen.
import { sessionOf } from '../load/start';
import pipeline from '../../fixtures/golf-pipeline.jsonl?raw';
import review from '../../fixtures/golf-review.jsonl?raw';
import secrets from '../../fixtures/golf-secrets.jsonl?raw';
import manifest from '../../fixtures/golf-manifest.json';
import type { GolfEntry, GolfFixture } from './golf';

const TEXTS: Readonly<Record<string, string>> = { 'golf-review.jsonl': review, 'golf-pipeline.jsonl': pipeline, 'golf-secrets.jsonl': secrets };

export const GOLF_ENTRIES: readonly GolfEntry[] = manifest.entries;

const loaded = new Map<string, GolfFixture>();

// The fixture with this id, loaded through Core. Throws for an id the manifest does not hold.
export function golfFixture(id: string): GolfFixture {
  const known = loaded.get(id);
  if (known !== undefined) return known;
  const entry = GOLF_ENTRIES.find((e) => e.id === id);
  const text = entry === undefined ? undefined : TEXTS[entry.file];
  if (entry === undefined || text === undefined) throw new Error(`no Golf fixture "${id}"`);
  const fixture: GolfFixture = { entry, events: sessionOf(text, entry.file, 'acp-stream', null).events };
  loaded.set(id, fixture);
  return fixture;
}
