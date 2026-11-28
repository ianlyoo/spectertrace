import { Component } from 'preact';
import type { ComponentChildren } from 'preact';

export interface ErrorBoundaryProps {
  // The boundary tries again when this changes (an edit, a new log, a toggle).
  readonly resetKey: string;
  readonly fallback: ComponentChildren;
  readonly children?: ComponentChildren;
}

interface BoundaryState {
  readonly key: string;
  readonly failed: boolean;
}

// Core should never throw. If something does, the page shows the fallback and keeps the session and both texts, which
// live above this component (design 11). Nothing is logged: the texts must not reach the console (2.6).
export class ErrorBoundary extends Component<ErrorBoundaryProps, BoundaryState> {
  override state: BoundaryState = { key: this.props.resetKey, failed: false };

  static override getDerivedStateFromError(): Partial<BoundaryState> {
    return { failed: true };
  }

  static override getDerivedStateFromProps(props: ErrorBoundaryProps, state: BoundaryState): Partial<BoundaryState> | null {
    return props.resetKey === state.key ? null : { key: props.resetKey, failed: false };
  }

  override render({ fallback, children }: ErrorBoundaryProps, { failed }: BoundaryState) {
    return failed ? fallback : children;
  }
}
