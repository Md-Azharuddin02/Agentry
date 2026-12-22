import type { Channel, ReplyInput, StreamerDetail } from '@agentry/shared';
import { Send } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { useSearchParams } from 'react-router';
import { api } from '../../lib/api';
import { channelName } from '../../lib/labels';
import { useAction } from '../../lib/useApi';
import Button from '../ui/Button';
import Input, { Textarea } from '../ui/Input';
import Select from '../ui/Select';
import Tabs from '../ui/Tabs';

type Mode = 'reply' | 'comment';

/** Writes to the streamer, or to the team only. The two look different so they can't be mixed up. */
export default function Composer({ streamer, onSent }: { streamer: StreamerDetail; onSent: () => void }) {
  const { participations, messages } = streamer;
  const reachable: Channel[] = [
    ...(streamer.discord_id || streamer.discord_handle ? (['discord'] as const) : []),
    ...(streamer.email ? (['email'] as const) : []),
  ];
  // The inbox links here with the campaign its message belongs to.
  const [params] = useSearchParams();
  const linked = participations.find((p) => String(p.enrollment_id) === params.get('reply'))?.enrollment_id;
  const lastReply = messages.findLast(
    (m) => m.direction === 'in' && (linked === undefined || m.enrollment_id === linked),
  );

  const [mode, setMode] = useState<Mode>(participations.length ? 'reply' : 'comment');
  const [enrollment, setEnrollment] = useState(linked ?? lastReply?.enrollment_id ?? participations[0]?.enrollment_id);
  // Answer where they last wrote, if that still works.
  const [channel, setChannel] = useState(reachable.find((c) => c === lastReply?.channel) ?? reachable[0] ?? 'email');
  const [subject, setSubject] = useState('');
  const [reply, setReply] = useState('');
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string>();
  const { busy, run } = useAction();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const text = (mode === 'reply' ? reply : comment).trim();
    if (!text) return setError(mode === 'reply' ? 'Write a message first.' : 'Write a comment first.');
    if (mode === 'comment') {
      const body = { body: text };
      if (!(await run(() => api(`/streamers/${streamer.id}/comments`, { method: 'POST', body }), 'Comment added')))
        return;
      setComment('');
    } else {
      const body: ReplyInput = { channel, body: text, subject: (channel === 'email' && subject.trim()) || undefined };
      const path = `/enrollments/${enrollment}/reply`;
      if (!(await run(() => api(path, { method: 'POST', body }), `Message sent to ${streamer.name}`))) return;
      setReply('');
      setSubject('');
    }
    onSent();
  };

  return (
    <Tabs
      label="Write"
      value={mode}
      onChange={(next) => {
        setMode(next);
        setError(undefined);
      }}
      tabs={[
        ...(participations.length ? [{ id: 'reply' as const, label: 'Message streamer' }] : []),
        { id: 'comment', label: 'Comment for team' },
      ]}
    >
      <form className="panel panel-body" onSubmit={submit} noValidate>
        {mode === 'reply' ? (
          <>
            <div className="field-row">
              <Select label="Send on" value={channel} onChange={(e) => setChannel(e.target.value as Channel)}>
                {reachable.map((c) => (
                  <option key={c} value={c}>
                    {channelName[c]}
                  </option>
                ))}
              </Select>
              {participations.length > 1 && (
                <Select
                  label="About campaign"
                  value={enrollment}
                  onChange={(e) => setEnrollment(Number(e.target.value))}
                >
                  {participations.map((p) => (
                    <option key={p.enrollment_id} value={p.enrollment_id}>
                      {p.campaign_name}
                    </option>
                  ))}
                </Select>
              )}
            </div>
            {channel === 'email' && (
              <Input
                label="Subject"
                hint="Leave empty to reply to the last email."
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
              />
            )}
            <Textarea
              label="Message"
              value={reply}
              error={error}
              onChange={(e) => {
                setReply(e.target.value);
                setError(undefined);
              }}
            />
          </>
        ) : (
          <Textarea
            label="Comment"
            hint="Only your team can see this."
            value={comment}
            error={error}
            onChange={(e) => {
              setComment(e.target.value);
              setError(undefined);
            }}
          />
        )}
        <div>
          <Button
            type="submit"
            variant={mode === 'reply' ? 'primary' : 'secondary'}
            icon={mode === 'reply' ? Send : undefined}
            loading={busy}
          >
            {mode === 'reply' ? 'Send message' : 'Add comment'}
          </Button>
        </div>
      </form>
    </Tabs>
  );
}
