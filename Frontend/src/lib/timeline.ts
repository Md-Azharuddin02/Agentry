import type { Comment, Message, StreamerDetail, TimelineEvent } from '@agentry/shared';

export type TimelineItem = { key: string; at: string; campaign?: string } & (
  | { kind: 'message'; message: Message }
  | { kind: 'comment'; comment: Comment }
  | { kind: 'event'; event: TimelineEvent }
);

/** Everything that happened with one streamer, newest first. */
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
  return items.sort((a, b) => b.at.localeCompare(a.at));
}
