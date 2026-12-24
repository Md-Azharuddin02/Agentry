import type { StreamerRow } from '@agentry/shared';
import { Search, Users } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import PageHeader from '../components/layout/PageHeader';
import Badge from '../components/ui/Badge';
import Button from '../components/ui/Button';
import DataTable from '../components/ui/DataTable';
import EmptyState from '../components/ui/EmptyState';
import Input from '../components/ui/Input';
import Select from '../components/ui/Select';
import Time from '../components/ui/Time';
import { outreachStatus } from '../lib/labels';
import { useApi } from '../lib/useApi';
import { useFilters } from '../lib/useFilters';

/** Cut off when long, so the other columns stay in view. */
const Text = ({ value }: { value: string | null }) =>
  value ? (
    <span className="truncate" title={value}>
      {value}
    </span>
  ) : (
    <span className="muted">None</span>
  );

export default function Streamers() {
  const { data, error, loading, retry } = useApi<StreamerRow[]>('/streamers', { pollMs: 30_000, keep: true });
  const navigate = useNavigate();
  const filters = useFilters();

  const query = filters.get('q').trim().toLowerCase();
  const status = filters.get('status');
  const campaign = filters.get('campaign');
  const campaigns = new Map(data?.flatMap((s) => s.campaigns.map((c) => [c.id, c.name] as const)));
  const rows = (data ?? []).filter(
    (s) =>
      [s.name, s.email, s.discord_handle, s.discord_id].some((value) => value?.toLowerCase().includes(query)) &&
      (!status || s.status === status) &&
      (!campaign || s.campaigns.some((c) => String(c.id) === campaign)),
  );

  return (
    <>
      <PageHeader title="Streamers" description="Contact details, conversations and outreach history." />
      <div className="stack fill">
        <div className="toolbar">
          <Input
            label="Search streamers"
            hideLabel
            type="search"
            icon={Search}
            placeholder="Search name, email or Discord"
            value={filters.get('q')}
            onChange={(e) => filters.set('q', e.target.value)}
          />
          <Select label="Status" hideLabel value={status} onChange={(e) => filters.set('status', e.target.value)}>
            <option value="">All statuses</option>
            {Object.entries(outreachStatus).map(([value, { label }]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
          <Select label="Campaign" hideLabel value={campaign} onChange={(e) => filters.set('campaign', e.target.value)}>
            <option value="">All campaigns</option>
            {[...campaigns].map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Select>
        </div>
        <DataTable
          label="Streamers"
          rows={rows}
          rowKey={(s) => s.id}
          rowLabel={(s) => s.name}
          loading={loading}
          error={error}
          onRetry={retry}
          columns={[
            {
              key: 'name',
              header: 'Streamer',
              sortValue: (s) => s.name,
              cell: (s) => (
                <Link className="link truncate" title={s.name} to={`/streamers/${s.id}`}>
                  {s.name}
                </Link>
              ),
            },
            {
              key: 'status',
              header: 'Outreach status',
              sortValue: (s) => (s.status ? outreachStatus[s.status].label : null),
              cell: (s) =>
                s.status ? (
                  <Badge tone={outreachStatus[s.status].tone}>{outreachStatus[s.status].label}</Badge>
                ) : (
                  <span className="muted">Not in a campaign</span>
                ),
            },
            {
              key: 'discord',
              header: 'Discord',
              sortValue: (s) => s.discord_handle ?? s.discord_id,
              cell: (s) => <Text value={s.discord_handle ?? s.discord_id} />,
            },
            {
              key: 'email',
              header: 'Email',
              sortValue: (s) => s.email,
              cell: (s) => <Text value={s.email} />,
            },
            {
              key: 'campaigns',
              header: 'Campaigns',
              align: 'right',
              sortValue: (s) => s.campaigns.length,
              cell: (s) => s.campaigns.length,
            },
            {
              key: 'contact',
              header: 'Last contacted',
              sortValue: (s) => s.last_contact_at,
              cell: (s) => <Time value={s.last_contact_at} />,
            },
            {
              key: 'reply',
              header: 'Last reply',
              sortValue: (s) => s.last_reply_at,
              cell: (s) => <Time value={s.last_reply_at} empty="None yet" />,
            },
          ]}
          empty={
            data?.length ? (
              <EmptyState
                icon={Search}
                title="No streamers match"
                description="Try a different name or filter."
                action={<Button onClick={filters.clear}>Clear filters</Button>}
              />
            ) : (
              <EmptyState
                icon={Users}
                title="No streamers yet"
                description="Streamers are added by importing them into a campaign."
                action={<Button onClick={() => navigate('/campaigns')}>Go to campaigns</Button>}
              />
            )
          }
        />
      </div>
    </>
  );
}
