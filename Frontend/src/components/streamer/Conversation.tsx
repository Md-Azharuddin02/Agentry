import type { StreamerDetail, User } from '@agentry/shared';
import { CircleAlert, Lock, Mail, MessageSquare, MessagesSquare, Zap } from 'lucide-react';
import { useRef, useState } from 'react';
import { channelName, intents } from '../../lib/labels';
import { buildTimeline, continues, sameDay, type TimelineItem } from '../../lib/timeline';
import Avatar from '../ui/Avatar';
import Badge from '../ui/Badge';
import EmptyState from '../ui/EmptyState';
import Segmented from '../ui/Segmented';
import { clockTime, dayName, fullTime } from '../ui/Time';
import Composer, { type Mode } from './Composer';

type View = 'all' | 'message' | 'comment';

const nothing: Record<View, string> = {
  all: 'Messages, replies and comments appear here.',
  message: 'No messages have been sent or received.',
  comment: 'Add a comment to share context with your team.',
};

interface BubbleProps {
  item: Exclude<TimelineItem, { kind: 'event' }>;
  /** Same sender as the one above, so the name isn't repeated. */
  joined: boolean;
  /** On the left with a picture: the streamer, and everyone when only comments are shown. */
  left: boolean;
  streamer: StreamerDetail;
  users: User[];
}

function Bubble({ item, joined, left, streamer, users }: BubbleProps) {
  const message = item.kind === 'message' ? item.message : undefined;
  const automated = message?.direction === 'out' && !message.sent_by;
  const person =
    item.kind === 'comment'
      ? item.comment.author
      : item.message.direction === 'in'
        ? streamer
        : users.find((u) => u.id === item.message.sent_by);
  const ChannelIcon = message?.channel === 'email' ? Mail : MessageSquare;
  const look = !message ? 'comment' : message.direction === 'in' ? 'in' : automated ? 'automated' : 'out';

  return (
    <li className={`bubble-row${left ? ' left' : ''}${joined ? ' joined' : ''}`}>
      {left && person && !joined && <Avatar id={person.id} name={person.name} />}
      <div>
        <p className={joined ? 'sr-only' : 'bubble-meta'}>
          {automated && <Zap size={13} aria-hidden />}
          <strong>{automated ? 'Agentry (automated)' : (person?.name ?? 'A teammate')}</strong>
          <span>
            {message ? <ChannelIcon size={13} aria-hidden /> : <Lock size={13} aria-hidden />}
            {message ? channelName[message.channel] : 'Team only'}
          </span>
          {streamer.participations.length > 1 && item.campaign && <span>{item.campaign}</span>}
          <time dateTime={item.at}>{clockTime(item.at)}</time>
        </p>
        <div className={`bubble bubble-${look}`} title={fullTime(item.at)}>
          {message?.subject && <p className="bubble-subject">{message.subject}</p>}
          <p className="message-text">{message ? message.body : item.kind === 'comment' && item.comment.body}</p>
        </div>
        {message?.status === 'failed' && (
          <p className="bubble-failed">
            <CircleAlert size={14} aria-hidden />
            Not sent
          </p>
        )}
        {message?.intent && <Badge tone={intents[message.intent].tone}>{intents[message.intent].label}</Badge>}
      </div>
    </li>
  );
}

interface ConversationProps {
  streamer: StreamerDetail;
  users: User[];
  onSent: () => Promise<void>;
}

/** Messages with the streamer and comments for the team, as one chat with the newest at the bottom. */
export default function Conversation({ streamer, users, onSent }: ConversationProps) {
  const [view, setView] = useState<View>('all');
  const [picked, setMode] = useState<Mode>(streamer.participations.length ? 'reply' : 'comment');
  // Without a campaign there is nothing to send a message from.
  const mode = streamer.participations.length ? picked : 'comment';
  const thread = useRef<HTMLElement>(null);
  const items = buildTimeline(streamer).filter((item) => view === 'all' || item.kind === view);
  const comments = streamer.comments.length;

  return (
    <section className="panel chat" aria-labelledby="conversation">
      <div className="panel-head">
        <h2 id="conversation" className="panel-title">
          Conversation
        </h2>
        <Segmented
          label="Show"
          options={[
            { value: 'all', label: 'All' },
            { value: 'message', label: 'Messages' },
            { value: 'comment', label: comments ? `Comments (${comments})` : 'Comments' },
          ]}
          value={view}
          onChange={(next) => {
            setView(next);
            setMode(next === 'comment' ? 'comment' : 'reply');
          }}
        />
      </div>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users need focus here to scroll */}
      <section ref={thread} className="thread" aria-label="Messages and comments" tabIndex={0}>
        {items.length === 0 ? (
          <EmptyState icon={MessagesSquare} title="Nothing here yet" description={nothing[view]} />
        ) : (
          <ol>
            {items.flatMap((item, i) => {
              const previous = items[i - 1];
              const day = previous && sameDay(previous.at, item.at) ? undefined : dayName(item.at);
              return [
                day && (
                  <li key={`day-${item.key}`} className="thread-day">
                    {day}
                  </li>
                ),
                item.kind === 'event' ? (
                  <li key={item.key} className="thread-event">
                    {item.event.text} <time dateTime={item.at}>{clockTime(item.at)}</time>
                  </li>
                ) : (
                  <Bubble
                    key={item.key}
                    item={item}
                    joined={continues(previous, item)}
                    left={view === 'comment' || (item.kind === 'message' && item.message.direction === 'in')}
                    streamer={streamer}
                    users={users}
                  />
                ),
              ];
            })}
          </ol>
        )}
      </section>
      <Composer
        streamer={streamer}
        mode={mode}
        onMode={setMode}
        onSent={async () => {
          // Back to the streamer after a comment, or the reply written next would only reach the team.
          if (view !== 'comment') setMode('reply');
          if (view !== 'all' && view !== (mode === 'reply' ? 'message' : 'comment')) setView('all');
          await onSent();
          thread.current?.scrollTo({ top: 0 }); // the bottom: the thread is laid out from there
        }}
      />
    </section>
  );
}
