import type { ComponentChildren } from 'preact';

export interface FrameProps {
  readonly id: string;
  readonly heading: string;
  readonly hidden?: boolean;
  // The heading is for assistive technology only (the panels carry their own visible labels).
  readonly quietHeading?: boolean;
  // Controls at the right of the heading row.
  readonly tools?: ComponentChildren;
  readonly children?: ComponentChildren;
}

// One of the three regions of the page (11.1): a landmark with a heading.
export function Frame({ id, heading, hidden = false, quietHeading = false, tools, children }: FrameProps) {
  return (
    <section class={`region region-${id}`} id={id} aria-labelledby={`${id}-heading`} hidden={hidden}>
      <h2 id={`${id}-heading`} class={quietHeading ? 'visually-hidden' : undefined}>
        {heading}
      </h2>
      {tools === undefined ? null : <div class="region-tools">{tools}</div>}
      {children}
    </section>
  );
}
