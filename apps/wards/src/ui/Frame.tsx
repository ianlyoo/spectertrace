import type { ComponentChildren } from 'preact';

export interface FrameProps {
  readonly id: string;
  readonly heading: string;
  readonly hidden?: boolean;
  readonly children?: ComponentChildren;
}

// One of the three regions of the page (11.1): a landmark with a heading.
export function Frame({ id, heading, hidden = false, children }: FrameProps) {
  return (
    <section class={`region region-${id}`} id={id} aria-labelledby={`${id}-heading`} hidden={hidden}>
      <h2 id={`${id}-heading`}>{heading}</h2>
      {children}
    </section>
  );
}
