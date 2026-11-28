// Session building (design: "Data flow", "Data Models"). Reads the text with Core's `loadLog`, checks the Events,
// and derives every view once. It has no format detection, adapter choice or fallback code: those are Core's.
// It never throws, and a failure carries a fixed code, never an exception message (8.11).
import { coalesceChunks, createTimeline, loadLog, validateEvents } from '../core';
import type { DisplayItem, Event, LoadFormat, Rejected, RunStatus, SampleMoment, SourcePointer, TimelineState, UnsupportedSchema, Warning } from '../core';
import { buildItems, itemsPartitionEvents } from './items';
import { buildIssues, countIssues, gapInputs } from './issues';
import type { Issue, IssueCounts } from './issues';
import { buildLabelIndex } from './labels';
import type { LabelIndex } from './labels';
import { buildLinks } from './links';
import type { Links } from './links';
import { buildSlots, lastPositionsOf, physicalIndex } from './slots';
import type { Slot } from './slots';

export type Format = LoadFormat;
export type FormatBasis = 'detected' | 'chosen' | 'fallback';
export type Provenance = 'synthetic' | 'sanitized from a real Kiro session';

// Plain data about the sample a session came from (no loader function: the model holds no function).
export interface SampleInfo {
  readonly id: string;
  readonly name: string;
  readonly origin: 'core' | 'fixture';
  readonly provenance: Provenance;
  readonly format: Format;
  readonly fileLabel: string;
  readonly description: string;
  /** What the sample is about (Core's `moment`), or null for a sample that has none. */
  readonly moment: SampleMoment | null;
}

export interface RejectedView {
  readonly source: SourcePointer;
  readonly reason: Rejected['reason'];
  readonly class: Rejected['class'];
  readonly excerpt: string;
  readonly position: number;
}
export interface BlankRun {
  readonly first: number;
  readonly last: number;
  readonly count: number;
}
export interface WarningView {
  readonly source: SourcePointer;
  readonly message: string;
  readonly position: number;
}

export interface SessionModel {
  readonly label: string;
  readonly origin: 'file' | 'sample';
  readonly sample: SampleInfo | null;
  readonly format: Format;
  readonly formatBasis: FormatBasis;
  readonly detected: Format | null;
  readonly text: string;
  readonly events: readonly Event[];
  readonly rejected: readonly RejectedView[];
  readonly blankRuns: readonly BlankRun[];
  readonly warnings: readonly WarningView[];
  readonly runStatus: RunStatus | null;
  readonly runError: string | null;
  readonly unsupportedSchema: UnsupportedSchema | null;
  readonly items: readonly DisplayItem[];
  readonly itemOfEvent: readonly number[];
  readonly firstEventOfItem: readonly number[];
  readonly slots: readonly Slot[];
  readonly issues: readonly Issue[];
  readonly links: Links;
  readonly labels: LabelIndex;
  readonly counts: IssueCounts;
  readonly notes: { readonly noHookRuns: boolean };
}

export type LoadFailure =
  | { readonly stage: 'read'; readonly label: string }
  | { readonly stage: 'build'; readonly label: string; readonly code: string };

export interface BuildInput {
  readonly text: string;
  readonly label: string;
  readonly choice: 'auto' | Format;
  readonly sample: SampleInfo | null;
}

export type BuildResult =
  | { readonly ok: true; readonly session: SessionModel; readonly timeline: TimelineState }
  | { readonly ok: false; readonly failure: LoadFailure };

function fail(label: string, code: string): BuildResult {
  return { ok: false, failure: { stage: 'build', label, code } };
}

export function buildSession(input: BuildInput): BuildResult {
  const { text, label, choice, sample } = input;
  try {
    const loaded = loadLog(text, label, choice === 'auto' ? undefined : choice);

    const violations = validateEvents(loaded.events);
    const firstViolation = violations[0];
    if (firstViolation !== undefined) return fail(label, firstViolation.code);

    const events: readonly Event[] = loaded.events;
    const coalesced = coalesceChunks(events);
    if (!itemsPartitionEvents(coalesced, events)) return fail(label, 'items-not-partition');
    const built = buildItems(events);
    if (!built.ok) return fail(label, 'items-not-partition');
    const { items, itemOfEvent, firstEventOfItem } = built.index;

    const timeline = createTimeline(events);
    const issues = buildIssues(events, loaded.rejected, loaded.warnings);
    const slots = buildSlots(lastPositionsOf(items, events), gapInputs(issues));
    const links = buildLinks(events);

    const rejected: RejectedView[] = loaded.rejected
      .filter((r) => r.class !== 'blank')
      .map((r) => ({ source: r.source, reason: r.reason, class: r.class, excerpt: r.excerpt, position: physicalIndex(r.source) }));
    const blankRuns: BlankRun[] = issues
      .filter((i) => i.type === 'blank-lines')
      .map((i) => ({ first: i.position, last: i.lastPosition, count: i.lineCount }));
    const warnings: WarningView[] = loaded.warnings.map((w: Warning) => ({ source: w.source, message: w.message, position: physicalIndex(w.source) }));

    let runError: string | null = null;
    for (const e of events) {
      if (e.kind === 'turn_boundary' && e.data.boundary === 'run_error') {
        runError = e.data.error;
        break;
      }
    }

    const formatBasis: FormatBasis = choice !== 'auto' ? 'chosen' : loaded.fellBack ? 'fallback' : 'detected';
    const detected: Format | null = choice === 'auto' && !loaded.fellBack ? loaded.format : null;
    const noHookRuns = loaded.format === 'session-jsonl' && !events.some((e) => e.kind === 'hook_run');

    const session: SessionModel = {
      label,
      origin: sample === null ? 'file' : 'sample',
      sample,
      format: loaded.format,
      formatBasis,
      detected,
      text,
      events,
      rejected,
      blankRuns,
      warnings,
      runStatus: loaded.runStatus,
      runError,
      unsupportedSchema: loaded.unsupportedSchema,
      items,
      itemOfEvent,
      firstEventOfItem,
      slots,
      issues,
      links,
      labels: buildLabelIndex(events),
      counts: countIssues(events, issues),
      notes: { noHookRuns },
    };
    return { ok: true, session, timeline };
  } catch {
    // The exception's message can quote file content, so only a fixed code is kept.
    return fail(label, 'adapter-threw');
  }
}
