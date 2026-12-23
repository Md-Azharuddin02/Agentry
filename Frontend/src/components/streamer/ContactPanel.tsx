import type { StreamerDetail, UpdateStreamerInput } from '@agentry/shared';
import { Pencil } from 'lucide-react';
import { useState } from 'react';
import { api } from '../../lib/api';
import Badge from '../ui/Badge';
import Button from '../ui/Button';
import FormDialog from '../ui/FormDialog';
import Input, { Textarea } from '../ui/Input';
import Time from '../ui/Time';
import { useToast } from '../ui/Toast';

function EditDialog({ streamer, onSaved, onClose }: ContactPanelProps & { onClose: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState<Required<UpdateStreamerInput>>({
    name: streamer.name,
    email: streamer.email ?? '',
    discord: streamer.discord_handle ?? streamer.discord_id ?? '',
    notes: streamer.notes,
  });
  const [nameError, setNameError] = useState<string>();
  return (
    <FormDialog
      title="Edit profile"
      submitLabel="Save changes"
      onClose={onClose}
      onSubmit={async () => {
        if (!form.name.trim()) {
          setNameError('Enter a name.');
          return false;
        }
        await api(`/streamers/${streamer.id}`, { method: 'PATCH', body: form });
        toast('Profile saved');
        onSaved();
      }}
    >
      <Input
        label="Name"
        value={form.name}
        error={nameError}
        onChange={(e) => {
          setForm({ ...form, name: e.target.value });
          setNameError(undefined);
        }}
      />
      <Input
        label="Email"
        type="email"
        value={form.email}
        onChange={(e) => setForm({ ...form, email: e.target.value })}
      />
      <Input
        label="Discord"
        hint="Username, or the 17 to 20 digit user ID."
        value={form.discord}
        onChange={(e) => setForm({ ...form, discord: e.target.value })}
      />
      <Textarea label="Notes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
    </FormDialog>
  );
}

interface ContactPanelProps {
  streamer: StreamerDetail;
  onSaved: () => void;
}

export default function ContactPanel({ streamer, onSaved }: ContactPanelProps) {
  const [editing, setEditing] = useState(false);
  const none = <span className="muted">None</span>;
  return (
    <section className="panel">
      <div className="panel-head">
        <h2 className="panel-title">Profile</h2>
        <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setEditing(true)}>
          Edit
        </Button>
      </div>
      <div className="panel-body">
        <dl className="facts">
          <dt>Discord</dt>
          <dd>{streamer.discord_handle ?? (streamer.discord_id ? <code>{streamer.discord_id}</code> : none)}</dd>
          <dt>Email</dt>
          <dd>
            {streamer.email ?? none} {streamer.unsubscribed_at && <Badge tone="warning">Unsubscribed</Badge>}
          </dd>
          <dt>Added</dt>
          <dd>
            <Time value={streamer.created_at} />
          </dd>
          <dt>Notes</dt>
          <dd className="message-text">{streamer.notes || none}</dd>
        </dl>
      </div>
      {editing && <EditDialog streamer={streamer} onSaved={onSaved} onClose={() => setEditing(false)} />}
    </section>
  );
}
