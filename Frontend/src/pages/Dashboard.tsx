import type { CampaignRow, Dashboard as DashboardData, InboxItem, SystemStatus } from '@agentry/shared';
import { Plus, TriangleAlert } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import CreateCampaignDialog from '../components/campaign/CreateCampaignDialog';
import CampaignProgress from '../components/dashboard/CampaignProgress';
import Funnel from '../components/dashboard/Funnel';
import MetricCards from '../components/dashboard/MetricCards';
import NeedsAttention from '../components/dashboard/NeedsAttention';
import OutreachChart from '../components/dashboard/OutreachChart';
import PageHeader from '../components/layout/PageHeader';
import Button from '../components/ui/Button';
import LoadState from '../components/ui/LoadState';
import Segmented from '../components/ui/Segmented';
import { channelName } from '../lib/labels';
import { useUser } from '../lib/session';
import { useApi } from '../lib/useApi';
import { useFilters } from '../lib/useFilters';

function ConnectionWarning({ data }: { data?: SystemStatus }) {
  const broken = data
    ? (['discord', 'email'] as const).filter((c) => !data.channels[c].enabled || !data.channels[c].connected)
    : [];
  if (broken.length === 0) return null;
  return (
    <div className="panel notice" role="status">
      <TriangleAlert size={16} aria-hidden className="tone-warning" />
      <ul>
        {broken.map((c) => (
          <li key={c}>
            <strong>{channelName[c]} isn't connected.</strong>{' '}
            {data?.channels[c].error ?? 'It has not been set up yet.'} Messages on it won't go out until this is fixed.{' '}
            <Link className="link" to="/settings/connections">
              View connections
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

const scopes = [
  { value: 'mine', label: 'My work' },
  { value: 'all', label: 'All work' },
];
const ranges = [7, 14, 30].map((value) => ({ value, label: `${value} days` }));

function greeting(hour = new Date().getHours()) {
  if (hour < 5 || hour >= 18) return 'Good evening';
  return hour < 12 ? 'Good morning' : 'Good afternoon';
}

function summary({ active_campaigns: running, failures }: DashboardData, replies: number, mine: boolean) {
  const waiting = replies + failures.length;
  const campaigns =
    running === 0
      ? `${mine ? 'None of your' : 'No'} campaigns are running`
      : mine
        ? `${running} of your campaigns ${running === 1 ? 'is' : 'are'} running`
        : `${running} ${running === 1 ? 'campaign is' : 'campaigns are'} running`;
  if (waiting === 0) return `${campaigns} and nothing is waiting for you.`;
  return (
    <>
      {campaigns} and{' '}
      <strong>
        {waiting} {waiting === 1 ? 'message needs' : 'messages need'} you
      </strong>
      .
    </>
  );
}

export default function Dashboard() {
  const filters = useFilters();
  const user = useUser();
  // Members start on their own campaigns, admins on everyone's.
  const usual = user.role === 'admin' ? 'all' : 'mine';
  const scope = scopes.find((s) => s.value === filters.get('work'))?.value ?? usual;
  const mine = scope === 'mine';
  const days = ranges.find((r) => String(r.value) === filters.get('days'))?.value ?? 7;
  const {
    data: loaded,
    error,
    reload,
    retry,
  } = useApi<DashboardData>(`/dashboard?days=${days}${mine ? '&mine=1' : ''}`, { pollMs: 30_000, keep: true });
  // While another range loads, the current one stays on screen.
  const last = useRef({ mine, data: loaded });
  if (loaded) last.current = { mine, data: loaded };
  const data = loaded ?? (error || last.current.mine !== mine ? undefined : last.current.data);
  const campaigns = useApi<CampaignRow[]>('/campaigns', { pollMs: 30_000, keep: true });
  const replies = useApi<InboxItem[]>(mine ? '/inbox?mine=1' : '/inbox', { pollMs: 30_000, keep: true });
  const status = useApi<SystemStatus>('/status', { pollMs: 30_000, keep: true });
  // Shown together: a warning or a longer greeting arriving late would push the page down.
  const settled = !status.loading && !replies.loading;
  const [creating, setCreating] = useState(false);

  return (
    <>
      <PageHeader
        title={greeting()}
        tabTitle="Dashboard"
        description={data && replies.data ? summary(data, replies.data.length, mine) : 'Loading your outreach'}
        actions={
          <>
            <Segmented
              label="Whose work"
              options={scopes}
              value={scope}
              onChange={(next) => filters.set('work', next === usual ? '' : next)}
            />
            <Segmented
              label="Date range"
              options={ranges}
              value={days}
              onChange={(next) => filters.set('days', next === 7 ? '' : String(next))}
            />
            <Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>
              New campaign
            </Button>
          </>
        }
      />
      {data && settled ? (
        <>
          <ConnectionWarning data={status.data} />
          <MetricCards data={data} />
          <div className="dashboard fill">
            <OutreachChart days={data.daily} />
            <Funnel funnel={data.funnel} days={data.daily.length} />
            <CampaignProgress
              campaigns={mine ? campaigns.data?.filter((c) => c.owner?.id === user.id) : campaigns.data}
              mine={mine}
              error={campaigns.error}
              onRetry={campaigns.retry}
            />
            <NeedsAttention
              replies={replies.data}
              error={replies.error}
              onRetry={replies.retry}
              failures={data.failures}
              onChange={reload}
            />
          </div>
        </>
      ) : (
        <LoadState what="the dashboard" error={error} onRetry={retry} />
      )}
      {creating && <CreateCampaignDialog onClose={() => setCreating(false)} />}
    </>
  );
}
