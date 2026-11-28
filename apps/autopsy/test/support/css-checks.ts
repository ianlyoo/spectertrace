/** Small CSS inspection helpers that work on strings, so tests can feed defective CSS. */

export interface Rule {
  selector: string;
  body: string;
  /** Enclosing at-rule preludes, outermost first, e.g. "media (prefers-reduced-motion: no-preference)". */
  context: string[];
}

const stripComments = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');

export function parseRules(css: string): Rule[] {
  const src = stripComments(css);
  const rules: Rule[] = [];
  const walk = (start: number, end: number, context: string[]): void => {
    let i = start;
    while (i < end) {
      const open = src.indexOf('{', i);
      if (open === -1 || open >= end) break;
      const prelude = src.slice(i, open).trim();
      let depth = 1;
      let j = open + 1;
      while (j < end && depth > 0) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}') depth--;
        j++;
      }
      const inner = src.slice(open + 1, j - 1);
      if (prelude.startsWith('@')) walk(open + 1, j - 1, [...context, prelude.slice(1)]);
      else rules.push({ selector: prelude, body: inner, context });
      i = j;
    }
  };
  walk(0, src.length, []);
  return rules;
}

const isReducedMotion = (r: Rule): boolean =>
  r.context.some((c) => /^media\b.*prefers-reduced-motion\s*:\s*no-preference/.test(c));

/** The selector of the heading that a script focuses and that is not a tab stop (11.9). */
export const PROGRAMMATIC_FOCUS_ONLY = '#summary-heading:focus-visible';

/** 11.2: every `outline: none|0` has an outline replacement (box-shadow or border) in the same rule, and a :focus-visible rule with a visible outline exists. */
export function checkFocus(css: string): string[] {
  const problems: string[] = [];
  const rules = parseRules(css);
  for (const r of rules) {
    // The one element that only a script focuses (11.9) is exempt: it is not a tab stop.
    if (r.selector.trim() === PROGRAMMATIC_FOCUS_ONLY) continue;
    if (/(^|;|\s)outline\s*:\s*(none|0)\s*(;|$|!)/.test(r.body) || /outline-style\s*:\s*none/.test(r.body)) {
      if (!/box-shadow\s*:|border\s*:/.test(r.body)) problems.push(`outline removed without replacement in "${r.selector}"`);
    }
  }
  const fv = rules.filter((r) => /:focus-visible/.test(r.selector));
  if (fv.length === 0) problems.push('no :focus-visible rule');
  else if (!fv.some((r) => /outline\s*:\s*(?!none|0)\S/.test(r.body))) problems.push(':focus-visible rule has no visible outline');
  return problems;
}

/** 11.8: transition/animation declarations only inside the prefers-reduced-motion: no-preference block. */
export function checkMotion(css: string): string[] {
  const problems: string[] = [];
  for (const r of parseRules(css)) {
    if (/(^|[;\s])(transition|animation)(-[a-z-]+)?\s*:/.test(r.body) && !isReducedMotion(r)) {
      problems.push(`motion outside reduced-motion block in "${r.selector}"`);
    }
    if (r.context.some((c) => /^(keyframes|-webkit-keyframes)\b/.test(c))) problems.push(`keyframes outside reduced-motion in "${r.selector}"`);
  }
  return problems;
}

const decl = (body: string, prop: string): string | null => {
  const m = new RegExp(`(?:^|[;\\s])${prop}\\s*:\\s*([^;]+)`).exec(body);
  return m ? m[1]!.trim() : null;
};

/** Resolve `var(--x)` using :root custom properties found in `tokens`. */
export function customProps(css: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const r of parseRules(css)) {
    if (r.selector !== ':root') continue;
    for (const m of r.body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);?/g)) map.set(m[1]!, m[2]!.trim());
  }
  return map;
}

const toPx = (value: string | null, props: Map<string, string>): number | null => {
  if (value === null) return null;
  const v = /^var\((--[\w-]+)\)$/.exec(value);
  const resolved = v ? props.get(v[1]!) ?? null : value;
  const m = resolved ? /^(\d+(?:\.\d+)?)px$/.exec(resolved) : null;
  return m ? Number(m[1]) : null;
};

/** 10.5: some `.target` rule sets min-width and min-height of at least 44px. */
export function checkTarget(css: string, tokens: string = css): string[] {
  const props = customProps(tokens);
  const rules = parseRules(css).filter((r) => r.selector.split(',').some((s) => s.trim() === '.target'));
  if (rules.length === 0) return ['no .target rule'];
  const ok = rules.some((r) => {
    const w = toPx(decl(r.body, 'min-width') ?? decl(r.body, 'width'), props);
    const h = toPx(decl(r.body, 'min-height') ?? decl(r.body, 'height'), props);
    return w !== null && h !== null && w >= 44 && h >= 44;
  });
  return ok ? [] : ['.target rule lacks 44px width and height'];
}

/** 10.8: the raw view rule wraps long lines. */
export function checkRawWrap(css: string): string[] {
  const rules = parseRules(css).filter((r) => /\.raw-view\b/.test(r.selector));
  if (rules.length === 0) return ['no raw view rule'];
  const ok = rules.some((r) => decl(r.body, 'white-space') === 'pre-wrap' && /^anywhere\b/.test(decl(r.body, 'overflow-wrap') ?? ''));
  return ok ? [] : ['raw view rule does not use pre-wrap and overflow-wrap: anywhere'];
}

/** 11.6: token pair list. */
export interface Pair {
  name: string;
  fg: string;
  bg: string;
  min: number;
}

export function readPairs(tokens: string): Pair[] {
  const pairs: Pair[] = [];
  for (const [name, value] of customProps(tokens)) {
    const kind = /^--pair-(text|indicator)-/.exec(name)?.[1];
    if (!kind) continue;
    const m = /^(#[0-9a-fA-F]{6})\s+(#[0-9a-fA-F]{6})$/.exec(value);
    if (!m) throw new Error(`${name}: expected "<fg hex> <bg hex>", got "${value}"`);
    pairs.push({ name, fg: m[1]!, bg: m[2]!, min: kind === 'text' ? 4.5 : 3 });
  }
  return pairs;
}

export function luminance(hex: string): number {
  const ch = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

export function checkContrast(tokens: string): string[] {
  const pairs = readPairs(tokens);
  if (pairs.length === 0) return ['no contrast pairs'];
  return pairs.filter((p) => contrast(p.fg, p.bg) < p.min).map((p) => `${p.name} ${contrast(p.fg, p.bg).toFixed(2)} < ${p.min}`);
}

/** 10.9: the visual-system bans. `css` is app.css; colours belong in tokens.css only. */
export function checkBans(css: string): string[] {
  const problems: string[] = [];
  const rules = parseRules(css);
  for (const r of rules) {
    const where = `"${r.selector}"`;
    if (/gradient\s*\(/.test(r.body)) problems.push(`gradient in ${where}`);
    if (/(^|[;\s])(backdrop-filter|filter)\s*:/.test(r.body)) problems.push(`filter in ${where}`);
    for (const m of r.body.matchAll(/box-shadow\s*:\s*([^;]+)/g)) {
      for (const one of m[1]!.split(/,(?![^(]*\))/)) {
        const parts = one.replace(/\binset\b/, '').trim().split(/\s+/);
        const blur = parts[2] ?? '0';
        if (!/^0(px)?$/.test(blur)) problems.push(`blurred box-shadow in ${where}`);
      }
    }
    for (const m of r.body.matchAll(/border-(left|right|top|bottom)\s*:\s*(\d+(?:\.\d+)?)px/g)) {
      if (Number(m[2]) > 1) problems.push(`one-sided border wider than 1px in ${where}`);
    }
    for (const m of r.body.matchAll(/border-(left|right|top|bottom)-width\s*:\s*(\d+(?:\.\d+)?)px/g)) {
      if (Number(m[2]) > 1) problems.push(`one-sided border wider than 1px in ${where}`);
    }
    if (/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/.test(r.body)) problems.push(`colour literal in ${where}`);
    const family = /font-family\s*:\s*([^;]+)/.exec(r.body)?.[1]?.trim();
    if (family !== undefined && !/^var\(--font-(body|mono)\)$/.test(family)) problems.push(`font-family outside tokens in ${where}`);
  }
  return problems;
}

/** 11.2, 10.10: the focus ring is a 2 px accent outline with a 2 px offset. */
export function checkFocusRing(css: string): string[] {
  const fv = parseRules(css).filter((r) => /:focus-visible/.test(r.selector) && !/:focus-within|\.|\[/.test(r.selector.replace(/:focus-visible/g, '')));
  const ok = fv.some(
    (r) =>
      /outline\s*:\s*(var\(--size-ring\)|2px)\s+solid\s+var\(--color-accent\)/.test(r.body) && /outline-offset\s*:\s*2px/.test(r.body),
  );
  return ok ? [] : ['focus ring is not 2px solid accent with offset 2px'];
}

/** 10.10: browser surfaces are themed. */
export function checkSurfaces(css: string): string[] {
  const problems: string[] = [];
  const all = parseRules(css);
  const has = (selector: RegExp, prop: RegExp) => all.some((r) => selector.test(r.selector) && prop.test(r.body));
  if (!has(/::selection/, /background/)) problems.push('no ::selection');
  if (!has(/::placeholder/, /color/)) problems.push('no ::placeholder');
  if (!has(/^body$|^:root$|^html$/, /caret-color/)) problems.push('no caret-color');
  if (!has(/::-webkit-scrollbar-thumb|^body$|^html$/, /scrollbar-color|background/)) problems.push('no scrollbar theme');
  if (!has(/^button/, /appearance\s*:\s*none/)) problems.push('buttons keep the native look');
  if (!has(/^button|select/, /appearance\s*:\s*none/)) problems.push('selects keep the native look');
  return problems;
}

/** 10.9: a style file of Autopsy never names the other app. */
export function checkIndependence(css: string): string[] {
  return /wards/i.test(css) ? ['a style file mentions wards'] : [];
}

/** 10.9: colours are defined in tokens.css only, and every `var(--x)` in app.css resolves. */
export function checkTokenUse(css: string, tokens: string): string[] {
  const props = customProps(tokens);
  // A custom property that app.css declares itself (a per-component alias of tokens) is allowed.
  const local = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]!));
  const problems: string[] = [];
  for (const m of css.matchAll(/var\((--[\w-]+)/g)) if (!props.has(m[1]!) && !local.has(m[1]!)) problems.push(`unknown token ${m[1]}`);
  return [...new Set(problems)];
}
