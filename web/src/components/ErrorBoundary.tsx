import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
  /** When this value changes (for example the address), a shown error is cleared and the children render again. */
  resetKey?: string;
  /** The reload action; the page's own reload unless a test passes one. */
  onReload?: () => void;
}

/**
 * Catches an error thrown while a screen renders or loads, so the whole page does not go blank. The usual cause is a screen
 * file that cannot be fetched after a new release. A reload fetches the new page, so the one button is "Reload the page".
 */
export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("A screen failed to render:", error.message, info.componentStack);
  }

  componentDidUpdate(prev: Props) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="auth">
        <div className="auth-box" role="alert">
          <span className="eyebrow">Something went wrong</span>
          <h1>This page could not load.</h1>
          <p className="lede">Your work is saved. Reload the page to try again. If it keeps happening, tell the person who runs Writ.</p>
          <div className="row">
            <button type="button" className="btn" onClick={this.props.onReload ?? (() => window.location.reload())}>Reload the page</button>
          </div>
        </div>
      </div>
    );
  }
}
