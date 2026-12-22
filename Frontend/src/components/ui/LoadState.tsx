import { CircleAlert } from 'lucide-react';
import Button from './Button';
import EmptyState from './EmptyState';
import Skeleton from './Skeleton';

interface LoadStateProps {
  /** Completes "Couldn't load …", e.g. "this campaign". */
  what: string;
  error?: string;
  onRetry: () => void;
}

/** Stand-in for a page or panel whose data isn't there: skeleton while loading, message and retry on error. */
export default function LoadState({ what, error, onRetry }: LoadStateProps) {
  if (error) {
    return (
      <div className="panel" role="alert">
        <EmptyState
          icon={CircleAlert}
          title={`Couldn't load ${what}`}
          description={error}
          action={<Button onClick={onRetry}>Try again</Button>}
        />
      </div>
    );
  }
  return (
    <div className="panel panel-body" aria-busy="true">
      <span className="sr-only">Loading {what}</span>
      <Skeleton width="30%" />
      <Skeleton width="80%" />
      <Skeleton width="65%" />
      <Skeleton width="75%" />
    </div>
  );
}
