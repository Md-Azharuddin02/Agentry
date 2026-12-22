import type { InboxItem } from '@agentry/shared';
import { Check, Inbox as InboxIcon, Mail, MessageSquare } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import PageHeader from '../components/layout/PageHeader';
import Badge from '../components/ui/Badge';
import Button from '../components/ui/Button';
import EmptyState from '../components/ui/EmptyState';
import LoadState from '../components/ui/LoadState';
import Tabs from '../components/ui/Tabs';
import Time from '../components/ui/Time';
import { api } from '../lib/api';
import { channelName, intents } from '../lib/labels';
import { useAction, useApi } from '../lib/useApi';
import { useFilters } from '../lib/useFilters';

function Reply({ item, onHandled }: { item: InboxItem; onHandled: () => Promise<void> }) {
  const { busy, run } = useAction();
  const Icon = item.channel === 'email' ? Mail : MessageSquare;
  return (
    <li>
      <Icon size={16} aria-hidden className="muted" />
      <div>
        <div className="timeline-head">
          <Link className="link" to={`/streamers/${item.streamer_id}`}>
            {item.name}
          </Link>
          {item.intent && <Badge tone={intents[item.intent].tone}>{intents[item.intent].label}</Badge>}
        </div>
        <p className="message-text">{item.body}</p>
        {item.summary && <p className="muted">Summary: {item.summary}</p>}
        <p className="note">
          {channelName[item.channel]}
          {item.campaign_name && `, ${item.campaign_name}`}, <Time value={item.created_at} />
        </p>
      </div>
      <div className="row-actions">
        <Link
          className="btn btn-secondary btn-sm"
          to={`/streamers/${item.streamer_id}?reply=${item.enrollment_id ?? ''}`}
        >
          Reply
        </Link>
        {!item.handled && (
          <Button
            size="sm"
            icon={Check}
            loading={busy}
            onClick={async () => {
              if (await run(() => api(`/messages/${item.id}/handled`, { method: 'POST' }), 'Marked as handled'))
                await onHandled();
            }}
          >
            Mark handled
          </Button>
        )}
      </div>
    </li>
  );
}

const PAGE = 25;

export default function Inbox() {
  const filters = useFilters();
  const all = filters.get('all') === '1';
  const { data, error, reload, retry } = useApi<InboxItem[]>(all ? '/inbox?all=1' : '/inbox', 30_000);
  const [shown, setShown] = useState(PAGE);
  return (
    <>
      <PageHeader title="Inbox" description="Replies from streamers on Discord and email." />
      <Tabs
        label="Replies"
        value={all ? 'all' : 'open'}
        onChange={(next) => {
          filters.set('all', next === 'all' ? '1' : '');
          setShown(PAGE);
        }}
        tabs={[
          { id: 'open', label: 'Needs handling' },
          { id: 'all', label: 'All replies' },
        ]}
      >
        {!data ? (
          <LoadState what="the inbox" error={error} onRetry={retry} />
        ) : data.length === 0 ? (
          <div className="panel">
            <EmptyState
              icon={InboxIcon}
              title={all ? 'No replies yet' : 'All caught up'}
              description={
                all
                  ? 'Replies appear here as soon as streamers answer.'
                  : 'New replies that need a person will show up here.'
              }
            />
          </div>
        ) : (
          <div className="stack">
            <ul className="panel rows">
              {data.slice(0, shown).map((item) => (
                <Reply key={item.id} item={item} onHandled={reload} />
              ))}
            </ul>
            {data.length > shown && (
              <div>
                <Button onClick={() => setShown(shown + PAGE)}>Show more ({data.length - shown} left)</Button>
              </div>
            )}
          </div>
        )}
      </Tabs>
    </>
  );
}
