// ACP stream adapter (design 5.4): the stream-json that `kiro-cli chat --no-interactive --output-format stream-json`
// prints. It reads the run envelope (`runStarted`, `runFinished`, `runError`), tracks how the run ended, refuses
// runs whose payload schema is not `acp`, and maps each `sessionUpdate` record. A `sessionUpdate` the adapter does
// not map becomes an `unrecognized` Event, so nothing is dropped. Permission requests, outcomes and the tool calls
// they gate are linked by the same pass as the session file (design 5.5).

import type { Event } from '../contract/event.js';
import type { JsonObject, JsonValue } from '../contract/json.js';
import { foldToolCalls } from './fold.js';
import { link } from './link.js';
import { readLines } from './lines.js';
import { acpUpdateFrontEnd } from './normalize.js';
import type { AcpParseResult, ParsedLine, Rejected, RunStatus, UnsupportedSchema, Warning } from './lines.js';
import { ACP_MAPPERS, mapRecord, unrecognizedBody } from './map.js';
import type { EventBody, MapResult } from './map.js';

function own(object: JsonObject, key: string): JsonValue | undefined {
  return Object.hasOwn(object, key) ? object[key] : undefined;
}

function asObject(value: JsonValue | undefined): JsonObject | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : null;
}

const FOUND_LENGTH = 100;

// How a payloadSchema value is reported in `unsupportedSchema.found`.
function describeSchema(value: JsonValue | undefined): string | null {
  if (value === undefined) return null;
  if (typeof value === 'string') return value;
  return JSON.stringify(value).slice(0, FOUND_LENGTH);
}

// Maps lines to Events, without linking. Internal. Events are in stream order with orders 0..n-1, one Event per
// accepted record.
//
// A run is the records from one `runStarted` to the next `runFinished` or `runError`. A `runStarted` whose
// `payloadSchema` is not `acp` makes its whole run unsupported: every record of that run is rejected as
// `unsupported-schema` and gives no Event (3.3). A later `runStarted` starts a new run and is judged on its own.
// `runStatus` follows the supported runs only.
export function mapAcpLines(text: string, label: string): AcpParseResult {
  const read = readLines(text, label, { unit: 'stream-index', diagnostics: true });
  const events: Event[] = [];
  const warnings: Warning[] = [];
  const rejected: Rejected[] = [...read.rejected];
  let runStatus: RunStatus = 'incomplete';
  let unsupportedSchema: UnsupportedSchema | null = null;
  let inUnsupportedRun = false;

  const reject = (line: ParsedLine, reason: Rejected['reason'], rejectClass: Rejected['class']): void => {
    rejected.push({ source: line.source, reason, class: rejectClass, excerpt: line.excerpt });
  };
  const emit = (line: ParsedLine, mapped: Pick<MapResult, 'body' | 'time' | 'warnings'>): void => {
    for (const w of mapped.warnings) warnings.push({ source: line.source, code: w.code, message: w.message });
    events.push({
      order: events.length,
      time: mapped.time,
      source: line.source,
      origin: 'acp-stream',
      raw: line.record,
      ...mapped.body,
    });
  };
  const unrecognized = (line: ParsedLine, recordType: string): void => {
    const body: EventBody = unrecognizedBody(recordType);
    emit(line, { body, time: { known: false }, warnings: [] });
  };
  const runRecord = (line: ParsedLine, recordType: 'run_start' | 'run_end' | 'run_error', data: JsonObject): void => {
    emit(line, mapRecord({ recordType, fields: data, timestamp: null, partial: false, toolNameSource: null, origin: 'acp-stream', phase: 'start' }, ACP_MAPPERS));
  };

  for (const line of read.parsed) {
    const record = line.record;
    const type = own(record, 'type');
    if (typeof type !== 'string') {
      reject(line, 'bad-envelope', 'malformed');
      continue;
    }
    const data = asObject(own(record, 'data')) ?? {};

    if (type === 'runStarted') {
      const schema = own(data, 'payloadSchema');
      if (schema === 'acp') {
        inUnsupportedRun = false;
        runStatus = 'incomplete';
        runRecord(line, 'run_start', data);
      } else {
        inUnsupportedRun = true;
        unsupportedSchema ??= { found: describeSchema(schema), source: line.source };
        reject(line, 'unsupported-schema', 'unsupported');
      }
      continue;
    }

    if (inUnsupportedRun) {
      reject(line, 'unsupported-schema', 'unsupported');
      if (type === 'runFinished' || type === 'runError') inUnsupportedRun = false;
      continue;
    }

    if (type === 'runFinished') {
      runStatus = 'finished';
      runRecord(line, 'run_end', data);
    } else if (type === 'runError') {
      runStatus = 'error';
      runRecord(line, 'run_error', data);
    } else if (type === 'sessionUpdate') {
      const front = acpUpdateFrontEnd(data);
      if ('unrecognized' in front) unrecognized(line, front.unrecognized);
      else emit(line, mapRecord(front, ACP_MAPPERS));
    } else {
      unrecognized(line, type);
    }
  }

  rejected.sort((a, b) => a.source.position - b.source.position);
  return { events, rejected, warnings, recordsRead: read.recordsRead, runStatus, unsupportedSchema };
}

// Reads the text of the stream-json that `kiro-cli chat --no-interactive --output-format stream-json` prints. Never
// throws, whatever the text is (3.12). The result has the fields of `parseSessionJsonl` and two more:
//  - `runStatus`: `finished`, `error` or `incomplete` (3.1, 3.8);
//  - `unsupportedSchema`: the first run whose payload schema is not `acp`, or null (3.3).
// Every outcome has the decider `unknown`: the stream has no field that shows who answered (3.11).
// `label` names the stream in every source pointer.
export function parseAcpStream(text: string, label: string): AcpParseResult {
  const mapped = mapAcpLines(text, label);
  const linked = link(foldToolCalls(mapped.events));
  const warnings = [...mapped.warnings, ...linked.warnings].sort((a, b) => a.source.position - b.source.position);
  return { ...mapped, events: linked.events, warnings };
}
