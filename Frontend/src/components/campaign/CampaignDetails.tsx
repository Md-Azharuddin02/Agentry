import type { Campaign, UpdateCampaignInput, User } from '@agentry/shared';
import { Copy } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { api } from '../../lib/api';
import { useAction, useApi } from '../../lib/useApi';
import Button from '../ui/Button';
import Input from '../ui/Input';
import Select from '../ui/Select';
import CampaignFields, { campaignErrors } from './CampaignFields';

export default function CampaignDetails({ campaign, onSaved }: { campaign: Campaign; onSaved: () => void }) {
  const users = useApi<User[]>('/users');
  const save = useAction();
  const copy = useAction();
  const [form, setForm] = useState({
    name: campaign.name,
    goal: campaign.goal,
    goal_link: campaign.goal_link,
    owner_id: campaign.owner?.id ?? null,
  });
  const errors = campaignErrors(form);
  const webhook = `${window.location.origin}/hooks/goal/${campaign.webhook_token}`;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (Object.keys(errors).length > 0) return;
    const body: UpdateCampaignInput = form;
    if (await save.run(() => api(`/campaigns/${campaign.id}`, { method: 'PATCH', body }), 'Changes saved')) onSaved();
  };

  return (
    <div className="split">
      <form className="panel" onSubmit={submit} noValidate>
        <div className="panel-body">
          <CampaignFields value={form} errors={errors} onChange={setForm} />
          <Select
            label="Owner"
            value={form.owner_id ?? ''}
            disabled={users.loading}
            error={users.error}
            onChange={(e) => setForm({ ...form, owner_id: e.target.value ? Number(e.target.value) : null })}
          >
            <option value="">No owner</option>
            {/* Keeps the current owner visible while the list loads. */}
            {(users.data ?? (campaign.owner ? [campaign.owner] : [])).map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </Select>
          <div>
            <Button type="submit" variant="primary" loading={save.busy}>
              Save changes
            </Button>
          </div>
        </div>
      </form>
      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Automatic goal tracking</h2>
        </div>
        <div className="panel-body">
          <p>
            Paste this address into Cal.com or your form tool as a webhook. When a streamer books or submits, they are
            marked completed here.
          </p>
          <Input label="Webhook address" readOnly value={webhook} onFocus={(e) => e.target.select()} />
          <div>
            <Button
              icon={Copy}
              onClick={() => copy.run(() => navigator.clipboard.writeText(webhook), 'Webhook address copied')}
            >
              Copy address
            </Button>
          </div>
          <p className="note">Anyone with this address can mark streamers as completed, so keep it private.</p>
        </div>
      </section>
    </div>
  );
}
