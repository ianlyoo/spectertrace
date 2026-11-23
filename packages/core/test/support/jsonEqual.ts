// Strict structural equality for plain JSON-like data. Private to tests.
//
// Why not toStrictEqual: it compares `.constructor` as a type check, so two equal objects that both hold an own
// key named `constructor` (a legal JSON key, and one the generators produce on purpose) are reported different.
// Why not toEqual: it treats a missing key and a key holding `undefined` as equal, which hides exactly the
// loss a serialization round trip (1.10) must not have.
//
// Rules: primitives compare with Object.is (so -0 differs from 0, NaN equals NaN); arrays compare by length and
// element; plain objects compare by their own enumerable keys and values; anything else is only equal to itself.

function isPlain(v: object): boolean {
  const proto: unknown = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

export function jsonEqual(a: unknown, b: unknown): boolean {
  const stack: [unknown, unknown][] = [[a, b]];
  while (stack.length > 0) {
    const [x, y] = stack.pop() as [unknown, unknown];
    if (Object.is(x, y)) continue;
    if (typeof x !== 'object' || typeof y !== 'object' || x === null || y === null) return false;
    const xArray = Array.isArray(x);
    if (xArray !== Array.isArray(y)) return false;
    if (xArray) {
      const xs = x as unknown[];
      const ys = y as unknown[];
      if (xs.length !== ys.length) return false;
      for (let i = 0; i < xs.length; i++) {
        if (i in xs !== i in ys) return false;
        stack.push([xs[i], ys[i]]);
      }
      continue;
    }
    if (!isPlain(x) || !isPlain(y)) return false;
    const xKeys = Object.keys(x);
    const yKeys = Object.keys(y);
    if (xKeys.length !== yKeys.length) return false;
    for (const key of xKeys) {
      if (!Object.hasOwn(y, key)) return false;
      stack.push([(x as Record<string, unknown>)[key], (y as Record<string, unknown>)[key]]);
    }
  }
  return true;
}
