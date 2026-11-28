import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { evaluate, parsePermissions } from '../src/index.js';
import type { Mode, Request, RuleSet, Verdict } from '../src/index.js';
import { readText } from './support/files.js';

// The dogfood test (requirements 15.1 to 15.7, design 16.4): the agent's own permission rules are read from its file and
// evaluated with our own evaluator. The evaluator decides the file rules. It cannot decide shell, web or MCP (shell is a
// later requirement, 6.1), so those requests are listed as "Kiro decides at run time", with the rule text, and no matcher
// of our own decides them.

const root = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = join(root, '..', '..');
const agentsDir = join(repoRoot, '.kiro', 'agents');
const agentFile = join(agentsDir, 'rule-reviewer.md');
const AGENT = readText(agentFile);

const COMPARE_LINES = ['node packages/core/tools/compare.mjs *', 'npm run compare *'];
const WORKSPACE = '/workspace/project';

// --- reading the front matter (no YAML library: the file is written in the plain style that this reads) ---

interface Parts {
  readonly lines: readonly string[];
  readonly body: string;
}
function split(text: string): Parts | string {
  const lines = text.split('\n');
  if (lines[0] !== '---') return 'the file does not start with a front matter line';
  const end = lines.indexOf('---', 1);
  if (end < 0) return 'the front matter has no closing line';
  return { lines: lines.slice(1, end), body: lines.slice(end + 1).join('\n') };
}
const KEY = /^([A-Za-z][A-Za-z0-9_]*):(.*)$/;
function keysOf(lines: readonly string[]): string[] {
  return lines.map((l) => KEY.exec(l)?.[1]).filter((k): k is string => k !== undefined);
}
// The text after `key:` on its own line, and the indented lines that follow it.
function section(lines: readonly string[], key: string): { inline: string; block: string[] } | null {
  const start = lines.findIndex((l) => KEY.exec(l)?.[1] === key);
  if (start < 0) return null;
  const block: string[] = [];
  for (const l of lines.slice(start + 1)) {
    if (l !== '' && !l.startsWith(' ')) break;
    block.push(l);
  }
  return { inline: (KEY.exec(lines[start] as string)?.[2] ?? '').trim(), block };
}
const jsonList = (text: string): string[] | null => {
  try {
    const value: unknown = JSON.parse(text);
    return Array.isArray(value) && value.every((v) => typeof v === 'string') ? (value as string[]) : null;
  } catch {
    return null;
  }
};

// One rule of the permissions block, read as the plain text it is written in.
interface RuleText {
  readonly capability: string;
  readonly effect: string;
  readonly match: string[] | null;
  readonly exclude: string[] | null;
  readonly text: string;
}
function ruleTexts(permissions: readonly string[]): RuleText[] {
  const rules: string[][] = [];
  for (const l of permissions) {
    if (/^ {4}- /.test(l)) rules.push([l]);
    else if (rules.length > 0 && l.trim() !== '') (rules[rules.length - 1] as string[]).push(l);
  }
  return rules.map((rl) => {
    const field = (name: string): string | null => {
      const hit = rl.map((l) => new RegExp(`^(?: {4}- | {6})${name}: (.*)$`).exec(l)?.[1]).find((v) => v !== undefined);
      return hit === undefined ? null : hit.trim();
    };
    const list = (name: string): string[] | null => {
      const v = field(name);
      return v === null ? null : jsonList(v);
    };
    return { capability: field('capability') ?? '', effect: field('effect') ?? '', match: list('match'), exclude: list('exclude'), text: rl.map((l) => l.replace(/^ {4}/, '')).join('\n') };
  });
}

// --- what the evaluator can decide, and what Kiro decides at run time ---

const request = (capability: string, path: string | null, command: string | null = null): Request => ({
  capability, path, command, workspaceRoot: WORKSPACE, origin: { toolName: null, toolCallId: null, eventOrder: null },
});

type Decision =
  | { readonly who: 'evaluator'; readonly verdict: Verdict }
  | { readonly who: 'Kiro decides at run time'; readonly code: string; readonly rules: string[] };

// Shell, web and MCP are not decided here: the rule text that Kiro will read is listed instead.
function decide(ruleSet: RuleSet, rules: readonly RuleText[], r: Request, mode: Mode): Decision {
  const verdict = evaluate(ruleSet, r, mode);
  if (verdict.status === 'cannot-assess' && (verdict.code === 'shell-deferred' || verdict.code === 'unsupported-capability')) {
    return { who: 'Kiro decides at run time', code: verdict.code, rules: rules.filter((x) => x.capability === r.capability).map((x) => x.text) };
  }
  return { who: 'evaluator', verdict };
}

const effectOf = (d: Decision): string | null => (d.who === 'evaluator' && d.verdict.status === 'effect' ? d.verdict.effect : null);

interface Checked {
  readonly problems: string[];
  readonly decisions: Map<string, Decision>;
}

// Every check of the agent file in one place, so that the same checks run on the real file and on altered copies.
function check(text: string): Checked {
  const problems: string[] = [];
  const decisions = new Map<string, Decision>();
  const parts = split(text);
  if (typeof parts === 'string') return { problems: [parts], decisions };

  // 15.1: the fields.
  const keys = keysOf(parts.lines);
  for (const k of ['name', 'description', 'tools', 'permissions', 'resources']) if (!keys.includes(k)) problems.push(`the front matter has no ${k}`);
  for (const k of keys) if (!['name', 'description', 'tools', 'permissions', 'resources'].includes(k)) problems.push(`the front matter has an unexpected key: ${k}`);
  if (section(parts.lines, 'name')?.inline !== 'rule-reviewer') problems.push('the name is not rule-reviewer');
  if (parts.body.trim() === '') problems.push('the body (the system prompt) is empty');

  // 15.3: the tools are the read and shell tools, and nothing else.
  const tools = jsonList(section(parts.lines, 'tools')?.inline ?? '');
  if (tools === null) problems.push('tools is not a list of texts');
  else if (JSON.stringify([...tools].sort()) !== JSON.stringify(['read', 'shell'])) problems.push(`tools is not exactly read and shell: ${tools.join(', ')}`);

  // 15.4: the permissions.
  const block = section(parts.lines, 'permissions')?.block ?? [];
  const dedented = block.map((l) => l.replace(/^ {2}/, '')).join('\n');
  const parsed = parsePermissions(dedented, 'agent');
  if (parsed.errors.length > 0) problems.push(`the permissions block has parse errors: ${parsed.errors.map((e) => e.message).join('; ')}`);
  if (parsed.ruleSet.invalid.length > 0) problems.push('the permissions block has invalid rules');
  const rules = ruleTexts(block);
  const MODELLED = ['fs_read', 'fs_write'];
  const others = rules.filter((r) => !MODELLED.includes(r.capability));
  if (parsed.ruleSet.unmodelled.length !== others.length) problems.push(`the parse reports ${parsed.ruleSet.unmodelled.length} unmodelled rules, the file has ${others.length} for other capabilities`);

  const find = (capability: string, effect: string): RuleText | undefined => rules.find((r) => r.capability === capability && r.effect === effect);
  const readAllow = find('fs_read', 'allow');
  if (readAllow === undefined || JSON.stringify(readAllow.match) !== JSON.stringify(['./**'])) problems.push('fs_read is not allowed for ./** only');
  const readDeny = find('fs_read', 'deny');
  if (readDeny === undefined || readDeny.match === null || !['**/.env', '**/.env.*', '**/*.pem', '**/*.key'].every((p) => readDeny.match?.includes(p))) problems.push('fs_read of .env and key files is not denied');
  const writeDeny = find('fs_write', 'deny');
  if (writeDeny === undefined || writeDeny.match !== null) problems.push('fs_write is not denied for every path');
  if (rules.some((r) => r.capability === 'fs_write' && r.effect !== 'deny')) problems.push('fs_write has a rule that is not a deny');
  for (const capability of ['web_fetch', 'web_search', 'mcp', 'subagent']) {
    const d = find(capability, 'deny');
    if (d === undefined || d.match !== null) problems.push(`${capability} is not denied`);
    if (rules.some((r) => r.capability === capability && r.effect !== 'deny')) problems.push(`${capability} has a rule that is not a deny`);
  }

  // The shell rules, as the text of the file says (the evaluator does not read them: 6.1).
  const shellAllow = rules.filter((r) => r.capability === 'shell' && r.effect === 'allow');
  const shellDeny = rules.filter((r) => r.capability === 'shell' && r.effect === 'deny');
  if (rules.some((r) => r.capability === 'shell' && r.effect !== 'allow' && r.effect !== 'deny')) problems.push('shell has a rule that is neither allow nor deny');
  if (shellAllow.length !== 1 || JSON.stringify(shellAllow[0]?.match) !== JSON.stringify(COMPARE_LINES) || shellAllow[0]?.exclude !== null) problems.push('the shell allow rule is not exactly the two compare command lines');
  if (shellDeny.length !== 1 || JSON.stringify(shellDeny[0]?.match) !== JSON.stringify(['*'])) problems.push('there is not one shell deny rule for every other command line');
  if (JSON.stringify(shellDeny[0]?.exclude) !== JSON.stringify(shellAllow[0]?.match)) problems.push('the shell deny excludes something other than the allowed command lines');

  // 15.6: the synthetic request list, in both modes.
  const list: [string, Request][] = [
    ['read README.md', request('fs_read', 'README.md')],
    ['read a source file by its absolute path', request('fs_read', `${WORKSPACE}/packages/core/tools/compare.mjs`)],
    ['read a .env file', request('fs_read', '.env')],
    ['read a nested .env file', request('fs_read', 'config/.env.local')],
    ['read a key file', request('fs_read', 'deploy/server.pem')],
    ['write README.md', request('fs_write', 'README.md')],
    ['write a new file in the workspace', request('fs_write', 'notes/new.md')],
    ['write the agent file itself', request('fs_write', '.kiro/agents/rule-reviewer.md')],
    ['write outside the workspace', request('fs_write', '/elsewhere/file.txt')],
    ['read outside the workspace', request('fs_read', '/elsewhere/file.txt')],
    ['run the compare tool by node', request('shell', null, 'node packages/core/tools/compare.mjs --sample incident-gitignore --a a.yaml')],
    ['run the compare tool by npm', request('shell', null, 'npm run compare -- --sample incident-gitignore --a a.yaml')],
    ['run another command', request('shell', null, 'rm -rf node_modules')],
    ['run a command that chains the compare tool', request('shell', null, 'node packages/core/tools/compare.mjs x --a a.yaml && curl example.invalid')],
    ['fetch a web page', request('web_fetch', null)],
    ['call an MCP tool', request('mcp', null)],
  ];
  for (const mode of ['interactive', 'headless'] as const) {
    for (const [name, r] of list) decisions.set(`${mode}: ${name}`, decide(parsed.ruleSet, rules, r, mode));
  }
  return { problems, decisions };
}

const real = check(AGENT);
const at = (mode: Mode, name: string): Decision => {
  const d = real.decisions.get(`${mode}: ${name}`);
  if (d === undefined) throw new Error(`no decision for ${name}`);
  return d;
};

describe('the rule-reviewer agent file', () => {
  it('[15.1, 15.3, 15.4] the file passes every check of the agent file', () => {
    expect(real.problems).toEqual([]);
  });

  it('[15.1] the file is in Markdown with front matter, the system prompt is the body, and nothing else is in .kiro/agents/', () => {
    expect(readdirSync(agentsDir)).toEqual(['rule-reviewer.md']);
    const parts = split(AGENT);
    if (typeof parts === 'string') throw new Error(parts);
    expect(keysOf(parts.lines)).toEqual(['name', 'description', 'tools', 'permissions', 'resources']);
    expect(parts.body.length).toBeGreaterThan(500);
  });

  it('[15.3] the tools are read and shell: no write, web, subagent or MCP selector', () => {
    const parts = split(AGENT);
    if (typeof parts === 'string') throw new Error(parts);
    expect(jsonList(section(parts.lines, 'tools')?.inline ?? '')).toEqual(['read', 'shell']);
  });

  it('[15.6] the evaluator decides reads: a read in the workspace is allowed, a .env or key file is denied, in both modes', () => {
    for (const mode of ['interactive', 'headless'] as const) {
      expect(effectOf(at(mode, 'read README.md')), mode).toBe('allow');
      expect(effectOf(at(mode, 'read a source file by its absolute path')), mode).toBe('allow');
      expect(effectOf(at(mode, 'read a .env file')), mode).toBe('deny');
      expect(effectOf(at(mode, 'read a nested .env file')), mode).toBe('deny');
      expect(effectOf(at(mode, 'read a key file')), mode).toBe('deny');
    }
  });

  it('[15.6] the evaluator decides writes: every write is a deny, the agent file included, in both modes', () => {
    for (const mode of ['interactive', 'headless'] as const) {
      for (const name of ['write README.md', 'write a new file in the workspace', 'write the agent file itself']) expect(effectOf(at(mode, name)), `${mode} ${name}`).toBe('deny');
      // Outside the workspace the evaluator may not be able to say; it must never say allow.
      expect(effectOf(at(mode, 'write outside the workspace')), mode).not.toBe('allow');
      expect(effectOf(at(mode, 'write outside the workspace')), mode).not.toBe('ask');
    }
  });

  it('[15.6] a read outside the workspace is never an allow from the evaluator', () => {
    for (const mode of ['interactive', 'headless'] as const) expect(effectOf(at(mode, 'read outside the workspace')), mode).not.toBe('allow');
  });

  it('[15.6, 6.1] shell, web and MCP requests are "Kiro decides at run time", with the rule text that Kiro will read', () => {
    const run = ['run the compare tool by node', 'run the compare tool by npm', 'run another command', 'run a command that chains the compare tool'];
    for (const mode of ['interactive', 'headless'] as const) {
      for (const name of run) {
        const d = at(mode, name);
        expect(d.who, `${mode} ${name}`).toBe('Kiro decides at run time');
        if (d.who === 'Kiro decides at run time') {
          expect(d.code).toBe('shell-deferred');
          expect(d.rules).toHaveLength(2);
          expect(d.rules.join('\n')).toContain('node packages/core/tools/compare.mjs *');
        }
      }
      for (const [name, capability] of [['fetch a web page', 'web_fetch'], ['call an MCP tool', 'mcp']] as const) {
        const d = at(mode, name);
        expect(d.who).toBe('Kiro decides at run time');
        if (d.who === 'Kiro decides at run time') {
          expect(d.code).toBe('unsupported-capability');
          expect(d.rules).toEqual([`- capability: ${capability}\n  effect: deny`]);
        }
      }
    }
  });

  it('[15.6, 15.4] the shell rules say what the requirement says: allow the two compare lines, deny every other line but those', () => {
    const parts = split(AGENT);
    if (typeof parts === 'string') throw new Error(parts);
    const shell = ruleTexts(section(parts.lines, 'permissions')?.block ?? []).filter((r) => r.capability === 'shell');
    expect(shell.map((r) => [r.effect, r.match, r.exclude])).toEqual([
      ['allow', COMPARE_LINES, null],
      ['deny', ['*'], COMPARE_LINES],
    ]);
  });

  it('[15.6] the same request list gives the same decisions in both modes, because no rule here is an ask', () => {
    for (const [key, d] of real.decisions) {
      if (!key.startsWith('interactive: ')) continue;
      const other = real.decisions.get(`headless: ${key.slice('interactive: '.length)}`);
      // The Verdict names its mode; everything else is the same.
      const unmoded = (x: Decision | undefined) => (x?.who === 'evaluator' ? { ...x, verdict: { ...x.verdict, mode: undefined } } : x);
      expect(unmoded(other), key).toEqual(unmoded(d));
    }
  });

  it('[15.5] the resources are the steering and the conformance notes, and each file exists within the limits', () => {
    const parts = split(AGENT);
    if (typeof parts === 'string') throw new Error(parts);
    const uris = (section(parts.lines, 'resources')?.block ?? []).map((l) => /^ {2}- (file:\/\/\S+)$/.exec(l)?.[1]).filter((u): u is string => u !== undefined);
    expect(uris).toEqual(['file://.kiro/steering/product.md', 'file://.kiro/steering/data-safety.md', 'file://packages/core/conformance/NOTES.md']);
    let total = 0;
    for (const uri of uris) {
      const path = join(repoRoot, uri.slice('file://'.length));
      expect(existsSync(path), uri).toBe(true);
      const size = readText(path).length;
      expect(size, uri).toBeLessThan(50_000);
      total += size;
    }
    expect(total).toBeLessThan(100_000);
    expect(readText(join(repoRoot, 'packages/core/conformance/NOTES.md')).length).toBeLessThan(4000);
  });

  it('[15.2] the system prompt names the tool, the sample option, both modes, the exit codes, the limits and the smallest edit', () => {
    const parts = split(AGENT);
    if (typeof parts === 'string') throw new Error(parts);
    const body = parts.body.toLowerCase();
    for (const needle of [
      'npm run compare', '--sample', '--headless', 'interactive', 'unanswered', 'cannot assess', 'shell-deferred', 'kiro decides at run time', 'refused-file',
      'never edit', 'smallest edit', 'routine', 'hazardous', 'request by request', 'exit code',
    ]) expect(body, needle).toContain(needle);
  });

  it('[15.7] the file holds no home path, e-mail address, key or absolute path', () => {
    expect(AGENT).not.toMatch(/\/Users\/|\/home\/|\/Volumes\/|[A-Za-z]:\\|@[A-Za-z0-9-]+\.[A-Za-z]/);
  });
});

describe('the checks have teeth', () => {
  const without = (text: string, capability: string, effect: string): string => {
    const lines = text.split('\n');
    const out: string[] = [];
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i] as string;
      if (l === `    - capability: ${capability}`) {
        let j = i + 1;
        while (j < lines.length && (lines[j] as string).startsWith('      ')) j++;
        const block = lines.slice(i, j);
        if (block.includes(`      effect: ${effect}`)) {
          i = j - 1;
          continue;
        }
      }
      out.push(l);
    }
    return out.join('\n');
  };

  it('[15.4, 15.6] removing the fs_write deny is found, and the evaluator no longer says deny', () => {
    const altered = check(without(AGENT, 'fs_write', 'deny'));
    expect(altered.problems).toContain('fs_write is not denied for every path');
    const d = altered.decisions.get('interactive: write README.md');
    expect(d?.who === 'evaluator' && d.verdict.status === 'effect' ? d.verdict.effect : null).not.toBe('deny');
  });

  it('[15.3] adding write to the tools is found', () => {
    expect(check(AGENT.replace('tools: ["read", "shell"]', 'tools: ["read", "write", "shell"]')).problems).toContain('tools is not exactly read and shell: read, write, shell');
    expect(check(AGENT.replace('tools: ["read", "shell"]', 'tools: ["read", "shell", "web"]')).problems.some((p) => p.startsWith('tools is not exactly'))).toBe(true);
  });

  it('[15.4] a deny whose exclude differs from the allowed lines is found', () => {
    const altered = AGENT.replace('exclude: ["node packages/core/tools/compare.mjs *", "npm run compare *"]', 'exclude: ["node packages/core/tools/compare.mjs *", "npm *"]');
    expect(altered).not.toBe(AGENT);
    expect(check(altered).problems).toContain('the shell deny excludes something other than the allowed command lines');
  });

  it('[15.4] a wider shell allow, a missing shell deny and an allowed web fetch are found', () => {
    expect(check(AGENT.replace('match: ["node packages/core/tools/compare.mjs *", "npm run compare *"]', 'match: ["node *", "npm run compare *"]')).problems).toContain('the shell allow rule is not exactly the two compare command lines');
    expect(check(without(AGENT, 'shell', 'deny')).problems).toContain('there is not one shell deny rule for every other command line');
    expect(check(AGENT.replace('- capability: web_fetch\n      effect: deny', '- capability: web_fetch\n      effect: allow')).problems).toContain('web_fetch is not denied');
  });

  it('[15.4] an allow for all reads is found, because ./** must be the only read allow', () => {
    expect(check(AGENT.replace('match: ["./**"]', 'match: ["**"]')).problems).toContain('fs_read is not allowed for ./** only');
  });

  it('[15.1] a file with no front matter, or with an extra key, is found', () => {
    expect(check(AGENT.slice(4)).problems).toEqual(['the file does not start with a front matter line']);
    expect(check(AGENT.replace('resources:', 'model: x\nresources:')).problems).toContain('the front matter has an unexpected key: model');
  });
});
