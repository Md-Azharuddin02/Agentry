import type { StreamerDetail, User } from '@agentry/shared';
import { Clock, Mail, MessageSquare, StickyNote } from 'lucide-react';
import { useState } from 'react';
import { channelName, intents } from '../../lib/labels';
import { buildTimeline, type TimelineItem } from '../../lib/timeline';
import Badge from '../ui/Badge';
import EmptyState from '../ui/EmptyState';
import Tabs from '../ui/Tabs';
import Time from '../ui/Time';

const views = [
  { id: 'all', label: 'All activity' },
  { id: 'message', label: 'Conversation' },
  { id: 'comment', label: 'Team comments' },
] as const;
type View = (typeof views)[number]['id'];

const nothing: Record<View, string> = {
  all: 'Activity appears once this streamer joins a campaign.',
  message: 'No messages have been sent or received.',
  comment: 'Add a comment to share context with your team.',
};

function Item({ item, streamer, users }: { item: TimelineItem; streamer: StreamerDetail; users: User[] }) {
  const meta = (
    <p className="note">
      {item.campaign && `${item.campaign}, `}
      <Time value={item.at} />
    </p>
  );
  if (item.kind === 'event') {
    return (
      <li>
        <Clock size={16} aria-hidden className="muted" />
        <div>
          <p>{item.event.text}</p>
          {meta}
        </div>
      </li>
    );
  }
  if (item.kind === 'comment') {
    return (
      <li>
        <StickyNote size={16} aria-hidden className="tone-warning" />
        <div>
          <h2 className="panel-title">{item.comment.author.name} commented</h2>
          <p className="message-text">{item.comment.body}</p>
          {meta}
        </div>
      </li>
    );
  }
  const { message } = item;
  const inbound = message.direction === 'in';
  const sender = message.sent_by
    ? (users.find((u) => u.id === message.sent_by)?.name ?? 'A teammate')
    : 'Agentry (automated)';
  const Icon = message.channel === 'email' ? Mail : MessageSquare;
  return (
    <li>
      <Icon size={16} aria-hidden className={inbound ? 'tone-info' : 'muted'} />
      <div>
        <div className="timeline-head">
          <h2 className="panel-title">
            {inbound ? `${streamer.name} replied` : sender} on {channelName[message.channel]}
          </h2>
          {message.intent && <Badge tone={intents[message.intent].tone}>{intents[message.intent].label}</Badge>}
          {message.status === 'failed' && <Badge tone="error">Not sent</Badge>}
        </div>
        {message.subject && <p className="muted">Subject: {message.subject}</p>}
        <p className={inbound ? 'message-text message-in' : 'message-text'}>{message.body}</p>
        {meta}
      </div>
    </li>
  );
}

export default function Timeline({ streamer, users }: { streamer: StreamerDetail; users: User[] }) {
  const [view, setView] = useState<View>('all');
  const items = buildTimeline(streamer).filter((item) => view === 'all' || item.kind === view);
  return (
    <Tabs label="Activity" tabs={[...views]} value={view} onChange={setView}>
      <div className="panel">
        {items.length === 0 ? (
          <EmptyState icon={Clock} title="Nothing here yet" description={nothing[view]} />
        ) : (
          <ul className="rows">
            {items.map((item) => (
              <Item key={item.key} item={item} streamer={streamer} users={users} />
            ))}
          </ul>
        )}
      </div>
    </Tabs>
  );
}
