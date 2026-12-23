import type { NotificationSettings } from '@agentry/shared';
import { type FormEvent, useId, useState } from 'react';
import { api } from '../../lib/api';
import { useUser } from '../../lib/session';
import { useAction, useApi } from '../../lib/useApi';
import Button from '../ui/Button';
import LoadState from '../ui/LoadState';

const options: [keyof NotificationSettings, string, string][] = [
  ['needs_reply', 'A streamer needs a reply', 'When outreach pauses for a person, such as after a question.'],
  ['failures', 'A message fails', 'When a workflow stops because something could not be sent.'],
  ['calls', 'A call is booked', 'Also when it is moved, cancelled or coming up. For campaigns you own.'],
  ['connections', 'A connection breaks', 'When Discord or email stops working.'],
  ['daily_summary', 'Daily summary', "Yesterday's activity at 9:00 in your organization's time zone."],
];

function NotificationForm({ saved }: { saved: NotificationSettings }) {
  const { email } = useUser();
  const id = useId();
  const [form, setForm] = useState(saved);
  const { busy, run } = useAction();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(() => api('/notifications', { method: 'PUT', body: form }), 'Notifications saved');
  };
  return (
    <form className="panel panel-body settings-form" onSubmit={submit}>
      <fieldset className="choices">
        <legend>Email me when</legend>
        <p className="note">Sent to {email}. These settings are only for you.</p>
        {options.map(([key, label, hint]) => (
          <div key={key} className="choice">
            <input
              type="checkbox"
              id={`${id}-${key}`}
              aria-describedby={`${id}-${key}-hint`}
              checked={form[key]}
              onChange={(e) => setForm({ ...form, [key]: e.target.checked })}
            />
            <label htmlFor={`${id}-${key}`}>{label}</label>
            <p id={`${id}-${key}-hint`} className="note">
              {hint}
            </p>
          </div>
        ))}
      </fieldset>
      <div>
        <Button type="submit" variant="primary" loading={busy}>
          Save changes
        </Button>
      </div>
    </form>
  );
}

export default function Notifications() {
  const { data, error, retry } = useApi<NotificationSettings>('/notifications');
  if (!data) return <LoadState what="your notifications" error={error} onRetry={retry} />;
  return <NotificationForm saved={data} />;
}
