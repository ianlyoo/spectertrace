// The one icon set of the visual system (design 5.1, 11.15): inline SVG on a 16 px grid, one stroke width (set once in
// tokens.css as --size-icon-stroke and applied by `.icon`), no fill, round caps, `currentColor`. Icons are decoration:
// the word next to them names the thing, so every icon is `aria-hidden`.
import type { JSX } from 'preact';

export type IconName = 'check' | 'question' | 'deny' | 'clock' | 'dots' | 'ring' | 'chevron' | 'caret' | 'copy' | 'upload' | 'flag' | 'mark' | 'close';

const DRAWINGS: Record<IconName, JSX.Element> = {
  check: <path d="M3.5 8.5l3 3 6-7" />,
  question: (
    <>
      <path d="M5.9 6.1a2.2 2.2 0 1 1 3.4 1.8c-.8.5-1.3 1-1.3 1.9" />
      <path d="M8 12.3h.01" />
    </>
  ),
  deny: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="M5.9 5.9l4.2 4.2M10.1 5.9l-4.2 4.2" />
    </>
  ),
  clock: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 4.8V8l2 1.5" />
    </>
  ),
  dots: (
    <>
      <circle cx="3.6" cy="8" r="1" />
      <circle cx="8" cy="8" r="1" />
      <circle cx="12.4" cy="8" r="1" />
    </>
  ),
  ring: <circle cx="8" cy="8" r="5.5" />,
  chevron: <path d="M4 6.2l4 4 4-4" />,
  caret: <path d="M4 10.2l4-4 4 4" />,
  copy: (
    <>
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
      <path d="M10.5 3.5h-6a1 1 0 0 0-1 1v6" />
    </>
  ),
  upload: <path d="M8 10.5V3M5 5.8l3-3 3 3M3 13h10" />,
  flag: <path d="M4 14V2.5M4 3h8l-1.6 2.8L12 8.6H4" />,
  mark: (
    <>
      <path d="M8 1.8l5 1.8v4c0 3-2.2 5-5 6.2-2.8-1.2-5-3.2-5-6.2v-4z" />
      <circle cx="8" cy="7.6" r="1.6" />
    </>
  ),
  close: <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />,
};

export function Icon({ name, class: className }: { readonly name: IconName; readonly class?: string }) {
  return (
    <svg class={className === undefined ? 'icon' : `icon ${className}`} data-icon={name} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      {DRAWINGS[name]}
    </svg>
  );
}

// The model names a verdict's glyph (`CellView.glyph`, verdict.ts); this table says which drawing that name stands for.
const FOR_GLYPH: Readonly<Record<string, IconName>> = {
  'glyph-tick': 'check',
  'glyph-question': 'question',
  'glyph-square-filled': 'deny',
  'glyph-cross': 'deny',
  'glyph-diamond': 'dots',
  'glyph-circle-open': 'clock',
  'glyph-dash': 'ring',
};

export const iconForGlyph = (glyph: string): IconName => FOR_GLYPH[glyph] ?? 'ring';

export function VerdictIcon({ glyph }: { readonly glyph: string }) {
  return <Icon name={iconForGlyph(glyph)} />;
}
