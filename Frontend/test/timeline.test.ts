import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Message, StreamerDetail } from '@agentry/shared';
import { buildTimeline, continues } from '../src/lib/timeline.ts';

const message = (id: number, time: string, change: Partial<Message> = {}) =>
  ({
    id,
    created_at: `2026-01-05T${time}:00`,
    direction: 'in',
    channel: 'discord',
    sent_by: null,
    ...change,
  }) as Message;
const timeline = (messages: Message[], comments: StreamerDetail['comments'] = []) =>
  buildTimeline({ participations: [], events: [], messages, comments } as unknown as StreamerDetail);

test('the newest item is last, whatever its kind', () => {
  const note = { id: 9, author: { id: 1, name: 'Priya' }, body: 'Hi', created_at: '2026-01-05T10:01:00' };
  assert.deepEqual(
    timeline([message(2, '10:02'), message(1, '10:00')], [note]).map((i) => i.key),
    ['m1', 'c9', 'm2'],
  );
});

test('messages are joined only for the same sender and channel, close together', () => {
  const joined = (second: Message) => {
    const [a, b] = timeline([message(1, '10:00'), second]);
    return b && continues(a, b);
  };
  assert.equal(joined(message(2, '10:04')), true);
  assert.equal(joined(message(2, '10:05')), false, 'too late');
  assert.equal(joined(message(2, '10:01', { direction: 'out' })), false, 'the other side');
  assert.equal(joined(message(2, '10:01', { channel: 'email' })), false, 'another channel');
});
