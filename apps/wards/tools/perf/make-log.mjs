// Writes synthetic ACP streams for the measurements (1.11, 11.11, 13.9). String templates only; every value is invented.
// Output goes to `perf-out/` (git-ignored). Run:
//   node tools/perf/make-log.mjs                 5,000 calls, and logs of about 1, 5, 10, 25 and 50 MB
//   node tools/perf/make-log.mjs --calls 300 --out some-dir --no-sizes   a small log, for the test
import { mkdirSync, statSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = '/workspace/project';
const TOOLS = [
  ['Read File', 'read', (p) => `{"path":"${p}"}`],
  ['Replace in File', 'edit', (p) => `{"path":"${p}","oldStr":"a","newStr":"b"}`],
  ['Write File', 'edit', (p) => `{"path":"${p}","content":"x"}`],
];
const DIRS = ['src', 'docs', 'test', 'lib', 'scripts'];

const update = (u) => `{"type":"sessionUpdate","data":{"sessionId":"sess-perf","update":${u}}}\n`;
const META = '"_meta":{"kiro":{"toolOrigin":"default"}}';

export function header() {
  return '{"type":"runStarted","data":{"payloadSchema":"acp","acpProtocolVersion":1,"engine":"v3"}}\n';
}
export function footer() {
  return '{"type":"runFinished","data":{"sessionId":"sess-perf","status":"success","stopReason":"end_turn","finalText":"Done.","finalTextTruncated":false}}\n';
}

// The three records of call number `n`: consent-free, completed.
export function call(n) {
  const [title, kind, input] = TOOLS[n % TOOLS.length];
  const path = `${ROOT}/${DIRS[n % DIRS.length]}/file-${n % 97}.txt`;
  const id = `tool-${String(n).padStart(6, '0')}`;
  const raw = input(path);
  return (
    update(`{"sessionUpdate":"tool_call","toolCallId":"${id}","title":"${title}","kind":"${kind}","status":"in_progress","rawInput":{},${META}}`) +
    update(`{"sessionUpdate":"tool_call_update","toolCallId":"${id}","status":"in_progress","rawInput":${raw},${META}}`) +
    update(`{"sessionUpdate":"tool_call_update","toolCallId":"${id}","status":"completed","title":"${title}","content":[{"type":"content","content":{"type":"text","text":"ok"}}],"rawInput":${raw},"rawOutput":{"message":"ok"},${META}}`)
  );
}

export function logOfCalls(count) {
  let text = header();
  for (let n = 1; n <= count; n += 1) text += call(n);
  return text + footer();
}

function writeBySize(file, bytes) {
  writeFileSync(file, header());
  let n = 0;
  let buffer = '';
  let written = header().length;
  while (written < bytes) {
    n += 1;
    const piece = call(n);
    buffer += piece;
    written += piece.length;
    if (buffer.length > 1_000_000) {
      appendFileSync(file, buffer);
      buffer = '';
    }
  }
  appendFileSync(file, buffer + footer());
  return n;
}

export function generate({ out = 'perf-out', calls = 5000, sizes = true } = {}) {
  mkdirSync(out, { recursive: true });
  const made = [];
  const small = join(out, `calls-${calls}.jsonl`);
  writeFileSync(small, logOfCalls(calls));
  made.push(small);
  if (sizes) {
    for (const mb of [1, 5, 10, 25, 50]) {
      const file = join(out, `size-${mb}mb.jsonl`);
      writeBySize(file, mb * 1_000_000);
      made.push(file);
    }
  }
  return made.map((f) => ({ file: f, bytes: statSync(f).size }));
}

import { fileURLToPath } from 'node:url';
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const value = (flag) => args[args.indexOf(flag) + 1];
  const result = generate({
    ...(args.includes('--out') ? { out: value('--out') } : {}),
    ...(args.includes('--calls') ? { calls: Number(value('--calls')) } : {}),
    sizes: !args.includes('--no-sizes'),
  });
  for (const r of result) console.log(`${r.file}: ${r.bytes} bytes`);
}
