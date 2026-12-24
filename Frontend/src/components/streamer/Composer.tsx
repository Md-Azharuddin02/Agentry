import type { Channel, ReplyInput, StreamerDetail } from '@agentry/shared';
import { Send, StickyNote } from 'lucide-react';
import { type FormEvent, type KeyboardEvent, useState } from 'react';
import { useSearchParams } from 'react-router';
import { api } from '../../lib/api';
import { channelName } from '../../lib/labels';
import { useAction } from '../../lib/useApi';
import Button from '../ui/Button';
import Input, { Textarea } from '../ui/Input';
import Segmented from '../ui/Segmented';
import Select from '../ui/Select';

const shortcut = /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘ Enter' : 'Ctrl Enter';

export type Mode = 'reply' | 'comment';

interface ComposerProps {
  streamer: StreamerDetail;
  mode: Mode;
  onMode: (mode: Mode) => void;
  onSent: () => void;
}

/** Writes to the streamer, or to the team only. The two look different so they can't be mixed up. */
export default function Composer({ streamer, mode, onMode, onSent }: ComposerProps) {
  const { participations, messages } = streamer;
  const reachable: Channel[] = [
    ...(streamer.discord_id || streamer.discord_handle ? (['discord'] as const) : []),
    ...(streamer.email && !streamer.unsubscribed_at ? (['email'] as const) : []),
  ];
  // The inbox links here with the campaign its message belongs to.
  const [params] = useSearchParams();
  const linked = participations.find((p) => String(p.enrollment_id) === params.get('reply'))?.enrollment_id;
  const lastReply = messages.findLast(
    (m) => m.direction === 'in' && (linked === undefined || m.enrollment_id === linked),
  );

  const [campaign, setCampaign] = useState(linked ?? lastReply?.enrollment_id ?? participations[0]?.enrollment_id);
  // Campaigns can be joined or deleted while this is open.
  const enrollment = (participations.find((p) => p.enrollment_id === campaign) ?? participations[0])?.enrollment_id;
  // Answer where they last wrote, if that still works.
  const [picked, setChannel] = useState(reachable.find((c) => c === lastReply?.channel) ?? reachable[0]);
  const channel = reachable.find((c) => c === picked) ?? reachable[0] ?? 'email';
  const [subject, setSubject] = useState('');
  const [reply, setReply] = useState('');
  const [comment, setComment] = useState('');
  /** Where they pressed send with nothing written. */
  const [empty, setEmpty] = useState<Mode>();
  const { busy, run } = useAction();
  const blocked = mode === 'reply' && reachable.length === 0;

  const submit = async (e: FormEvent | KeyboardEvent) => {
    e.preventDefault();
    const text = (mode === 'reply' ? reply : comment).trim();
    if (!text) return setEmpty(mode);
    if (mode === 'comment') {
      const body = { body: text };
      if (!(await run(() => api(`/streamers/${streamer.id}/comments`, { method: 'POST', body }), 'Comment added')))
        return;
      setComment((now) => (now === comment ? '' : now)); // they may have typed on while it was sending
    } else {
      const body: ReplyInput = { channel, body: text, subject: (channel === 'email' && subject.trim()) || undefined };
      const path = `/enrollments/${enrollment}/reply`;
      if (!(await run(() => api(path, { method: 'POST', body }), `Message sent to ${streamer.name}`))) return;
      setReply((now) => (now === reply ? '' : now));
      setSubject((now) => (now === subject ? '' : now));
    }
    onSent();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !busy) submit(e);
  };

  return (
    <form className={mode === 'reply' ? 'composer' : 'composer composer-comment'} onSubmit={submit} noValidate>
      <div className="composer-bar">
        {participations.length > 0 && (
          <Segmented
            label="Write to"
            options={[
              { value: 'reply', label: 'Message' },
              { value: 'comment', label: 'Comment' },
            ]}
            value={mode}
            onChange={onMode}
          />
        )}
        {mode === 'reply' ? (
          !blocked && (
            <>
              <Select label="Send on" hideLabel value={channel} onChange={(e) => setChannel(e.target.value as Channel)}>
                {reachable.map((c) => (
                  <option key={c} value={c}>
                    {channelName[c]}
                  </option>
                ))}
              </Select>
              {participations.length > 1 && (
                <Select
                  label="About campaign"
                  hideLabel
                  value={enrollment}
                  onChange={(e) => setCampaign(Number(e.target.value))}
                >
                  {participations.map((p) => (
                    <option key={p.enrollment_id} value={p.enrollment_id}>
                      {p.campaign_name}
                    </option>
                  ))}
                </Select>
              )}
            </>
          )
        ) : (
          <p className="note">
            Only your team can see this.
            {participations.length === 0 && ` To message ${streamer.name}, add them to a campaign first.`}
          </p>
        )}
      </div>
      {mode === 'reply' && streamer.unsubscribed_at && (
        <p className="note">{streamer.name} unsubscribed, so you can't email them.</p>
      )}
      {!blocked && (
        <div className="composer-box">
          {mode === 'reply' && channel === 'email' && (
            <Input
              label="Subject"
              hideLabel
              placeholder="Subject (leave empty to reply to the last email)"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
            />
          )}
          <Textarea
            key={mode}
            label={mode === 'reply' ? 'Message' : 'Comment'}
            hideLabel
            rows={2}
            placeholder={mode === 'reply' ? `Write to ${streamer.name}` : 'Share something with your team'}
            value={mode === 'reply' ? reply : comment}
            error={empty === mode ? `Write a ${mode === 'reply' ? 'message' : 'comment'} first.` : undefined}
            onKeyDown={onKeyDown}
            onChange={(e) => {
              (mode === 'reply' ? setReply : setComment)(e.target.value);
              setEmpty(undefined);
            }}
          />
          <div className="composer-send">
            <span className="note">{shortcut} to send</span>
            <Button
              type="submit"
              size="sm"
              variant={mode === 'reply' ? 'primary' : 'secondary'}
              icon={mode === 'reply' ? Send : StickyNote}
              loading={busy}
            >
              {mode === 'reply' ? 'Send message' : 'Add comment'}
            </Button>
          </div>
        </div>
      )}
    </form>
  );
}
