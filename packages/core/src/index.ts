// Public entry of @spectertrace/core: the single export surface (design 3.2). Anything not exported here is private.

export type { JsonObject, JsonValue } from './contract/json.js';
export type { SourcePointer } from './contract/source.js';
export type { Time } from './contract/time.js';
export type {
  Actor,
  Decider,
  DeciderBasis,
  Event,
  EventBase,
  EventKind,
  HookRunData,
  HookRunEvent,
  MessageData,
  MessageEvent,
  Origin,
  PermissionDecision,
  PermissionOption,
  PermissionOutcomeData,
  PermissionOutcomeEvent,
  PermissionRequestData,
  PermissionRequestEvent,
  PermissionTrigger,
  PromptData,
  PromptEvent,
  ToolCallData,
  ToolCallUpdate,
  ToolCallEvent,
  ToolNameSource,
  ToolRef,
  ToolResultData,
  ToolResultEvent,
  TurnBoundaryData,
  TurnBoundaryEvent,
  UnrecognizedData,
  UnrecognizedEvent,
  UsageData,
  UsageEvent,
} from './contract/event.js';
export { validateEvents } from './contract/validate.js';
export type { Violation, ViolationCode } from './contract/validate.js';

export type { AcpParseResult, ParseResult, Rejected, RunStatus, UnsupportedSchema, Warning } from './adapters/lines.js';

export { parseSessionJsonl } from './adapters/session-jsonl.js';
export { parseApprovalLog } from './adapters/approval-log.js';
export { parseAcpStream } from './adapters/acp-stream.js';
export { detectFormat, lineAt } from './adapters/source.js';
export type { Format } from './adapters/source.js';
export { loadLog } from './adapters/load.js';
export type { LoadedLog, LoadFormat } from './adapters/load.js';
export { bundledSamples, loadSampleText } from './samples/index.js';          // 10.12 to 10.17 (section 5.8)
export type { BundledSample, SampleMoment } from './samples/index.js';

export { createTimeline, reduceTimeline } from './reducer/timeline.js';
export type { TimelineAction, TimelineState } from './reducer/timeline.js';
export type { TrailEntry } from './reducer/trail.js';
export { coalesceChunks } from './reducer/chunks.js';
export type { DisplayItem } from './reducer/chunks.js';

export { ruleKey, sameRuleSet } from './permissions/rules.js';
export type { Effect, FileRefusal, InvalidRule, Mode, Rule, RuleRef, RuleSet, UnmodelledItem, UnmodelledKind } from './permissions/rules.js';

export { MAX_PERMISSIONS_TEXT, formatRules, parsePermissions } from './permissions/parse.js';
export type { ParseError, ParseErrorCode, PermissionsParse } from './permissions/parse.js';

export { evaluate, refusalReason } from './permissions/evaluate.js';
export type { CannotAssessCode, Request, RequestOrigin, Verdict, VerdictEffect } from './permissions/evaluate.js';
export { conformanceInfo, lookupCheckedShape } from './permissions/default.js';
export type { ConformanceInfo, DecisionId, PendingDecision, ShapeLookup } from './permissions/profile.js';
export type { PatternFeature, RuleShape } from './permissions/shape.js';

export { diverge } from './diverge/diverge.js';
export type { DivergeInput, DivergenceResult, DivergenceRow } from './diverge/diverge.js';

export { compareRun } from './compare/report.js';                              // 14.2 (design 16.1)
export type { CompareInput, CompareReport, CompareRow, CompareSummary, PointReason } from './compare/report.js';
export { requestWords, verdictWords } from './compare/words.js';              // 14.3

export { sanitize } from './sanitize/sanitize.js';
export type { SanitizeCategory, SanitizeOptions, SanitizeReport, SanitizeResult } from './sanitize/sanitize.js';
