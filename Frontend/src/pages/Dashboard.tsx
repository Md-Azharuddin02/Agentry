import type { Activity, CampaignRow, Dashboard as DashboardData, FailedExecution, SystemStatus } from '@agentry/shared';
import {
  CircleAlert,
  CircleCheck,
  Clock,
  type LucideIcon,
  MessageSquare,
  RotateCcw,
  Send,
  TriangleAlert,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import PageHeader from '../components/layout/PageHeader';
import Button from '../components/ui/Button';
import DataTable from '../components/ui/DataTable';
import EmptyState from '../components/ui/EmptyState';
import LoadState from '../components/ui/LoadState';
import Progress from '../components/ui/Progress';
import Time from '../components/ui/Time';
import { api } from '../lib/api';
import { channelName } from '../lib/labels';
import { useAction, useApi } from '../lib/useApi';

const activityIcons: Record<Activity['kind'], { icon: LucideIcon; tone: string }> = {
  sent: { icon: Send, tone: 'tone-neutral' },
  reply: { icon: MessageSquare, tone: 'tone-info' },
  event: { icon: Clock, tone: 'tone-neutral' },
  failed: { icon: CircleAlert, tone: 'tone-error' },
};

function ConnectionWarning() {
  const { data } = useApi<SystemStatus>('/status', 30_000);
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

function Failures({ items, onChange }: { items: FailedExecution[]; onChange: () => void }) {
  const { run } = useAction();
  const [retrying, setRetrying] = useState<number>();
  const [showAll, setShowAll] = useState(false);

  const retry = async (f: FailedExecution) => {
    setRetrying(f.enrollment_id);
    await run(
      () => api(`/enrollments/${f.enrollment_id}/resume`, { method: 'POST', body: {} }),
      `Trying ${f.streamer.name} again`,
    );
    onChange();
    setRetrying(undefined);
  };

  return (
    <section className="panel">
      <div className="panel-head">
        <h2 className="panel-title">Failed, needs attention ({items.length})</h2>
      </div>
      {items.length === 0 ? (
        <EmptyState icon={CircleCheck} title="Nothing has failed" description="Failed messages will show up here." />
      ) : (
        <ul className="rows">
          {(showAll ? items : items.slice(0, 5)).map((f) => (
            <li key={f.enrollment_id}>
              <div>
                <Link className="link" to={`/streamers/${f.streamer.id}`}>
                  {f.streamer.name}
                </Link>
                <p>{f.error}</p>
                <p className="note">
                  {f.campaign.name}, <Time value={f.failed_at} />
                </p>
              </div>
              <Button
                size="sm"
                icon={RotateCcw}
                aria-label={`Retry ${f.streamer.name}`}
                loading={retrying === f.enrollment_id}
                disabled={retrying !== undefined && retrying !== f.enrollment_id}
                onClick={() => retry(f)}
              >
                Retry
              </Button>
            </li>
          ))}
          {items.length > 5 && (
            <li>
              <Button size="sm" variant="ghost" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
                {showAll ? 'Show fewer' : `Show all ${items.length}`}
              </Button>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}

function RecentActivity({ items }: { items: Activity[] }) {
  return (
    <section className="panel">
      <div className="panel-head">
        <h2 className="panel-title">Recent activity</h2>
      </div>
      {items.length === 0 ? (
        <EmptyState
          icon={Clock}
          title="No activity yet"
          description="Launch a campaign to start contacting streamers."
        />
      ) : (
        <ul className="rows">
          {items.map((a) => {
            const { icon: Icon, tone } = activityIcons[a.kind];
            return (
              <li key={a.id}>
                <Icon size={16} aria-hidden className={tone} />
                <div>
                  <p>
                    <Link className="link" to={`/streamers/${a.streamer.id}`}>
                      {a.streamer.name}
                    </Link>{' '}
                    {a.text}
                  </p>
                  {a.campaign && <p className="note">{a.campaign.name}</p>}
                </div>
                <span className="note">
                  <Time value={a.created_at} />
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function ActiveCampaigns() {
  const { data = [], loading, error, retry } = useApi<CampaignRow[]>('/campaigns', 30_000);
  return (
    <section className="stack">
      <div className="section-head">
        <h2>Active campaigns</h2>
        <Link className="link" to="/campaigns">
          All campaigns
        </Link>
      </div>
      <DataTable
        label="Active campaigns"
        rows={data.filter((c) => c.status === 'active')}
        rowKey={(c) => c.id}
        rowLabel={(c) => c.name}
        loading={loading}
        error={error}
        onRetry={retry}
        columns={[
          {
            key: 'name',
            header: 'Campaign',
            sortValue: (c) => c.name,
            cell: (c) => (
              <Link className="link" to={`/campaigns/${c.id}`}>
                {c.name}
              </Link>
            ),
          },
          {
            key: 'progress',
            header: 'Completed',
            sortValue: (c) => (c.total ? c.completed / c.total : 0),
            cell: (c) => <Progress done={c.completed} total={c.total} />,
          },
          {
            key: 'needs',
            header: 'Need a reply',
            align: 'right',
            sortValue: (c) => c.needs_human,
            cell: (c) => c.needs_human,
          },
          {
            key: 'last',
            header: 'Last activity',
            sortValue: (c) => c.last_activity_at,
            cell: (c) => <Time value={c.last_activity_at} />,
          },
        ]}
        empty={
          <EmptyState
            icon={Send}
            title="No active campaigns"
            description="Launch a draft or resume a paused campaign to continue outreach."
          />
        }
      />
    </section>
  );
}

export default function Dashboard() {
  const { data, error, reload, retry } = useApi<DashboardData>('/dashboard', 30_000);
  return (
    <>
      <PageHeader title="Dashboard" description="Outreach activity and anything that needs attention." />
      <ConnectionWarning />
      {data ? (
        <>
          <dl className="panel metrics">
            <div>
              <dt>Active campaigns</dt>
              <dd>{data.active_campaigns}</dd>
            </div>
            <div>
              <dt>Streamers contacted</dt>
              <dd>{data.contacted}</dd>
            </div>
            <div>
              <dt>Pending responses</dt>
              <dd>{data.pending}</dd>
            </div>
            <div>
              <dt>Successful conversions</dt>
              <dd>{data.conversions}</dd>
            </div>
          </dl>
          <ActiveCampaigns />
          <div className="split">
            <RecentActivity items={data.activity} />
            <Failures items={data.failures} onChange={reload} />
          </div>
        </>
      ) : (
        <LoadState what="the dashboard" error={error} onRetry={retry} />
      )}
    </>
  );
}
