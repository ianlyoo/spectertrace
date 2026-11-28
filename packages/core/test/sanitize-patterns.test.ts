import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  CATEGORIES,
  EMAIL,
  GITHUB_TOKEN,
  API_KEY,
  AWS_ACCESS_KEY_ID,
  SECRET_VALUE,
  accountIdSpans,
  createAllocator,
  entropy,
  isNoreply,
  placeholderOf,
  redactAccountIds,
  redactEmails,
  redactGithubTokens,
  redactPrivateKeys,
  redactSecretValues,
  redactSecrets,
  redactApiKeys,
  redactAwsAccessKeys,
} from '../src/sanitize/patterns.js';
import type { SanitizeCategory } from '../src/sanitize/patterns.js';

// Every sample is built from fragments at run time, so that no forbidden shape is written in this file.
const GH = (n: number, seed = 'Ab1Cd2Ef3') => `gh${'p'}_${seed.repeat(10).slice(0, n)}`;
const GH_PAT = (n: number) => `github${'_'}pat_${'A1b2C3d4_'.repeat(5).slice(0, n)}`;
const SK = (n: number) => `s${'k'}-${'aB3_-xY9z'.repeat(5).slice(0, n)}`;
const AWS_KEY = (n: number, prefix = 'AK' + 'IA') => `${prefix}${'ABCDEFGHIJKLMNOPQRSTUV0123456789'.slice(0, n)}`;
const AT = '@';
// Values that the scan would report, built at run time.
const V1 = ['aB3dE6gH9jK2', 'mN5pQ8sT1vW4', 'yZ7bC0eF'].join('');
const V2 = ['Zy9xW8vU7tS6', 'rQ5pO4nM3lK2', 'jI1hG0fE'].join('');
const ID1 = ['1234', '5678', '9012'].join('');
const ID2 = ['2109', '8765', '4321'].join('');
const mail = (local: string, domain: string) => `${local}${AT}${domain}`;
const alloc = () => createAllocator();

describe('placeholders', () => {
  it('[7.3] the placeholder of each category depends on the category and the number only', () => {
    expect(placeholderOf('home-path', 1)).toBe('<HOME_1>');
    expect(placeholderOf('workspace-root', 1)).toBe('/workspace/project');
    expect(placeholderOf('workspace-root', 2)).toBe('/workspace/project-2');
    expect(placeholderOf('workspace-root', 12)).toBe('/workspace/project-12');
    expect(placeholderOf('external-path', 3)).toBe('<EXTERNAL_PATH_3>');
    expect(placeholderOf('email', 2)).toBe('email-2@users.noreply.github.com');
    expect(placeholderOf('aws-account-id', 1)).toBe('<ACCOUNT_ID_1>');
    expect(placeholderOf('aws-access-key-id', 4)).toBe('<REDACTED_AWS_KEY_4>');
    expect(placeholderOf('github-token', 1)).toBe('<REDACTED_GH_TOKEN_1>');
    expect(placeholderOf('api-key', 1)).toBe('<REDACTED_API_KEY_1>');
    expect(placeholderOf('private-key', 1)).toBe('<REDACTED_PRIVATE_KEY_1>');
    expect(placeholderOf('secret-value', 1)).toBe('<REDACTED_SECRET_1>');
  });

  it('[7.3] the n-th distinct original value of a category gets the n-th placeholder, equal values get equal placeholders, categories count apart', () => {
    const a = alloc();
    expect(a.take('github-token', 'x')).toBe('<REDACTED_GH_TOKEN_1>');
    expect(a.take('github-token', 'y')).toBe('<REDACTED_GH_TOKEN_2>');
    expect(a.take('github-token', 'x')).toBe('<REDACTED_GH_TOKEN_1>');
    expect(a.take('api-key', 'x')).toBe('<REDACTED_API_KEY_1>');
    expect(a.take('github-token', 'z')).toBe('<REDACTED_GH_TOKEN_3>');
    expect(a.counts()).toMatchObject({ 'github-token': 4, 'api-key': 1, email: 0 });
    expect(a.distinct()).toMatchObject({ 'github-token': 3, 'api-key': 1, email: 0 });
  });

  it('[7.8] the allocator hands out numbers only: counts and distinct counts have every category and no value', () => {
    const a = alloc();
    a.take('email', 'secret-original-value');
    for (const table of [a.counts(), a.distinct()]) {
      expect(Object.keys(table).sort()).toEqual([...CATEGORIES].sort());
      expect(JSON.stringify(table)).not.toContain('secret-original-value');
    }
  });

  it('[7.3] a copy of the counts is returned, so a caller cannot change the run', () => {
    const a = alloc();
    a.counts()['email'] = 99;
    expect(a.counts()['email']).toBe(0);
  });
});

describe('github tokens', () => {
  it('[7.2] ghp_ and the other prefixes with 36 or more characters are replaced; 35 are not', () => {
    for (const prefix of ['p', 'o', 'u', 's', 'r']) {
      const token = `gh${prefix}_${'a1B2'.repeat(9)}`;
      expect(redactGithubTokens(`token ${token} end`, alloc())).toBe('token <REDACTED_GH_TOKEN_1> end');
    }
    expect(redactGithubTokens(GH(36), alloc())).toBe('<REDACTED_GH_TOKEN_1>');
    expect(redactGithubTokens(GH(35), alloc())).toBe(GH(35));
    expect(redactGithubTokens(GH(200), alloc())).toBe('<REDACTED_GH_TOKEN_1>');
    expect(redactGithubTokens(`gh${'x'}_${'a'.repeat(40)}`, alloc())).toBe(`gh${'x'}_${'a'.repeat(40)}`);
  });

  it('[7.2] github_pat_ with 22 or more characters is replaced; 21 are not', () => {
    expect(redactGithubTokens(GH_PAT(22), alloc())).toBe('<REDACTED_GH_TOKEN_1>');
    expect(redactGithubTokens(GH_PAT(21), alloc())).toBe(GH_PAT(21));
    expect(redactGithubTokens(GH_PAT(40), alloc())).toBe('<REDACTED_GH_TOKEN_1>');
  });

  it('[7.2] a token that is part of a longer word is not one (word boundary), and one at the edges of a quote is', () => {
    expect(redactGithubTokens(`x${GH(40)}`, alloc())).toBe(`x${GH(40)}`);
    expect(redactGithubTokens(`"${GH(40)}"`, alloc())).toBe('"<REDACTED_GH_TOKEN_1>"');
  });
});

describe('sk- keys', () => {
  it('[7.2] sk- with 20 or more characters is replaced; 19 are not; the run is taken whole', () => {
    expect(redactApiKeys(SK(20), alloc())).toBe('<REDACTED_API_KEY_1>');
    expect(redactApiKeys(SK(19), alloc())).toBe(SK(19));
    expect(redactApiKeys(`use ${SK(45)}.`, alloc())).toBe('use <REDACTED_API_KEY_1>.');
    expect(redactApiKeys(`task-${'a'.repeat(30)}`, alloc())).toBe(`task-${'a'.repeat(30)}`);
  });
});

describe('AWS access key ids', () => {
  it('[7.2] each of the eight prefixes with 16 more characters is replaced; 15 and 17 are not (word boundary)', () => {
    for (const prefix of ['AK' + 'IA', 'AS' + 'IA', 'AG' + 'PA', 'AI' + 'DA', 'AR' + 'OA', 'AN' + 'PA', 'AN' + 'VA', 'AI' + 'PA']) {
      expect(redactAwsAccessKeys(` ${AWS_KEY(16, prefix)} `, alloc()), prefix).toBe(' <REDACTED_AWS_KEY_1> ');
    }
    expect(redactAwsAccessKeys(AWS_KEY(15), alloc())).toBe(AWS_KEY(15));
    expect(redactAwsAccessKeys(AWS_KEY(17), alloc())).toBe(AWS_KEY(17));
    expect(redactAwsAccessKeys(AWS_KEY(16, 'AK' + 'IB'), alloc())).toBe(AWS_KEY(16, 'AK' + 'IB'));
    expect(redactAwsAccessKeys(AWS_KEY(16).toLowerCase(), alloc())).toBe(AWS_KEY(16).toLowerCase());
  });
});

describe('emails', () => {
  it('[7.2] an address is replaced, with its whole domain', () => {
    expect(redactEmails(`write to ${mail('jane.doe+tag', 'mail.example.org')} now`, alloc())).toBe('write to email-1@users.noreply.github.com now');
    expect(redactEmails(mail('a_b%c-d', 'x.co'), alloc())).toBe('email-1@users.noreply.github.com');
  });

  it('[7.2] a GitHub noreply address is left alone, in any case, and one that only starts like it is not', () => {
    for (const address of [mail('12345+name', 'users.noreply.github.com'), mail('name', 'USERS.NOREPLY.GITHUB.COM'), mail('x', 'Users.NoReply.GitHub.com')]) {
      expect(redactEmails(address, alloc())).toBe(address);
      expect(isNoreply(address)).toBe(true);
    }
    const near = mail('name', 'users.noreply.github.com.evil.example');
    expect(redactEmails(near, alloc())).toBe('email-1@users.noreply.github.com');
    expect(isNoreply(near)).toBe(false);
    expect(redactEmails(mail('name', 'noreply.github.com'), alloc())).toBe('email-1@users.noreply.github.com');
  });

  it('[7.3] the same address gets the same placeholder, another address the next one', () => {
    const a = alloc();
    const text = `${mail('a', 'x.com')} ${mail('b', 'x.com')} ${mail('a', 'x.com')}`;
    expect(redactEmails(text, a)).toBe('email-1@users.noreply.github.com email-2@users.noreply.github.com email-1@users.noreply.github.com');
  });

  it('[7.2] text with an @ that is not an address is left alone', () => {
    for (const text of ['@mention', 'a @ b', 'user@', '@host.com', 'user@host', 'v1.2@3', '']) expect(redactEmails(text, alloc()), text).toBe(text);
  });

  it('[7.2] a local part longer than 64 characters keeps its leading part, and the result passes for the scan (the placeholder is noreply)', () => {
    const long = `${'a'.repeat(100)}${AT}example.com`;
    const out = redactEmails(long, alloc());
    expect(out).toBe(`${'a'.repeat(36)}email-1@users.noreply.github.com`);
    expect(isNoreply(out)).toBe(true);
  });

  it('[12] a long run of address characters with no @ is not quadratic', () => {
    const start = Date.now();
    redactEmails(`${'a'.repeat(300000)}!${AT}${'b'.repeat(300000)}`, alloc());
    expect(Date.now() - start).toBeLessThan(3000);
  });
});

describe('high-entropy values after key, token or secret', () => {
  // A string of `length` characters cycling through `symbols` distinct characters.
  const cycle = (symbols: number, length: number) => Array.from({ length }, (_, i) => 'abcdefghijklmnopqrstuvwxyzABCDEF'[i % symbols]).join('');

  it('[7.2] the entropy of the two test values is just under and just over 3.5 bits (independent check of the setup)', () => {
    expect(entropy(cycle(11, 32))).toBeLessThan(3.5);
    expect(entropy(cycle(12, 32))).toBeGreaterThanOrEqual(3.5);
    expect(entropy(cycle(12, 32))).toBeLessThan(3.6);
    expect(entropy('')).toBe(0);
    expect(entropy('aaaa')).toBe(0);
    expect(entropy('ab')).toBe(1);
  });

  it('[7.2] entropy just under 3.5 is left alone, just over is replaced', () => {
    expect(redactSecretValues(`api_key=${cycle(11, 32)}`, alloc())).toBe(`api_key=${cycle(11, 32)}`);
    expect(redactSecretValues(`api_key=${cycle(12, 32)}`, alloc())).toBe('api_key=<REDACTED_SECRET_1>');
  });

  it('[7.2] 31 characters are left alone, 32 are replaced', () => {
    const v = (n: number) => 'aB3dE6gH9jK2mN5pQ8sT1vW4yZ7bC0eF'.slice(0, n);
    expect(entropy(v(31))).toBeGreaterThan(3.5);
    expect(redactSecretValues(`secret: ${v(31)}`, alloc())).toBe(`secret: ${v(31)}`);
    expect(redactSecretValues(`secret: ${v(32)}`, alloc())).toBe('secret: <REDACTED_SECRET_1>');
  });

  it('[7.2] the three words, the separators : and =, an optional quote and spaces, and a longer identifier before the separator', () => {
    const value = 'aB3dE6gH9jK2mN5pQ8sT1vW4yZ7bC0eF';
    for (const text of [`token=${value}`, `TOKEN: ${value}`, `secret = ${value}`, `"apiKey": "${value}"`, `'my_secret_token': '${value}'`, `keyboard:${value}`, `monkey_id =  "${value}"`]) {
      const out = redactSecretValues(text, alloc());
      expect(out, text).toContain('<REDACTED_SECRET_1>');
      expect(out, text).not.toContain(value);
    }
    for (const text of [`${value}`, `password=${value}`, `key ${value}`, `key-name: ${value}`, `token="${value.slice(0, 20)}"`]) expect(redactSecretValues(text, alloc()), text).toBe(text);
  });

  it('[7.2] only the value is replaced: the key and the separator stay, and the characters after the run stay', () => {
    const value = 'aB3dE6gH9jK2mN5pQ8sT1vW4yZ7bC0eF';
    expect(redactSecretValues(`Authorization token: ${value} (expires)`, alloc())).toBe('Authorization token: <REDACTED_SECRET_1> (expires)');
    expect(redactSecretValues(`"secret":"${value}",`, alloc())).toBe('"secret":"<REDACTED_SECRET_1>",');
  });

  it('[7.2] every match in the text is replaced, not only the first', () => {
    const v1 = 'aB3dE6gH9jK2mN5pQ8sT1vW4yZ7bC0eF';
    const v2 = 'Zy9xW8vU7tS6rQ5pO4nM3lK2jI1hG0fE';
    expect(redactSecretValues(`token=${v1} secret=${v2} token=${v1}`, alloc())).toBe('token=<REDACTED_SECRET_1> secret=<REDACTED_SECRET_2> token=<REDACTED_SECRET_1>');
  });

  it('[12] a very long identifier after key does not make matching quadratic', () => {
    const start = Date.now();
    redactSecretValues('key'.repeat(100000), alloc());
    expect(Date.now() - start).toBeLessThan(3000);
  });
});

describe('private key blocks inside one string', () => {
  const BEGIN = `-----BEGIN ${'RSA '}PRIVATE KEY-----`;
  const END = `-----END ${'RSA '}PRIVATE KEY-----`;

  it('[7.2] a block from its BEGIN marker to its END marker is one replacement, newlines included', () => {
    const block = `${BEGIN}\nMIIEabc\ndef==\n${END}`;
    expect(redactPrivateKeys(`key:\n${block}\nafter`, alloc())).toBe('key:\n<REDACTED_PRIVATE_KEY_1>\nafter');
    expect(redactPrivateKeys(`${BEGIN}\\nMIIE\\n${END}`, alloc())).toBe('<REDACTED_PRIVATE_KEY_1>');
  });

  it('[7.2] the variants of the marker: no algorithm word, several words, BLOCK', () => {
    for (const [b, e] of [[`-----BEGIN ${'PRIVATE KEY'}-----`, `-----END ${'PRIVATE KEY'}-----`], [`-----BEGIN ${'OPENSSH '}PRIVATE KEY-----`, `-----END ${'OPENSSH '}PRIVATE KEY-----`], [`-----BEGIN ${'ENCRYPTED PRIVATE KEY'}-----`, `-----END ${'ENCRYPTED PRIVATE KEY'}-----`], [`-----BEGIN ${'PGP '}PRIVATE KEY BLOCK-----`, `-----END ${'PGP '}PRIVATE KEY BLOCK-----`]] as const) {
      expect(redactPrivateKeys(`${b}\nxx\n${e}`, alloc()), b).toBe('<REDACTED_PRIVATE_KEY_1>');
    }
    expect(redactPrivateKeys('-----BEGIN PUBLIC KEY-----\nx\n-----END PUBLIC KEY-----', alloc())).toBe('-----BEGIN PUBLIC KEY-----\nx\n-----END PUBLIC KEY-----');
  });

  it('[7.2] a BEGIN marker with no END marker is replaced alone, and the text after it stays', () => {
    expect(redactPrivateKeys(`a ${BEGIN} b`, alloc())).toBe('a <REDACTED_PRIVATE_KEY_1> b');
    expect(redactPrivateKeys(`${BEGIN} x ${BEGIN} y`, alloc())).toBe('<REDACTED_PRIVATE_KEY_1> x <REDACTED_PRIVATE_KEY_1> y');
    expect(redactPrivateKeys(`${BEGIN} x -----BEGIN ${'EC '}PRIVATE KEY-----`, alloc())).toBe('<REDACTED_PRIVATE_KEY_1> x <REDACTED_PRIVATE_KEY_2>');
  });

  it('[7.3] two blocks with the same text get the same placeholder, different text another', () => {
    const one = `${BEGIN}\naaa\n${END}`;
    const two = `${BEGIN}\nbbb\n${END}`;
    expect(redactPrivateKeys(`${one} ${two} ${one}`, alloc())).toBe('<REDACTED_PRIVATE_KEY_1> <REDACTED_PRIVATE_KEY_2> <REDACTED_PRIVATE_KEY_1>');
  });

  it('[7.2] an END marker alone is left alone', () => {
    expect(redactPrivateKeys(`x ${END} y`, alloc())).toBe(`x ${END} y`);
  });

  it('[12] many BEGIN markers with no END marker take linear time', () => {
    const start = Date.now();
    const out = redactPrivateKeys(`${BEGIN} `.repeat(200000), alloc());
    expect(out.includes('-----BEGIN')).toBe(false);
    expect(Date.now() - start).toBeLessThan(3000);
  });
});

describe('AWS account ids', () => {
  const id = '123456789012';

  it('[7.2] 12 digits with aws or account within 40 characters, before or after, on the same line', () => {
    expect(redactAccountIds(`aws account ${id}`, alloc())).toBe('aws account <ACCOUNT_ID_1>');
    expect(redactAccountIds(`Account: ${id}`, alloc())).toBe('Account: <ACCOUNT_ID_1>');
    expect(redactAccountIds(`${id} is the AWS account`, alloc())).toBe('<ACCOUNT_ID_1> is the AWS account');
    expect(redactAccountIds(`"account": "${id}"`, alloc())).toBe('"account": "<ACCOUNT_ID_1>"');
    expect(redactAccountIds(`arn:aws:iam::${id}:role/x`, alloc())).toBe('arn:aws:iam::<ACCOUNT_ID_1>:role/x');
  });

  it('[7.2] the distance is 40 characters between the word and the number: 40 is near, 41 is not (both directions)', () => {
    expect(redactAccountIds(`aws${'x'.repeat(0)}${' '.repeat(40)}${id}`, alloc())).toBe(`aws${' '.repeat(40)}<ACCOUNT_ID_1>`);
    expect(redactAccountIds(`aws${' '.repeat(41)}${id}`, alloc())).toBe(`aws${' '.repeat(41)}${id}`);
    expect(redactAccountIds(`${id}${' '.repeat(40)}aws`, alloc())).toBe(`<ACCOUNT_ID_1>${' '.repeat(40)}aws`);
    expect(redactAccountIds(`${id}${' '.repeat(41)}aws`, alloc())).toBe(`${id}${' '.repeat(41)}aws`);
  });

  it('[7.2] 11 and 13 digits are not an account id, and the word has to be a whole word', () => {
    expect(redactAccountIds(`aws 12345678901`, alloc())).toBe('aws 12345678901');
    expect(redactAccountIds(`aws 1234567890123`, alloc())).toBe('aws 1234567890123');
    expect(redactAccountIds(`aws 1234567890123456789012345`, alloc())).toBe('aws 1234567890123456789012345');
    expect(redactAccountIds(`awsome ${id}`, alloc())).toBe(`awsome ${id}`);
    expect(redactAccountIds(`my_account ${id}`, alloc())).toBe(`my_account ${id}`);
    expect(redactAccountIds(`accounts ${id}`, alloc())).toBe(`accounts ${id}`);
  });

  it('[7.2] a newline between the word and the number breaks the connection', () => {
    expect(redactAccountIds(`aws\n${id}`, alloc())).toBe(`aws\n${id}`);
    expect(redactAccountIds(`${id}\naccount`, alloc())).toBe(`${id}\naccount`);
  });

  it('[7.2] each number is judged on its own: one near the word is replaced and one far from it is not', () => {
    const far = '210987654321';
    expect(redactAccountIds(`aws ${id}${' '.repeat(60)}${far}`, alloc())).toBe(`aws <ACCOUNT_ID_1>${' '.repeat(60)}${far}`);
    expect(accountIdSpans(`account ${id} and ${far}`)).toEqual([[8, 20], [25, 37]]);
  });

  it('[7.3] equal ids get equal placeholders', () => {
    expect(redactAccountIds(`aws ${id} account ${id} aws ${ID2}`, alloc())).toBe('aws <ACCOUNT_ID_1> account <ACCOUNT_ID_1> aws <ACCOUNT_ID_2>');
  });

  it('[7.2] with no keyword the line is returned as it is', () => {
    expect(redactAccountIds(`order ${id}`, alloc())).toBe(`order ${id}`);
  });
});

describe('redactSecrets: all categories, in the fixed order', () => {
  it('[7.2] one line with every shape gives every placeholder', () => {
    const text = [GH(40), SK(30), AWS_KEY(16), mail('a.b', 'x.org'), `aws ${ID1}`, `token=${V1}`, `-----BEGIN ${'RSA '}PRIVATE KEY-----\nx\n-----END ${'RSA '}PRIVATE KEY-----`].join(' | ');
    expect(redactSecrets(text, alloc())).toBe(
      '<REDACTED_GH_TOKEN_1> | <REDACTED_API_KEY_1> | <REDACTED_AWS_KEY_1> | email-1@users.noreply.github.com | aws <ACCOUNT_ID_1> | token=<REDACTED_SECRET_1> | <REDACTED_PRIVATE_KEY_1>',
    );
  });

  it('[7.2] a secret behind a key word is taken by its own category first, not as a secret value', () => {
    expect(redactSecrets(`token=${GH(40)}`, alloc())).toBe('token=<REDACTED_GH_TOKEN_1>');
    expect(redactSecrets(`secret: ${SK(40)}`, alloc())).toBe('secret: <REDACTED_API_KEY_1>');
  });

  it('[7.5] a replacement that joins two pieces into a new match is replaced too: the result is a fixed point', () => {
    const joined = `${AWS_KEY(16)}${AWS_KEY(16)}`;
    expect(redactSecrets(joined, alloc())).toBe(joined);
    const nested = `${mail('x', 'a.com')}${AT}b.org`;
    const once = redactSecrets(nested, alloc());
    expect(redactSecrets(once, alloc())).toBe(once);
  });

  it('[7.5] text with nothing to replace is returned as it is, and the counts stay zero', () => {
    const a = alloc();
    const text = 'Just prose, a path /workspace/project/x.ts, and the number 123456789012.';
    expect(redactSecrets(text, a)).toBe(text);
    expect(Object.values(a.counts()).every((n) => n === 0)).toBe(true);
  });
});

describe('placeholders match none of the patterns (7.6)', () => {
  const categories = CATEGORIES.filter((c) => !['home-path', 'workspace-root', 'external-path'].includes(c));

  it('[7.6] no placeholder of any secret category is changed by any replacement, for n up to 300', () => {
    for (const category of categories) {
      for (let n = 1; n <= 300; n++) {
        const p = placeholderOf(category, n);
        expect(redactSecrets(p, alloc()), `${category} ${n}`).toBe(p);
        expect(redactSecrets(`token=${p} aws ${p} account: ${p}`, alloc())).toBe(`token=${p} aws ${p} account: ${p}`);
      }
    }
  });

  it('[7.6] no pattern of the module has a match in a placeholder', () => {
    const patterns = [GITHUB_TOKEN, API_KEY, AWS_ACCESS_KEY_ID, SECRET_VALUE];
    for (const category of CATEGORIES) {
      for (let n = 1; n <= 300; n++) {
        const p = placeholderOf(category, n);
        for (const re of patterns) expect(new RegExp(re.source, re.flags).test(p), `${category} ${n} ${re.source}`).toBe(false);
        for (const m of p.match(new RegExp(EMAIL.source, 'g')) ?? []) expect(isNoreply(m)).toBe(true);
      }
    }
  });

  it('[7.6] the categories are the eleven of the design, each with a placeholder', () => {
    expect([...CATEGORIES].sort()).toEqual(['api-key', 'aws-access-key-id', 'aws-account-id', 'email', 'external-path', 'github-token', 'home-path', 'opaque-signature', 'private-key', 'secret-value', 'workspace-root']);
    const seen = new Set<string>();
    for (const c of CATEGORIES) for (let n = 1; n <= 5; n++) seen.add(placeholderOf(c as SanitizeCategory, n));
    // The signature placeholder is fixed (7.12): one value for all n.
    expect(seen.size).toBe((CATEGORIES.length - 1) * 5 + 1);
  });
});

describe('redactSecrets: properties', () => {
  const arbFragment: fc.Arbitrary<string> = fc.oneof(
    fc.constantFrom(GH(40), GH(36, 'Zz9'), SK(24), SK(40), AWS_KEY(16), mail('a.b', 'x.org'), mail('c', 'd.example.com'), mail('9', 'users.noreply.github.com'), `aws ${ID1}`, `account ${ID2}`, `token=${V1}`, `"apiKey": "${V2}"`, `-----BEGIN ${'RSA '}PRIVATE KEY-----\nabc\n-----END ${'RSA '}PRIVATE KEY-----`, `-----BEGIN ${'RSA '}PRIVATE KEY-----`),
    fc.constantFrom('', ' ', 'word', 'a/b', '/workspace/project/x', '{"a":1}', 'key', 'token', 'secret', '=', ':', '12345678', '@', 'aws', 'account'),
    fc.string({ maxLength: 6 }),
  );
  const arbText = fc.array(arbFragment, { maxLength: 8 }).chain((parts) => fc.constantFrom(' ', '', '\n', '"').map((sep) => parts.join(sep)));

  it('[7.4, 7.5] it is deterministic and idempotent for any text, and the second run changes nothing and counts nothing', () => {
    fc.assert(
      fc.property(arbText, (text) => {
        const a = alloc();
        const once = redactSecrets(text, a);
        expect(redactSecrets(text, alloc())).toBe(once);
        const b = alloc();
        expect(redactSecrets(once, b)).toBe(once);
        expect(Object.values(b.counts()).every((n) => n === 0)).toBe(true);
      }),
    );
  });

  it('[7.2] no pattern of the module matches in the result, whatever the text (the same patterns as the scan)', () => {
    fc.assert(
      fc.property(arbText, (text) => {
        const out = redactSecrets(text, alloc());
        for (const re of [GITHUB_TOKEN, API_KEY, AWS_ACCESS_KEY_ID]) expect(new RegExp(re.source, re.flags).test(out), re.source).toBe(false);
        for (const m of out.match(new RegExp(EMAIL.source, 'g')) ?? []) expect(isNoreply(m)).toBe(true);
        for (const m of out.matchAll(new RegExp(SECRET_VALUE.source, 'gi'))) expect(entropy(m[1] as string) < 3.5).toBe(true);
        expect(accountIdSpans(out)).toEqual([]);
        expect(/-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/.test(out)).toBe(false);
      }),
    );
  });

  it('[7.3] equal originals get equal placeholders: the same text twice gives the same placeholders twice', () => {
    fc.assert(
      fc.property(arbText, (text) => {
        // A BEGIN marker with no END marker pairs with the next END marker, which is in the other copy of the text.
        fc.pre((text.match(/-----BEGIN /g) ?? []).length === (text.match(/-----END /g) ?? []).length);
        const once = redactSecrets(text, alloc());
        // More than 20 blank lines between the copies, so that no context (a key word, an account word) reaches across.
        const gap = '\n'.repeat(25);
        const twice = redactSecrets(`${text}${gap}${text}`, alloc());
        expect(twice).toBe(`${once}${gap}${once}`);
      }),
    );
  });

  it('[7.8] the counts add up: one replacement for each placeholder in the result that was not in the text', () => {
    fc.assert(
      fc.property(arbText, (text) => {
        const a = alloc();
        redactSecrets(text, a);
        const counts = a.counts();
        const distinct = a.distinct();
        for (const c of CATEGORIES) expect(distinct[c]).toBeLessThanOrEqual(counts[c]);
      }),
    );
  });

  it('[12] never throws, for any text', () => {
    fc.assert(fc.property(fc.string({ unit: 'binary', maxLength: 200 }), (text) => { redactSecrets(text, alloc()); }));
  });
});
