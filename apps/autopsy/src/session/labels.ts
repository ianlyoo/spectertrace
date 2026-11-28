// Short labels for markers, trail rows and the drawer heading (design: "Visual system", "Short labels"). Pure and total:
// no function here throws, returns an empty string, or reads anything but its arguments.
import type { Event, JsonObject, ToolRef } from '../core';

const MAX_WORD = 10;
const MAX_TARGET = 24;
const MAX_HOOK = 18;

/** What the log says about one tool call, gathered from every Event of that call. */
export interface ToolInfo {
  readonly name: string | null;
  readonly kind: string | null;
  readonly target: string | null;
  /** True when `target` is a file path, so only its base name is shown. */
  readonly isPath: boolean;
}

export interface LabelIndex {
  readonly tools: ReadonlyMap<string, ToolInfo>;
  /** Event order of a turn start (or run start) to its 1-based number. */
  readonly turnOf: ReadonlyMap<number, number>;
}

const PATH_KEYS = ['path', 'file_path', 'filePath', 'file', 'filename', 'directory', 'dir'] as const;
const TEXT_KEYS = ['command', 'cmd', 'pattern', 'query', 'url'] as const;

const clean = (text: string): string => text.replace(/\s+/g, ' ').trim();

export function truncate(text: string, max: number): string {
  const chars = Array.from(text);
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join('')}\u2026`;
}

/** The text after the last `/` or `\`, ignoring trailing separators. `''` when there is none. */
export function baseName(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '');
  const cut = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  return cut < 0 ? trimmed : trimmed.slice(cut + 1);
}

/** The first string argument that names what the tool works on. */
export function targetOf(args: JsonObject | null): { text: string; isPath: boolean } | null {
  if (args === null || typeof args !== 'object') return null;
  for (const key of PATH_KEYS) {
    const v = args[key];
    if (typeof v === 'string' && clean(v) !== '') return { text: clean(v), isPath: true };
  }
  for (const key of TEXT_KEYS) {
    const v = args[key];
    if (typeof v === 'string' && clean(v) !== '') return { text: clean(v), isPath: false };
  }
  return null;
}

const ACP_KIND_WORD: Readonly<Record<string, string>> = {
  read: 'read',
  edit: 'write',
  delete: 'delete',
  move: 'move',
  search: 'search',
  execute: 'run',
  fetch: 'fetch',
  think: 'think',
};

const NAME_WORDS: readonly (readonly [RegExp, string])[] = [
  [/read|view|cat\b|open/i, 'read'],
  [/write|replace|edit|create|append|insert|patch|save/i, 'write'],
  [/shell|bash|command|exec|run\b|terminal/i, 'run'],
  [/delete|remove/i, 'delete'],
  [/grep|search|find|glob/i, 'search'],
  [/list|ls\b|dir/i, 'list'],
  [/fetch|http|web/i, 'fetch'],
];

/** One lower-case word for what a tool does: from the ACP kind when there is one, else from the tool name. */
export function toolWord(name: string | null, kind: string | null = null): string {
  if (kind !== null) {
    const w = ACP_KIND_WORD[kind.toLowerCase()];
    if (w !== undefined) return w;
  }
  if (name === null) return 'tool';
  for (const [re, word] of NAME_WORDS) if (re.test(name)) return word;
  const first = clean(name).split(/[\s_\-.:]+/)[0] ?? '';
  return first === '' ? 'tool' : truncate(first.toLowerCase(), MAX_WORD);
}

function toolRefName(tool: ToolRef | null | undefined): string | null {
  return tool !== null && tool !== undefined && typeof tool.name === 'string' && tool.name !== '' ? tool.name : null;
}

interface Draft {
  name: string | null;
  kind: string | null;
  target: string | null;
  isPath: boolean;
}

/** Gathers name, kind and target for each tool call id. A tool call's own name beats a request's, which beats a result's. */
export function buildLabelIndex(events: readonly Event[]): LabelIndex {
  const drafts = new Map<string, Draft>();
  const rank = new Map<string, number>();
  const turnOf = new Map<number, number>();
  let turns = 0;
  for (const e of events) {
    if (e.kind === 'turn_boundary') {
      if (e.data.boundary === 'turn_start' || e.data.boundary === 'run_start') turnOf.set(e.order, ++turns);
      continue;
    }
    if (e.kind !== 'tool_call' && e.kind !== 'tool_result' && e.kind !== 'permission_request') continue;
    const d = e.data;
    const id = d.toolCallId;
    if (typeof id !== 'string' || id === '') continue;
    const draft = drafts.get(id) ?? { name: null, kind: null, target: null, isPath: false };
    drafts.set(id, draft);
    const name = toolRefName(d.tool);
    const r = e.kind === 'tool_call' ? 3 : e.kind === 'permission_request' ? 2 : 1;
    if (name !== null && (draft.name === null || r > (rank.get(id) ?? 0))) {
      draft.name = name;
      rank.set(id, r);
    }
    if (e.kind === 'tool_call' && typeof e.data.toolKind === 'string' && draft.kind === null) draft.kind = e.data.toolKind;
    if (draft.target === null) {
      const t = targetOf(d.args);
      if (t !== null) {
        draft.target = t.text;
        draft.isPath = t.isPath;
      } else if (e.kind === 'permission_request' && e.data.trigger !== null && typeof e.data.trigger.resource === 'string' && clean(e.data.trigger.resource) !== '') {
        draft.target = clean(e.data.trigger.resource);
        draft.isPath = /[\\/]/.test(draft.target);
      }
    }
  }
  return { tools: drafts, turnOf };
}

const NO_TOOL: ToolInfo = { name: null, kind: null, target: null, isPath: false };

function toolOf(index: LabelIndex, id: string | null, own: ToolRef | null | undefined, args: JsonObject | null): ToolInfo {
  const found = id !== null && typeof id === 'string' ? index.tools.get(id) : undefined;
  const base = found ?? NO_TOOL;
  const t = targetOf(args);
  return {
    name: base.name ?? toolRefName(own),
    kind: base.kind,
    target: base.target ?? (t === null ? null : t.text),
    isPath: base.target !== null ? base.isPath : t !== null && t.isPath,
  };
}

function targetText(info: ToolInfo): string {
  if (info.target === null) return '';
  const shown = info.isPath ? baseName(info.target) || info.target : info.target;
  return truncate(shown, MAX_TARGET);
}

function doing(info: ToolInfo): string {
  const word = toolWord(info.name, info.kind);
  const target = targetText(info);
  return target === '' ? word : `${word} ${target}`;
}

const DECISION_WORD: Readonly<Record<string, string>> = {
  accept: 'accepted',
  reject: 'rejected',
  answered: 'answered',
  cancelled: 'nobody answered',
  unknown: 'unknown',
};

/** The short label of an Event. Never empty, never throws. */
export function shortLabel(event: Event, index: LabelIndex): string {
  try {
    switch (event.kind) {
      case 'prompt':
        return 'prompt';
      case 'message':
        return event.data.channel === 'reasoning' ? 'think' : 'say';
      case 'usage':
        return 'usage';
      case 'tool_call':
        return doing(toolOf(index, event.data.toolCallId, event.data.tool, event.data.args));
      case 'tool_result': {
        const info = toolOf(index, event.data.toolCallId, event.data.tool, event.data.args);
        const word = toolWord(info.name, info.kind);
        const ok = event.data.success;
        return ok === null ? `${word} result` : `${word} ${ok ? 'ok' : 'failed'}`;
      }
      case 'permission_request': {
        const d = event.data;
        const info = toolOf(index, d.toolCallId, d.tool, d.args);
        if (info.name === null && info.target === null) {
          const q = typeof d.question === 'string' ? clean(d.question) : '';
          return q === '' ? 'asks: permission' : `asks: ${truncate(q, MAX_TARGET)}`;
        }
        return `asks: ${doing(info)}`;
      }
      case 'permission_outcome':
        return DECISION_WORD[event.data.decision] ?? 'unknown';
      case 'hook_run': {
        const full = typeof event.data.hookName === 'string' ? clean(event.data.hookName) : '';
        // The part before the first colon names the hook's topic; the Drawer has the whole name.
        const colon = full.indexOf(':');
        const n = colon > 0 && clean(full.slice(0, colon)) !== '' ? clean(full.slice(0, colon)) : full;
        return n === '' ? 'hook' : truncate(n, MAX_HOOK);
      }
      case 'turn_boundary': {
        const b = event.data.boundary;
        const n = index.turnOf.get(event.order);
        if (b === 'turn_start' || b === 'run_start') return n === undefined ? 'turn' : `turn ${n}`;
        if (b === 'run_error') return 'run error';
        if (b === 'session_start') return 'session';
        return 'end';
      }
      case 'unrecognized': {
        const t = typeof event.data.recordType === 'string' ? clean(event.data.recordType) : '';
        return t === '' ? 'unrecognized' : truncate(t, MAX_TARGET);
      }
      default:
        return 'event';
    }
  } catch {
    return 'event';
  }
}
