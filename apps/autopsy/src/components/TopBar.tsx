import { useState } from 'preact/hooks';
import type { RefObject } from 'preact';
import type { SessionModel } from '../session/build';
import { Icon } from './Icon';
import { LoadControls } from './LoadControls';
import type { LoadControlsProps } from './LoadControls';
import { SessionSummary } from './SessionSummary';

export interface TopBarProps extends Omit<LoadControlsProps, 'id' | 'open' | 'sampleId'> {
  readonly session: SessionModel | null;
  readonly headingRef: RefObject<HTMLHeadingElement | null>;
  readonly loadingLabel: string | null;
  /** The name in the header returns to the landing screen (10.20). */
  readonly onHome: () => void;
}

const CONTROLS_ID = 'top-controls';

/** One row: wordmark, the open session as the title, then the controls. Below 1100 px the controls sit behind "Menu". */
export function TopBar(props: TopBarProps) {
  const [open, setOpen] = useState(false);
  const { session, headingRef, loadingLabel, onHome, ...controls } = props;
  return (
    <header class="topbar">
      <div class="brand">
        <Icon name="mark" class="brand-mark" />
        <h1>
          <button type="button" class="brand-link" onClick={onHome}>
            Autopsy
          </button>
        </h1>
      </div>
      <SessionSummary session={session} headingRef={headingRef} loadingLabel={loadingLabel} />
      <button type="button" class="menu-toggle" aria-expanded={open} aria-controls={CONTROLS_ID} onClick={() => setOpen(!open)}>
        <span>Menu</span>
        <Icon name="chevron" />
      </button>
      <LoadControls {...controls} id={CONTROLS_ID} open={open} sampleId={session?.sample?.id ?? ''} />
    </header>
  );
}
