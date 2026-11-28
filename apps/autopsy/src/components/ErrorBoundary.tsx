import { Component } from 'preact';
import type { ComponentChildren } from 'preact';

interface Props {
  readonly children: ComponentChildren;
  /** When this value changes, the boundary tries to render its children again. */
  readonly resetKey: unknown;
}
interface State {
  readonly failed: boolean;
  readonly key: unknown;
}

/** Keeps the header and the load controls alive when a view throws (8.11). Shows fixed text, never the exception. */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { failed: false, key: this.props.resetKey };

  static override getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  static override getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.resetKey !== state.key ? { failed: false, key: props.resetKey } : null;
  }

  override render() {
    if (this.state.failed) {
      return (
        <p class="notice" role="alert">
          This session could not be displayed. Choose another file or sample above.
        </p>
      );
    }
    return this.props.children;
  }
}
