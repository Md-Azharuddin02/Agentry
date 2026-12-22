import type { Comment, Message, StreamerDetail, TimelineEvent } from '@agentry/shared';

export type TimelineItem = { key: string; at: string; campaign?: string } & (
  | { kind: 'message'; message: Message }
  | { kind: 'comment'; comment: Comment }
  | { kind: 'event'; event: TimelineEvent }
);

/** Everything that happened with one streamer, oldest first. */
export function buildTimeline({ participations, messages, events, comments }: StreamerDetail): TimelineItem[] {
  const campaign = (id: number | null) => participations.find((p) => p.enrollment_id === id)?.campaign_name;
  const items: TimelineItem[] = [
    ...messages.map((message) => ({
      kind: 'message' as const,
      key: `m${message.id}`,
      at: message.created_at,
      campaign: campaign(message.enrollment_id),
      message,
    })),
    ...events.map((event) => ({
      kind: 'event' as const,
      key: `e${event.id}`,
      at: event.created_at,
      campaign: campaign(event.enrollment_id),
      event,
    })),
    ...comments.map((comment) => ({
      kind: 'comment' as const,
      key: `c${comment.id}`,
      at: comment.created_at,
      comment,
    })),
  ];
  return items.sort((a, b) => a.at.localeCompare(b.at));
}

export const sameDay = (a: string, b: string) => new Date(a).toDateString() === new Date(b).toDateString();

const sender = (item: TimelineItem) => {
  if (item.kind === 'comment') return `comment ${item.comment.author.id}`;
  if (item.kind === 'event') return 'event';
  const { direction, channel, sent_by, enrollment_id } = item.message;
  return `${direction} ${channel} ${sent_by} ${enrollment_id}`;
};

/** Whether `item` carries on from the one before it: same person, same place, within five minutes. */
export const continues = (previous: TimelineItem | undefined, item: TimelineItem) =>
  previous !== undefined &&
  sender(previous) === sender(item) &&
  sameDay(previous.at, item.at) &&
  Date.parse(item.at) - Date.parse(previous.at) < 5 * 60_000;
