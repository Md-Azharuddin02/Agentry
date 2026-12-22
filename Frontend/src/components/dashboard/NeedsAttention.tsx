import type { FailedExecution, InboxItem } from '@agentry/shared';
import { CircleCheck } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../../lib/api';
import { useAction } from '../../lib/useApi';
import Avatar from '../ui/Avatar';
import Button from '../ui/Button';
import EmptyState from '../ui/EmptyState';
import LoadState from '../ui/LoadState';
import Time from '../ui/Time';

interface Item {
  key: string;
  at: string;
  person: { id: number; name: string };
  text: string;
  failure?: FailedExecution;
  /** Where "Reply" goes. */
  to?: string;
}

interface NeedsAttentionProps {
  replies?: InboxItem[];
  error?: string;
  onRetry: () => void;
  failures: FailedExecution[];
  onChange: () => void;
}

/** Everything waiting for a person: unanswered replies and failed messages, newest first. */
export default function NeedsAttention({ replies, error, onRetry, failures, onChange }: NeedsAttentionProps) {
  const { run } = useAction();
  const [retrying, setRetrying] = useState<number>();

  const retry = async (f: FailedExecution) => {
    setRetrying(f.enrollment_id);
    await run(
      () => api(`/enrollments/${f.enrollment_id}/resume`, { method: 'POST', body: {} }),
      `Trying ${f.streamer.name} again`,
    );
    onChange();
    setRetrying(undefined);
  };

  const items: Item[] = [
    ...(replies ?? []).map((r) => ({
      key: `r${r.id}`,
      at: r.created_at,
      person: { id: r.streamer_id, name: r.name },
      text: r.body,
      to: `/streamers/${r.streamer_id}?reply=${r.enrollment_id ?? ''}`,
    })),
    ...failures.map((f) => ({
      key: `f${f.enrollment_id}`,
      at: f.failed_at,
      person: f.streamer,
      text: f.error,
      failure: f,
    })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  return (
    <section className="panel list-panel" aria-labelledby="attention">
      <div className="panel-head">
        <h2 id="attention" className="panel-title">
          Waiting for you {replies && <span className="count">{items.length}</span>}
        </h2>
        <Link className="link" to="/inbox">
          Open inbox
        </Link>
      </div>
      {!replies ? (
        <LoadState what="replies" error={error} onRetry={onRetry} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={CircleCheck}
          title="All caught up"
          description="Questions from streamers and failed messages show up here."
        />
      ) : (
        <ul className="rows">
          {items.map(({ key, at, person, text, failure, to }) => (
            <li key={key}>
              <Avatar id={person.id} name={person.name} />
              <div>
                <p className="truncate">
                  <Link className="link" to={`/streamers/${person.id}`}>
                    {person.name}
                  </Link>{' '}
                  <span className="note">
                    <Time value={at} />
                  </span>
                </p>
                <p className={failure ? 'note truncate tone-error' : 'note truncate'} title={text}>
                  {text}
                </p>
              </div>
              {failure ? (
                <Button
                  size="sm"
                  aria-label={`Retry ${person.name}`}
                  loading={retrying === failure.enrollment_id}
                  disabled={retrying !== undefined && retrying !== failure.enrollment_id}
                  onClick={() => retry(failure)}
                >
                  Retry
                </Button>
              ) : (
                <Link className="btn btn-sm" aria-label={`Reply to ${person.name}`} to={to ?? '/inbox'}>
                  Reply
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
