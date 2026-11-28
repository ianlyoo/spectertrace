// Small CSS inspection helpers that work on strings, so that a test can feed them defective CSS.

export interface CssRule {
  readonly selector: string;
  readonly body: string;
  // The at-rule preludes around the rule, outermost first, for example "media (max-width: 719px)".
  readonly context: readonly string[];
}

const stripComments = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');

export function parseRules(css: string): CssRule[] {
  const src = stripComments(css);
  const rules: CssRule[] = [];
  const walk = (start: number, end: number, context: readonly string[]): void => {
    let i = start;
    while (i < end) {
      const open = src.indexOf('{', i);
      if (open === -1 || open >= end) break;
      const prelude = src.slice(i, open).trim();
      let depth = 1;
      let j = open + 1;
      while (j < end && depth > 0) {
        if (src[j] === '{') depth += 1;
        else if (src[j] === '}') depth -= 1;
        j += 1;
      }
      if (prelude.startsWith('@')) walk(open + 1, j - 1, [...context, prelude.slice(1)]);
      else rules.push({ selector: prelude, body: src.slice(open + 1, j - 1), context });
      i = j;
    }
  };
  walk(0, src.length, []);
  return rules;
}

const isReducedMotion = (r: CssRule): boolean => r.context.some((c) => /^media\b.*prefers-reduced-motion\s*:\s*no-preference/.test(c));

// 11.9: every `outline: none` has a replacement in the same rule, and a :focus-visible rule has a visible outline.
export function checkFocus(css: string): string[] {
  const problems: string[] = [];
  const rules = parseRules(css);
  for (const r of rules) {
    if (/(^|;|\s)outline\s*:\s*(none|0)\s*(;|$|!)/.test(r.body) && !/box-shadow\s*:|border\s*:/.test(r.body)) {
      problems.push(`outline removed without replacement in "${r.selector}"`);
    }
  }
  const focus = rules.filter((r) => /:focus-visible/.test(r.selector));
  if (focus.length === 0) problems.push('no :focus-visible rule');
  else if (!focus.some((r) => /outline\s*:\s*(?!none|0)\S/.test(r.body))) problems.push(':focus-visible rule has no visible outline');
  return problems;
}

// Motion only inside `prefers-reduced-motion: no-preference`.
export function checkMotion(css: string): string[] {
  const problems: string[] = [];
  for (const r of parseRules(css)) {
    if (/(^|[;\s])(transition|animation)(-[a-z-]+)?\s*:/.test(r.body) && !isReducedMotion(r)) problems.push(`motion outside the reduced-motion block in "${r.selector}"`);
    if (r.context.some((c) => /^(-webkit-)?keyframes\b/.test(c)) && !r.context.some((c) => /prefers-reduced-motion/.test(c))) problems.push(`keyframes outside the reduced-motion block in "${r.selector}"`);
  }
  return problems;
}

// 11.7: a rule at the narrow breakpoint (max-width 719px, which is "below 720 px") stacks the editors, and one turns table rows into cards.
export function checkNarrow(css: string): string[] {
  const problems: string[] = [];
  const narrow = parseRules(css).filter((r) => r.context.some((c) => /^media\b.*max-width\s*:\s*719px/.test(c)));
  if (narrow.length === 0) problems.push('no rule at max-width: 719px');
  if (!narrow.some((r) => /editors/.test(r.selector) && /grid-template-columns\s*:\s*minmax\(0,\s*1fr\)|grid-template-columns\s*:\s*1fr/.test(r.body))) problems.push('the editors do not stack at the narrow breakpoint');
  if (!narrow.some((r) => /tr\b/.test(r.selector) && /display\s*:\s*grid/.test(r.body))) problems.push('table rows do not become cards at the narrow breakpoint');
  return problems;
}

export function checkSticky(css: string): string[] {
  const hit = parseRules(css).some((r) => /strip/.test(r.selector) && /position\s*:\s*sticky/.test(r.body) && /bottom\s*:\s*0/.test(r.body));
  return hit ? [] : ['the strip is not sticky at the bottom'];
}

// 2.4: no URL to another origin, no @import.
export function checkNoRemote(css: string): string[] {
  const src = stripComments(css);
  const problems: string[] = [];
  if (/@import/i.test(src)) problems.push('@import');
  if (/(https?:)?\/\/[\w.-]+/.test(src.replace(/url\(\s*(['"]?)data:[^)]*\)/g, ''))) problems.push('a URL of another origin');
  return problems;
}

export const decl = (body: string, prop: string): string | null => {
  const m = new RegExp(`(?:^|[;\\s])${prop}\\s*:\\s*([^;]+)`).exec(body);
  return m === null ? null : (m[1] as string).trim();
};

// content-visibility and contain-intrinsic-size on rows.
export function checkRowContainment(css: string): string[] {
  const hit = parseRules(css).some((r) => /\btr\b/.test(r.selector) && decl(r.body, 'content-visibility') === 'auto' && decl(r.body, 'contain-intrinsic-size') !== null);
  return hit ? [] : ['rows have no content-visibility: auto with contain-intrinsic-size'];
}

function channel(v: number): number {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

export function contrast(fg: string, bg: string): number {
  const [a, b] = [luminance(fg), luminance(bg)].sort((x, y) => y - x) as [number, number];
  return (a + 0.05) / (b + 0.05);
}

export interface Pair {
  readonly name: string;
  readonly fg: string;
  readonly bg: string;
}

export function readPairs(css: string): Pair[] {
  const out: Pair[] = [];
  for (const m of stripComments(css).matchAll(/(--pair-(?:text|indicator)-[\w-]+)\s*:\s*(#[0-9a-fA-F]{6})\s+(#[0-9a-fA-F]{6})\s*;/g)) {
    out.push({ name: m[1] as string, fg: m[2] as string, bg: m[3] as string });
  }
  return out;
}

// Text pairs need 4.5:1, indicator pairs 3:1.
export function checkContrast(css: string): string[] {
  return readPairs(css).flatMap((p) => {
    const need = p.name.startsWith('--pair-text-') ? 4.5 : 3;
    const got = contrast(p.fg, p.bg);
    return got >= need ? [] : [`${p.name}: ${got.toFixed(2)} is below ${need}`];
  });
}
