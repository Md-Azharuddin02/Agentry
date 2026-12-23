import type { Organization } from '@agentry/shared';
import { type FormEvent, useState } from 'react';
import { api } from '../../lib/api';
import { useSession } from '../../lib/session';
import { useAction, useApi } from '../../lib/useApi';
import Button from '../ui/Button';
import Input from '../ui/Input';
import LoadState from '../ui/LoadState';
import Select from '../ui/Select';

function OrganizationForm({ saved }: { saved: Organization }) {
  const { refresh } = useSession();
  const [form, setForm] = useState(saved);
  const { busy, run } = useAction();
  const error = form.name.trim() ? undefined : 'Enter a name.';
  const zones = Intl.supportedValuesOf('timeZone');
  if (!zones.includes(form.timezone)) zones.unshift(form.timezone);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (error) return;
    if (await run(() => api('/organization', { method: 'PATCH', body: form }), 'Organization saved')) refresh();
  };
  return (
    <form className="panel panel-body settings-form" onSubmit={submit} noValidate>
      <Input
        label="Organization name"
        hint="Shown to your team in the sidebar."
        maxLength={80}
        value={form.name}
        error={error}
        onChange={(e) => setForm({ ...form, name: e.target.value })}
      />
      <Select
        label="Time zone"
        hint="Sets when daily summaries are sent."
        value={form.timezone}
        onChange={(e) => setForm({ ...form, timezone: e.target.value })}
      >
        {zones.map((zone) => (
          <option key={zone} value={zone}>
            {zone.replaceAll('_', ' ')}
          </option>
        ))}
      </Select>
      <div>
        <Button type="submit" variant="primary" loading={busy}>
          Save changes
        </Button>
      </div>
    </form>
  );
}

/** Admins only: Settings hides this section from members. */
export default function OrganizationSettings() {
  const { data, error, retry } = useApi<Organization>('/organization');
  if (!data) return <LoadState what="your organization" error={error} onRetry={retry} />;
  return <OrganizationForm saved={data} />;
}
