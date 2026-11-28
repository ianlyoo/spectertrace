// Authored inline icons: a 16 by 16 grid, one stroke width, no fill. An icon that stands alone has an accessible name.
import type { IconName } from '../session/tones';

export const ICON_STROKE = 1.5;

const SHIELD = 'M8 2l5 2v4c0 3-2.2 5-5 6-2.8-1-5-3-5-6V4z';
const CIRCLE = 'M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z';

export const ICON_PATHS: Record<IconName, readonly string[]> = {
  prompt: ['M3 4l4 4-4 4', 'M9 12h4'],
  message: ['M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z'],
  thought: [CIRCLE, 'M5.5 8h.01M8 8h.01M10.5 8h.01'],
  'tool-call': ['M3 8h8', 'M8 4.5L11.5 8 8 11.5'],
  'tool-result': ['M13 8H5', 'M8 4.5L4.5 8 8 11.5'],
  request: [SHIELD, 'M8 5.8v2.7', 'M8 10.6h.01'],
  'outcome-accept': [SHIELD, 'M5.8 8l1.6 1.6 3.1-3.1'],
  'outcome-reject': [SHIELD, 'M6.2 6.2l3.6 3.6', 'M9.8 6.2L6.2 9.8'],
  'outcome-nobody': [SHIELD, 'M6 8h4'],
  hook: ['M9.5 2.5v7a3 3 0 1 1-6 0', 'M2 8l1.5 1.5L5 8'],
  usage: ['M3 13V8', 'M8 13V3', 'M13 13V6'],
  turn: ['M5 2.5v11', 'M5 3.5h7l-1.5 2.5L12 8.5H5'],
  unrecognized: ['M8 2.5l6 10.5H2z', 'M8 6.8v2.9', 'M8 11.5h.01'],
  user: ['M8 8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z', 'M3 13.5c.5-2.6 2.5-4 5-4s4.5 1.4 5 4'],
  agent: ['M4 5.5h8v6H4z', 'M8 3v2.5', 'M6.3 8.5h.01M9.7 8.5h.01'],
  policy: ['M4 2.5h8v11H4z', 'M6 6h4M6 8.5h4M6 11h2'],
  nobody: [CIRCLE, 'M4.1 4.1l7.8 7.8'],
  unknown: [CIRCLE, 'M6.4 6.5a1.8 1.8 0 1 1 2.7 1.5c-.6.3-1.1.7-1.1 1.4', 'M8 11.4h.01'],
  mark: ['M7 2.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9z', 'M10.3 10.3l3.2 3.2', 'M4.8 7h4.4'],
  open: ['M2.5 5h4l1.2 1.5h5.8v6.5h-11z'],
  chevron: ['M4 6l4 4 4-4'],
  'chevron-left': ['M10 3.5L5.5 8l4.5 4.5'],
  'chevron-right': ['M6 3.5L10.5 8 6 12.5'],
  copy: ['M5.5 5.5h7.5v8H5.5z', 'M3 10.5v-8h7.5'],
  check: ['M3.5 8.5l3 3 6-6.5'],
  external: ['M6.5 3.5h-3v9h9v-3', 'M9 2.5h4.5V7', 'M13.5 2.5l-6 6'],
  source: ['M6 4L2.5 8 6 12', 'M10 4l3.5 4L10 12'],
  target: [CIRCLE, 'M8 6.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6z'],
};

export interface IconProps {
  readonly name: IconName;
  /** Gives the icon an accessible name. Without it the icon is decorative and hidden from assistive technology. */
  readonly label?: string;
  readonly class?: string;
}

export function Icon({ name, label, class: cls }: IconProps) {
  const paths = ICON_PATHS[name];
  return (
    <svg
      class={cls === undefined ? 'icon' : `icon ${cls}`}
      viewBox="0 0 16 16"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      stroke-width={ICON_STROKE}
      stroke-linecap="round"
      stroke-linejoin="round"
      data-icon={name}
      {...(label === undefined ? { 'aria-hidden': 'true', focusable: 'false' } : { role: 'img', 'aria-label': label })}
    >
      {paths.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  );
}
