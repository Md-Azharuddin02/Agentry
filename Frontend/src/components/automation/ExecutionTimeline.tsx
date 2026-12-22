import type { ExecutionDetail, ExecutionEntry } from '@agentry/shared';
import { CircleAlert, Clock, type LucideIcon, Reply, Send } from 'lucide-react';
import { channelName } from '../../lib/labels';
import { exactTime } from '../ui/Time';

const kinds: Record<ExecutionEntry['kind'], { icon: LucideIcon; tone: string }> = {
  sent: { icon: Send, tone: 'muted' },
  failed: { icon: CircleAlert, tone: 'tone-error' },
  reply: { icon: Reply, tone: 'tone-info' },
  event: { icon: Clock, tone: 'muted' },
};

/** Everything the workflow did for one streamer, oldest first, to the second. */
export default function ExecutionTimeline({ history }: { history: ExecutionDetail['history'] }) {
  return (
    <ol className="panel execution">
      {history.map((entry) => {
        const { icon: Icon, tone } = kinds[entry.kind];
        return (
          <li key={entry.id}>
            <time dateTime={entry.created_at}>{exactTime(entry.created_at)}</time>
            <Icon size={16} aria-hidden className={tone} />
            <div>
              <p className="message-text">{entry.text}</p>
              {entry.channel && <p className="note">{channelName[entry.channel]}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
