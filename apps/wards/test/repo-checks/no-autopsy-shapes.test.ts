import { describe, expect, it } from 'vitest';
import { listFiles, readText, SOURCE_EXTENSIONS, stripComments } from './tree';

const WORDS = /scrubber|cursor|drawer|timeline|marker|trail/i;

// Names, labels and file names that belong to Autopsy's shape (11.2). `src/core.ts` is the facade of Core's names, so
// it is not read. Variables are not labels, so only what the page can show or name is checked: file names, declared
// components, string literals, JSX text and CSS class names.
export function findAutopsyShapes(file: string, source: string): string[] {
  const found: string[] = [];
  const base = file.split('/').pop() ?? file;
  if (WORDS.test(base)) found.push(`file name ${base}`);
  const code = stripComments(source);
  if (file.endsWith('.css')) {
    for (const m of code.matchAll(/[.#]([\w-]+)/g)) if (WORDS.test(m[1] as string) && !/^\d/.test(m[1] as string)) found.push(`selector ${m[1]}`);
    return found;
  }
  for (const m of code.matchAll(/\b(?:function|class|const)\s+([A-Z]\w*)/g)) if (WORDS.test(m[1] as string)) found.push(`component ${m[1]}`);
  for (const m of code.matchAll(/(['"`])((?:\\.|(?!\1)[^\\\n])*)\1/g)) if (WORDS.test(m[2] as string)) found.push(`label ${m[2]}`);
  for (const m of code.matchAll(/>([^<>{}=;]+)</g)) if (WORDS.test(m[1] as string)) found.push(`text ${m[1]}`);
  return found;
}

describe('[11.2] Wards is not Autopsy', () => {
  it('[11.2] defective names fail', () => {
    expect(findAutopsyShapes('src/ui/Scrubber.tsx', '')).not.toEqual([]);
    expect(findAutopsyShapes('src/ui/a.tsx', 'export function EventDrawer() {}')).not.toEqual([]);
    expect(findAutopsyShapes('src/ui/a.tsx', "const l = 'Timeline';")).not.toEqual([]);
    expect(findAutopsyShapes('src/ui/a.tsx', '<h2>Marker row</h2>')).not.toEqual([]);
    expect(findAutopsyShapes('src/styles/a.css', '.trail-cell { color: red; }')).not.toEqual([]);
  });

  it('[11.2] ordinary code passes', () => {
    expect(findAutopsyShapes('src/model/recorded.ts', 'export function recordedOf(trailAll: readonly string[]) { return trailAll; }')).toEqual([]);
    expect(findAutopsyShapes('src/styles/a.css', '.row { cursor: pointer; }')).toEqual([]);
    expect(findAutopsyShapes('src/ui/Strip.tsx', "export function Strip() { return <div class=\"strip\">outcome unknown from here</div>; }")).toEqual([]);
  });

  it('[11.2] the real src/ passes', () => {
    const files = listFiles('src', SOURCE_EXTENSIONS).filter((f) => f !== 'src/core.ts');
    expect(files.flatMap((f) => findAutopsyShapes(f, readText(f)).map((p) => `${f}: ${p}`))).toEqual([]);
  });
});
