import { Icon } from './Icon';

export interface MomentCalloutProps {
  readonly description: string;
  readonly onGo: () => void;
}

/** One line above the lane: what the sample is about, and a button that puts the Cursor there (10.12). */
export function MomentCallout({ description, onGo }: MomentCalloutProps) {
  return (
    <p class="moment-callout">
      <Icon name="target" />
      <span class="moment-text">The moment: {description}</span>
      <button type="button" class="primary" onClick={onGo}>
        Go to it
      </button>
    </p>
  );
}
