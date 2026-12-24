import type { OnboardingRow } from '@agentry/shared';
import { ClipboardList, Search } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import PageHeader from '../components/layout/PageHeader';
import OnboardingDialog from '../components/onboarding/OnboardingDialog';
import Badge from '../components/ui/Badge';
import Button from '../components/ui/Button';
import DataTable from '../components/ui/DataTable';
import EmptyState from '../components/ui/EmptyState';
import Input from '../components/ui/Input';
import Select from '../components/ui/Select';
import Time from '../components/ui/Time';
import { onboardingStatus } from '../lib/labels';
import { useApi } from '../lib/useApi';
import { useFilters } from '../lib/useFilters';

export default function Onboarding() {
  const { data, error, loading, reload, retry } = useApi<OnboardingRow[]>('/onboardings', {
    pollMs: 30_000,
    keep: true,
  });
  const navigate = useNavigate();
  const filters = useFilters();
  const [open, setOpen] = useState<OnboardingRow>();

  const query = filters.get('q').trim().toLowerCase();
  const status = filters.get('status');
  const campaign = filters.get('campaign');
  const campaigns = new Map(data?.map((r) => [r.campaign.id, r.campaign.name] as const));
  const inCampaign = (data ?? []).filter((r) => !campaign || String(r.campaign.id) === campaign);
  const rows = inCampaign.filter(
    (r) => r.streamer.name.toLowerCase().includes(query) && (!status || r.status === status),
  );
  const statuses = Object.entries(onboardingStatus);

  return (
    <>
      <PageHeader title="Onboarding" description="How far each streamer has come." />
      {inCampaign.length > 0 && (
        <dl className="panel metrics metrics-row">
          <div>
            <dt>Streamers</dt>
            <dd>{inCampaign.length}</dd>
          </div>
          {statuses.map(([value, { label }]) => (
            <div key={value}>
              <dt>{label}</dt>
              <dd>{inCampaign.filter((r) => r.status === value).length}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="stack fill">
        <div className="toolbar">
          <Input
            label="Search streamers"
            hideLabel
            type="search"
            icon={Search}
            placeholder="Search by name"
            value={filters.get('q')}
            onChange={(e) => filters.set('q', e.target.value)}
          />
          <Select label="Status" hideLabel value={status} onChange={(e) => filters.set('status', e.target.value)}>
            <option value="">All statuses</option>
            {statuses.map(([value, { label }]) => (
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
          label="Onboarding"
          rows={rows}
          rowKey={(r) => r.enrollment_id}
          rowLabel={(r) => r.streamer.name}
          loading={loading}
          error={error}
          onRetry={retry}
          columns={[
            {
              key: 'name',
              header: 'Streamer',
              sortValue: (r) => r.streamer.name,
              cell: (r) => (
                <Link className="link truncate" title={r.streamer.name} to={`/streamers/${r.streamer.id}`}>
                  {r.streamer.name}
                </Link>
              ),
            },
            {
              key: 'status',
              header: 'Status',
              sortValue: (r) => onboardingStatus[r.status].label,
              cell: (r) => <Badge tone={onboardingStatus[r.status].tone}>{onboardingStatus[r.status].label}</Badge>,
            },
            {
              key: 'campaign',
              header: 'Campaign',
              sortValue: (r) => r.campaign.name,
              cell: (r) => (
                <Link className="link truncate" title={r.campaign.name} to={`/campaigns/${r.campaign.id}/onboarding`}>
                  {r.campaign.name}
                </Link>
              ),
            },
            {
              key: 'invited',
              header: 'Link made',
              sortValue: (r) => r.invited_at,
              cell: (r) => <Time value={r.invited_at} empty="Not yet" />,
            },
            {
              key: 'submitted',
              header: 'Form sent',
              sortValue: (r) => r.submitted_at,
              cell: (r) => <Time value={r.submitted_at} empty="Not yet" />,
            },
            {
              key: 'call',
              header: 'Call',
              sortValue: (r) => r.call_at,
              cell: (r) => <Time value={r.call_at} empty="None" />,
            },
            {
              key: 'open',
              header: '',
              align: 'right',
              cell: (r) => (
                <Button
                  size="sm"
                  aria-label={`${r.submitted_at || r.call_at ? 'See details' : 'Open link'}: ${r.streamer.name}`}
                  onClick={() => setOpen(r)}
                >
                  {r.submitted_at || r.call_at ? 'Details' : 'Link'}
                </Button>
              ),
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
                icon={ClipboardList}
                title="No onboarding yet"
                description="Open a campaign, choose Onboarding and turn it on. Its streamers then show up here."
                action={<Button onClick={() => navigate('/campaigns')}>Go to campaigns</Button>}
              />
            )
          }
        />
      </div>
      {open && (
        <OnboardingDialog
          enrollmentId={open.enrollment_id}
          name={open.streamer.name}
          onChange={reload}
          onClose={() => setOpen(undefined)}
        />
      )}
    </>
  );
}
