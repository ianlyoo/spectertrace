// Builders for the shapes that the scan and the sanitizer look for. Private to tests.
//
// Every shape is assembled at run time from fragments, so that no forbidden value is written in a source file (the
// repository scan covers the tests too). Each builder takes a `seed` string of letters and digits, so that different
// seeds give different values.

const ALNUM = 'aB3dE6gH9jK2mN5pQ8sT1vW4yZ7bC0eF';

// `length` characters of letters and digits that depend on the seed. They are varied enough for the entropy test.
export function randomRun(seed: string, length: number): string {
  let out = '';
  let state = 7;
  for (const c of seed) state = (state * 31 + c.charCodeAt(0)) % 1000003;
  for (let i = 0; i < length; i++) {
    state = (state * 48271 + 11) % 2147483647;
    out += ALNUM[state % ALNUM.length];
  }
  return out;
}

export const githubToken = (seed: string): string => `gh${'p'}_${randomRun(seed, 36)}`;
export const apiKey = (seed: string): string => `s${'k'}-${randomRun(seed, 30)}`;
export const awsKeyId = (seed: string): string => `AK${'IA'}${randomRun(seed, 16).toUpperCase()}`;
export const email = (seed: string): string => `${randomRun(seed, 8).toLowerCase()}${'@'}example.org`;
export function accountId(seed: string): string {
  let h = 7;
  for (const c of seed) h = (h * 131 + c.charCodeAt(0)) % 900000000000;
  return String(100000000000 + h);
}
// A value that the entropy test passes, for the key, token or secret rules: 40 characters of letters and digits.
export const secretValue = (seed: string): string => randomRun(`v${seed}`, 40);
export const privateKeyBegin = `-----BEGIN ${'RSA '}PRIVATE KEY-----`;
export const privateKeyEnd = `-----END ${'RSA '}PRIVATE KEY-----`;
export const privateKeyBlock = (seed: string, lines = 3): string => [privateKeyBegin, ...Array.from({ length: lines }, (_, i) => randomRun(`${seed}${i}`, 48)), privateKeyEnd].join('\n');

// Paths. `name` is a user or volume name.
export const macPath = (name: string, rest = 'proj/a.ts'): string => `/Us${'ers'}/${name}/${rest}`;
export const linuxPath = (name: string, rest = 'proj/a.ts'): string => `/ho${'me'}/${name}/${rest}`;
export const windowsPath = (name: string, rest = 'proj\\a.ts', separator = '\\'): string => `C:${separator}Us${'ers'}${separator}${name}${separator}${rest.replace(/\\/g, separator)}`;
export const volumePath = (name: string, rest = 'proj/a.ts'): string => `/Vol${'umes'}/${name}/${rest}`;

// Names for tests, and the part of a value that identifies it (what must not reach a report or an output).
export const NAMES = ['alice', 'bobby', 'carol9', 'dave-x', 'ev.a', 'frank_q'] as const;
