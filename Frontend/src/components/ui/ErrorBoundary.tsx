import { CircleAlert } from 'lucide-react';
import { Component, type ReactNode } from 'react';
import Button from './Button';
import EmptyState from './EmptyState';

interface ErrorBoundaryProps {
  /** Tries again when this changes, such as when another page is opened. */
  resetKey?: string;
  children: ReactNode;
}

/** Shows a message in place of whatever crashed inside it. Also covers page code that couldn't be downloaded. */
export default class ErrorBoundary extends Component<ErrorBoundaryProps, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidUpdate(previous: ErrorBoundaryProps) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="panel" role="alert">
        <EmptyState
          icon={CircleAlert}
          title="This page couldn't be shown"
          description="Reload to try again. If it keeps happening, tell the person who runs Agentry."
          action={<Button onClick={() => window.location.reload()}>Reload</Button>}
        />
      </div>
    );
  }
}
