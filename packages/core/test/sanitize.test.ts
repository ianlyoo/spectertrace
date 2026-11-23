import { describe, expect, it } from 'vitest';
import { sanitize } from '../src/index.js';
import type { SanitizeOptions } from '../src/index.js';
import { CATEGORIES } from '../src/sanitize/patterns.js';
import { accountId, apiKey, awsKeyId, email, githubToken, linuxPath, macPath, privateKeyBegin, privateKeyBlock, privateKeyEnd, secretValue, volumePath, windowsPath } from './support/secrets.js';

const json = (o: unknown): string => JSON.stringify(o);
const lines = (text: string): string[] => (text === '' ? [] : text.replace(/\n$/, '').split('\n'));
const parse = (text: string): unknown[] => lines(text).map((l) => JSON.parse(l) as unknown);
const run = (text: string, options?: SanitizeOptions) => sanitize(text, options);

// --- a session file and an ACP stream with secrets and paths in values and in keys ---

const ROOT = macPath('alice', 'work/app').replace(/\/$/, '');
const TOKEN = githubToken('one');
const SK = apiKey('two');
const AWS = awsKeyId('three');
const MAIL = email('four');
const ACCT = accountId('five');
const SECRET = secretValue('six');

const sessionText = [
  json({ id: '1', timestamp: '2026-01-01T10:00:00.000Z', payload: { type: 'session_start', workspaceRoot: ROOT, content: `Working in ${ROOT}` } }),
  json({ id: '2', payload: { type: 'user', content: `Use ${TOKEN} to push, mail ${MAIL}, key ${SK}` } }),
  json({ id: '3', payload: { type: 'tool_call', toolCallId: 't1', args: { path: `${ROOT}/src/a.ts`, [macPath('bob', 'x')]: 'value', apiKey: SECRET } } }),
  json({ id: '4', payload: { type: 'tool_result', content: `${AWS} and ${windowsPath('carol')} and ${linuxPath('dan')} and ${volumePath('Data', 'p/q')}` } }),
  json({ id: '5', payload: { type: 'user', account: ACCT, note: 'unrelated' } }),
].join('\n') + '\n';

const streamText = [
  json({ type: 'runStarted', data: { payloadSchema: 'acp' } }),
  json({ type: 'sessionUpdate', data: { update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `see ${macPath('alice', 'notes.md')}` } } } }),
  `[INFO] opened ${macPath('alice', 'log')} for ${MAIL}`,
  json({ type: 'runFinished', data: { status: 'success' } }),
].join('\n') + '\n';

describe('sanitize: a session file', () => {
  const { text, report } = run(sessionText);
  const out = parse(text) as Record<string, any>[]; // eslint-disable-line @typescript-eslint/no-explicit-any

  it('[7.7] every line is still JSON, and the line count and order are the same', () => {
    expect(lines(text)).toHaveLength(5);
    expect(out.map((o) => o['id'])).toEqual(['1', '2', '3', '4', '5']);
    expect(text.endsWith('\n')).toBe(true);
  });

  it('[7.11] the workspace root learned from workspaceRoot is replaced everywhere, and what is under it keeps its remainder', () => {
    expect(out[0]?.['payload']).toMatchObject({ workspaceRoot: '/workspace/project', content: 'Working in /workspace/project' });
    expect(out[2]?.['payload'].args.path).toBe('/workspace/project/src/a.ts');
  });

  it('[7.2] tokens, keys, emails and the other values in strings are replaced by their placeholders', () => {
    expect(out[1]?.['payload'].content).toBe('Use <REDACTED_GH_TOKEN_1> to push, mail email-1@users.noreply.github.com, key <REDACTED_API_KEY_1>');
    expect(out[3]?.['payload'].content).toBe('<REDACTED_AWS_KEY_1> and <HOME_2>\\proj\\a.ts and <HOME_3>/proj/a.ts and <EXTERNAL_PATH_1>');
  });

  it('[7.7] a JSON key is replaced too, and the order of the members is kept', () => {
    const args = out[2]?.['payload'].args;
    expect(Object.keys(args)).toEqual(['path', '<HOME_1>/x', 'apiKey']);
    expect(args['<HOME_1>/x']).toBe('value');
  });

  it('[7.2] the value of a member whose key names a secret is replaced', () => {
    expect(out[2]?.['payload'].args.apiKey).toBe('<REDACTED_SECRET_1>');
  });

  it('[7.2] an account id next to the word account, across the key and the value, is replaced', () => {
    expect(out[4]?.['payload']).toEqual({ type: 'user', account: '<ACCOUNT_ID_1>', note: 'unrelated' });
  });

  it('[7.8] the report holds counts and the line numbers of nothing', () => {
    expect(report.linesTotal).toBe(5);
    expect(report.linesChanged).toBe(5);
    expect(report.categories).toMatchObject({ 'github-token': 1, 'api-key': 1, 'aws-access-key-id': 1, email: 1, 'aws-account-id': 1, 'secret-value': 1, 'workspace-root': 3, 'home-path': 3, 'external-path': 1 });
    expect(report.distinctValues).toMatchObject({ 'home-path': 3, 'workspace-root': 1, email: 1 });
    expect(Object.keys(report).sort()).toEqual(['categories', 'distinctValues', 'linesChanged', 'linesTotal']);
    expect(Object.keys(report.categories).sort()).toEqual([...CATEGORIES].sort());
  });

  it('[7.8] the serialized report holds no part of any original value', () => {
    const serialized = JSON.stringify(report);
    // The names and the secrets: the fixed words of a path (a folder name, `work`) are in the names of the categories.
    for (const value of [TOKEN, SK, AWS, MAIL, ACCT, SECRET, 'alice', 'carol']) {
      for (let i = 0; i + 4 <= value.length; i++) expect(serialized.includes(value.slice(i, i + 4)), `${value} at ${i}`).toBe(false);
    }
  });

  it('[7.5] sanitizing the result again changes nothing, and the second report counts nothing', () => {
    const again = run(text);
    expect(again.text).toBe(text);
    expect(again.report.linesChanged).toBe(0);
    expect(Object.values(again.report.categories).every((n) => n === 0)).toBe(true);
  });

  it('[7.4] the same input gives the same text and the same report', () => {
    expect(run(sessionText)).toEqual({ text, report });
  });

  it('the result holds none of the original values', () => {
    for (const value of [ROOT, TOKEN, SK, AWS, MAIL, ACCT, SECRET, 'alice', 'carol', 'Data/']) expect(text.includes(value), value).toBe(false);
  });
});

describe('sanitize: an ACP stream with a diagnostic line', () => {
  const { text, report } = run(streamText);

  it('[7.9] a line that is not JSON is replaced as plain text, and the JSON lines around it are still JSON', () => {
    const l = lines(text);
    expect(l).toHaveLength(4);
    expect(l[2]).toBe('[INFO] opened <HOME_1>/log for email-1@users.noreply.github.com');
    expect(JSON.parse(l[0] as string)).toEqual({ type: 'runStarted', data: { payloadSchema: 'acp' } });
    expect((JSON.parse(l[1] as string) as any).data.update.content.text).toBe('see <HOME_1>/notes.md'); // eslint-disable-line @typescript-eslint/no-explicit-any
  });

  it('[7.3] equal values on JSON lines and plain lines share one placeholder', () => {
    expect(report.distinctValues['home-path']).toBe(1);
    expect(report.categories['home-path']).toBe(2);
    expect(report.categories['email']).toBe(1);
    expect(report.linesChanged).toBe(2);
    expect(report.linesTotal).toBe(4);
  });

  it('[7.5] it is stable', () => {
    expect(run(text).text).toBe(text);
  });
});

describe('sanitize: lines that are left as they are', () => {
  it('[7.5] a JSON line with nothing to replace keeps its bytes: spaces, number spellings, key order, escapes', () => {
    const raw = '{ "b": 1.0, "a" :  [1e2, 12345678901234567890, "\\u00e9\\/x"], "a": 2 }';
    const { text, report } = run(`${raw}\n`);
    expect(text).toBe(`${raw}\n`);
    expect(report.linesChanged).toBe(0);
  });

  it('[7.7] a JSON line that changes is written again with the order of its members', () => {
    const { text } = run(`{"z":"${email('a')}","a":1,"m":{"y":2,"b":3}}\n`);
    expect(text).toBe('{"z":"email-1@users.noreply.github.com","a":1,"m":{"y":2,"b":3}}\n');
  });

  it('[7.9] a JSON array on a line is plain text: its spacing and number spellings are kept', () => {
    const { text } = run(`[ "${email('a')}" , 1.0 ]\n`);
    expect(text).toBe('[ "email-1@users.noreply.github.com" , 1.0 ]\n');
  });

  it('[7.7] secrets in arrays inside arrays, and in objects inside arrays, are replaced', () => {
    const { text } = run(`${json({ a: [[email('a'), [email('b')]], [{ k: email('a'), n: [1, { z: email('c') }] }], 1] })}\n`);
    expect(JSON.parse(text)).toEqual({ a: [['email-1@users.noreply.github.com', ['email-2@users.noreply.github.com']], [{ k: 'email-1@users.noreply.github.com', n: [1, { z: 'email-3@users.noreply.github.com' }] }], 1] });
  });

  it('[7.9] a line that is a JSON array, a string or a number is plain text', () => {
    const { text } = run(`[${json(email('a'))}]\n${json(email('b'))}\n7\n`);
    expect(lines(text)).toEqual(['["email-1@users.noreply.github.com"]', '"email-2@users.noreply.github.com"', '7']);
  });

  it('[7.9] a line that is cut off in the middle of a JSON object is plain text', () => {
    const { text } = run(`{"a":"${email('a')}`);
    expect(text).toBe('{"a":"email-1@users.noreply.github.com');
  });

  it('[7.7] a line deeper than the readers allow is read as text and still has its secrets replaced', () => {
    const deep = `${'{"a":'.repeat(70)}"${email('x')}"${'}'.repeat(70)}`;
    const { text } = run(deep);
    expect(text).toBe(`${'{"a":'.repeat(70)}"email-1@users.noreply.github.com"${'}'.repeat(70)}`);
    expect(() => JSON.parse(text)).not.toThrow();
  });

  it('[7.7] a member named __proto__ stays a member', () => {
    const { text } = run(`{"__proto__":{"mail":"${email('a')}"},"x":1}\n`);
    expect(text).toBe('{"__proto__":{"mail":"email-1@users.noreply.github.com"},"x":1}\n');
    expect(Object.keys(JSON.parse(text) as object)).toEqual(['__proto__', 'x']);
  });

  it('[7.7] a number that is too big for a double is not written again as null: the line is read as text', () => {
    const raw = `{"n":1e999,"m":"${email('a')}"}`;
    expect(run(raw).text).toBe('{"n":1e999,"m":"email-1@users.noreply.github.com"}');
  });
});

describe('sanitize: line endings and edges', () => {
  it('[7.7] a byte order mark, CRLF endings, blank lines and a missing final newline are kept', () => {
    const input = `\ufeff${json({ a: email('a') })}\r\n\r\nplain ${email('b')}\r\n${json({ b: 1 })}`;
    const { text, report } = run(input);
    expect(text).toBe(`\ufeff{"a":"email-1@users.noreply.github.com"}\r\n\r\nplain email-2@users.noreply.github.com\r\n{"b":1}`);
    expect(report.linesTotal).toBe(4);
    expect(report.linesChanged).toBe(2);
  });

  it('[7.7] empty text, a lone newline and whitespace come back as they are, with no lines', () => {
    expect(run('')).toMatchObject({ text: '', report: { linesTotal: 0, linesChanged: 0 } });
    expect(run('\n')).toMatchObject({ text: '\n', report: { linesTotal: 1, linesChanged: 0 } });
    expect(run('  \n \n')).toMatchObject({ text: '  \n \n', report: { linesTotal: 2 } });
    expect(run('\ufeff')).toMatchObject({ text: '\ufeff', report: { linesTotal: 0 } });
  });

  it('[7.1] a value that is not text is read as empty text, and options that are not an object or a list are ignored', () => {
    for (const bad of [null, undefined, 5, {}, []]) expect(run(bad as never).text).toBe('');
    for (const options of [null, 5, 'x', { knownRoots: 'x' }, { knownRoots: [1, null, {}] }] as unknown[]) expect(run(`${email('a')}\n`, options as SanitizeOptions).text).toBe('email-1@users.noreply.github.com\n');
  });
});

describe('sanitize: workspace roots', () => {
  const R1 = macPath('alice', 'one').replace(/\/$/, '');
  const R2 = linuxPath('bob', 'two').replace(/\/$/, '');

  it('[7.11] knownRoots come first, then roots in the order that the file names them, each with its own placeholder', () => {
    const input = [json({ workspaceRoot: R2, a: `${R2}/x` }), json({ nested: { workspaceRoot: R1 }, b: `${R1}/y ${R2}/z ${'/srv/known/app'}/k` })].join('\n');
    const { text } = run(input, { knownRoots: ['/srv/known/app'] });
    const [first, second] = parse(text) as any[]; // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(first).toEqual({ workspaceRoot: '/workspace/project-2', a: '/workspace/project-2/x' });
    expect(second).toEqual({ nested: { workspaceRoot: '/workspace/project-3' }, b: '/workspace/project-3/y /workspace/project-2/z /workspace/project/k' });
  });

  it('[7.11] a root that is already a placeholder is not learned, and a value that is not a usable root is ignored', () => {
    const input = [json({ workspaceRoot: '/workspace/project', a: 'x' }), json({ workspaceRoot: '/', b: '/x' }), json({ workspaceRoot: 'relative/dir', c: 'relative/dir/x' }), json({ workspaceRoot: 5 })].join('\n');
    const { text, report } = run(input);
    expect(text).toBe(input);
    expect(report.categories['workspace-root']).toBe(0);
  });

  it('[7.11] a root is found in plain text lines too, and in keys', () => {
    const { text } = run(`${json({ workspaceRoot: R1 })}\nopen ${R1}/a.ts\n${json({ [`${R1}/k`]: 1 })}\n`);
    expect(lines(text)).toEqual(['{"workspaceRoot":"/workspace/project"}', 'open /workspace/project/a.ts', '{"/workspace/project/k":1}']);
  });

  it('[7.11] a root with a trailing slash, and the spelling with JSON-escaped backslashes of a Windows root', () => {
    const win = 'D:\\ci\\job';
    const input = [json({ workspaceRoot: `${R1}/` }), json({ workspaceRoot: win, p: `${win}\\src` }), `raw ${'D:\\\\ci\\\\job'}\\\\x`].join('\n');
    const { text } = run(input);
    expect(lines(text)).toEqual(['{"workspaceRoot":"/workspace/project/"}', '{"workspaceRoot":"/workspace/project-2","p":"/workspace/project-2\\\\src"}', 'raw /workspace/project-2\\\\x']);
  });
});

describe('sanitize: account ids across a key and a value', () => {
  const id = accountId('acct');

  it('[7.2] a number in a string, next to the word aws or account in the key, is replaced', () => {
    for (const [key, expected] of [['account', true], ['Account', true], ['aws', true], ['accountId', false], ['aws_account', false], ['note', false]] as const) {
      const { text } = run(`${json({ [key]: id })}\n`);
      expect(text.includes(id), key).toBe(!expected);
    }
  });

  it('[7.7] a bare JSON number is replaced by the placeholder as a string, with its sign, fraction and exponent, and the line stays JSON', () => {
    for (const bare of [id, `-${id}`, `${id}.5`, `${id}e3`]) {
      const { text } = run(`{"account": ${bare}, "b": 1}\n`);
      expect(text).toBe('{"account": "<ACCOUNT_ID_1>", "b": 1}\n');
      expect(() => JSON.parse(text)).not.toThrow();
    }
  });

  it('[7.7] a number in an array after the word, a number in a key, and several numbers on one line', () => {
    const other = accountId('other');
    const { text } = run(`{"account": [${id}, "${other}"], "${id}": 1, "aws": "${id}"}\n`);
    expect(text.includes(id)).toBe(false);
    expect(text.includes(other)).toBe(false);
    expect(JSON.parse(text)).toBeTruthy();
    const parsed = JSON.parse(text) as Record<string, unknown>;
    expect(parsed['account']).toEqual(['<ACCOUNT_ID_1>', '<ACCOUNT_ID_2>']);
    expect(parsed['aws']).toBe('<ACCOUNT_ID_1>');
  });

  it('[7.2] a number with no word near it is left alone', () => {
    const input = `{"order": "${id}", "when": ${id}}\n`;
    expect(run(input).text).toBe(input);
  });

  it('[7.7] an escaped quote that leaves a string open for the reader of escapes does not confuse the line: the number after it is still bare', () => {
    const { text } = run(`{"a":"x\\"y","account":${id}}\n`);
    expect(JSON.parse(text)).toEqual({ a: 'x"y', account: '<ACCOUNT_ID_1>' });
    const odd = run(`{"a":"say \\"hi\\" and \\"bye","account":${id}}\n`);
    expect(JSON.parse(odd.text)).toEqual({ a: 'say "hi" and "bye', account: '<ACCOUNT_ID_1>' });
  });

  it('[7.7] a quote inside an earlier string does not confuse the reading of the line', () => {
    const { text } = run(`{"note":"say \\"account\\" \\\\ then","account":${id}}\n`);
    expect(JSON.parse(text)).toEqual({ note: 'say "account" \\ then', account: '<ACCOUNT_ID_1>' });
  });
});

describe('sanitize: values of members that name a secret', () => {
  const value = secretValue('member');

  it('[7.2] key, token and secret at the end of a key, any case, with word characters after', () => {
    for (const key of ['apiKey', 'TOKEN', 'client_secret', 'tokens', 'secretKey', 'monkey', 'accessTokenValue', 'key_name']) {
      const { text } = run(`${json({ [key]: value })}\n`);
      expect(JSON.parse(text), key).toEqual({ [key]: '<REDACTED_SECRET_1>' });
    }
  });

  it('[7.2] other keys, short values, values that are not text, and values of low entropy are left alone', () => {
    for (const o of [{ name: value }, { 'key-name': value }, { apiKey: value.slice(0, 20) }, { apiKey: 'a'.repeat(40) }, { apiKey: 12345 }, { apiKey: [value] }, { apiKey: { x: 1 } }, { apiKey: null }, { 'key id': value }]) {
      expect(run(`${json(o)}\n`).text, json(o)).toBe(`${json(o)}\n`);
    }
  });

  it('[7.2] only the run is replaced: what follows it stays', () => {
    const { text } = run(`${json({ token: `${value} (expires soon)` })}\n`);
    expect(JSON.parse(text)).toEqual({ token: '<REDACTED_SECRET_1> (expires soon)' });
  });
});

describe('sanitize: private keys', () => {
  it('[7.2] a key inside a JSON string, from BEGIN to END with newline escapes, is one replacement', () => {
    const { text, report } = run(`${json({ content: `before ${privateKeyBlock('a')} after` })}\n`);
    expect(JSON.parse(text)).toEqual({ content: 'before <REDACTED_PRIVATE_KEY_1> after' });
    expect(report.categories['private-key']).toBe(1);
  });

  it('[7.1] a key that spans lines of plain text: every line from BEGIN to END is replaced, the line count is kept, text around the markers stays', () => {
    const block = privateKeyBlock('b', 4);
    const input = `intro\nkey: ${block} tail\nlast\n`;
    const { text, report } = run(input);
    expect(lines(text)).toEqual(['intro', 'key: <REDACTED_PRIVATE_KEY_1>', '<REDACTED_PRIVATE_KEY_1>', '<REDACTED_PRIVATE_KEY_1>', '<REDACTED_PRIVATE_KEY_1>', '<REDACTED_PRIVATE_KEY_1>', '<REDACTED_PRIVATE_KEY_1> tail', 'last']);
    expect(lines(text)).toHaveLength(lines(input).length);
    expect(report.categories['private-key']).toBe(1);
    expect(report.linesChanged).toBe(6);
    expect(run(text).text).toBe(text);
  });

  it('[7.3] the same block twice gets the same placeholder, another block the next', () => {
    const a = privateKeyBlock('a');
    const b = privateKeyBlock('b');
    const { text } = run(`${a}\n${b}\n${a}\n`);
    const l = lines(text);
    expect(l[0]).toBe('<REDACTED_PRIVATE_KEY_1>');
    expect(l[4]).toBe('<REDACTED_PRIVATE_KEY_1>');
    expect(l[5]).toBe('<REDACTED_PRIVATE_KEY_2>');
    expect(l[9]).toBe('<REDACTED_PRIVATE_KEY_2>');
    expect(l[10]).toBe('<REDACTED_PRIVATE_KEY_1>');
  });

  it('[7.1] a BEGIN marker with no END marker is replaced alone, and so is one whose END marker is more than 1000 lines away', () => {
    expect(run(`a ${privateKeyBegin} b\nnext\n`).text).toBe('a <REDACTED_PRIVATE_KEY_1> b\nnext\n');
    const far = `${privateKeyBegin}\n${'x\n'.repeat(1000)}${privateKeyEnd}\n`;
    expect(run(far).text.startsWith('<REDACTED_PRIVATE_KEY_1>\nx\n')).toBe(true);
    const near = `${privateKeyBegin}\n${'x\n'.repeat(999)}${privateKeyEnd}\n`;
    expect(lines(run(near).text).every((l) => l === '<REDACTED_PRIVATE_KEY_1>')).toBe(true);
  });

  it('[7.1] a block on CRLF lines keeps its line endings', () => {
    const { text } = run(`${privateKeyBlock('c').replace(/\n/g, '\r\n')}\r\nafter\r\n`);
    expect(text).toBe(`${Array(5).fill('<REDACTED_PRIVATE_KEY_1>').join('\r\n')}\r\nafter\r\n`);
  });

  it('[7.1] a key whose markers are on one line does not start a block, even when a later line holds an END marker', () => {
    const input = `x ${privateKeyBegin} abc ${privateKeyEnd} y\nnext line\nstray ${privateKeyEnd}\n`;
    expect(run(input).text).toBe(`x <REDACTED_PRIVATE_KEY_1> y\nnext line\nstray ${privateKeyEnd}\n`);
  });

  it('[7.1] an END marker before the BEGIN marker on the same line does not end the block that starts after it', () => {
    const input = `${privateKeyEnd} then ${privateKeyBegin}\nbody one\nbody two\n${privateKeyEnd}\nafter\n`;
    expect(lines(run(input).text)).toEqual([`${privateKeyEnd} then <REDACTED_PRIVATE_KEY_1>`, '<REDACTED_PRIVATE_KEY_1>', '<REDACTED_PRIVATE_KEY_1>', '<REDACTED_PRIVATE_KEY_1>', 'after']);
  });

  it('[7.1] a key whose markers are on the same plain line is replaced in place', () => {
    expect(run(`x ${privateKeyBegin} abc ${privateKeyEnd} y\n`).text).toBe('x <REDACTED_PRIVATE_KEY_1> y\n');
  });
});

describe('sanitize: the output against the scan rules', () => {
  it('[7.2] home paths in every spelling, volumes and emails do not survive in a JSON line with escaped backslashes', () => {
    const input = json({ a: windowsPath('carol'), b: `${volumePath('X', 'y')} ${email('e')}`, c: linuxPath('dan') });
    const { text } = run(`${input}\n`);
    expect(text.includes('carol')).toBe(false);
    expect(text.includes('dan/')).toBe(false);
    expect(JSON.parse(text)).toEqual({ a: '<HOME_1>\\proj\\a.ts', b: '<EXTERNAL_PATH_1> email-1@users.noreply.github.com', c: '<HOME_2>/proj/a.ts' });
  });

  it('[7.2] a secret that sits in a key is replaced, and the lines around it are untouched', () => {
    const input = `${json({ keep: 1 })}\n${json({ [githubToken('k')]: 'v' })}\n${json({ keep: 2 })}\n`;
    const l = lines(run(input).text);
    expect(l).toEqual(['{"keep":1}', '{"<REDACTED_GH_TOKEN_1>":"v"}', '{"keep":2}']);
  });

  it('[12] a very long line and many lines are not quadratic', () => {
    const start = Date.now();
    run(`${'a'.repeat(2_000_000)}\n`);
    run(`${'/Users/'.repeat(100_000)}\n`);
    run(Array.from({ length: 20000 }, (_, i) => json({ i, mail: email(String(i % 50)) })).join('\n'));
    expect(Date.now() - start).toBeLessThan(10_000);
  });
});
