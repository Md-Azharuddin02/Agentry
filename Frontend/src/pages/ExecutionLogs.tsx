import type { CampaignRow, ExecutionRow } from '@agentry/shared';
import { RotateCw, ScrollText, Search } from 'lucide-react';
import { Link } from 'react-router';
import { useRetry } from '../components/automation/useRetry';
import PageHeader from '../components/layout/PageHeader';
import Badge from '../components/ui/Badge';
import Button from '../components/ui/Button';
import DataTable from '../components/ui/DataTable';
import EmptyState from '../components/ui/EmptyState';
import Input from '../components/ui/Input';
import Select from '../components/ui/Select';
import { exactTime } from '../components/ui/Time';
import { channelName, executionStep, outreachStatus } from '../lib/labels';
import { useApi } from '../lib/useApi';
import { useFilters } from '../lib/useFilters';

export default function ExecutionLogs() {
  const { data, error, loading, reload, retry } = useApi<ExecutionRow[]>('/executions', { pollMs: 30_000, keep: true });
  const { data: campaigns = [] } = useApi<CampaignRow[]>('/campaigns', { keep: true });
  const filters = useFilters();
  const { ask, dialog } = useRetry(reload);

  const query = filters.get('q').trim().toLowerCase();
  const status = filters.get('status');
  const campaign = filters.get('campaign');
  const channel = filters.get('channel');
  const rows = (data ?? []).filter(
    (r) =>
      (r.streamer.name.toLowerCase().includes(query) || String(r.enrollment_id) === query.replace(/^#/, '')) &&
      (!status || r.status === status) &&
      (!campaign || String(r.campaign.id) === campaign) &&
      (!channel || r.channel === channel),
  );

  return (
    <>
      <PageHeader title="Execution logs" description="What each workflow did for each streamer, and what failed." />
      <div className="stack fill">
        <div className="toolbar">
          <Input
            label="Search executions"
            hideLabel
            type="search"
            icon={Search}
            placeholder="Search streamer or ID"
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
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <Select label="Channel" hideLabel value={channel} onChange={(e) => filters.set('channel', e.target.value)}>
            <option value="">All channels</option>
            {Object.entries(channelName).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </div>
        <DataTable
          label="Executions"
          rows={rows}
          rowKey={(r) => r.enrollment_id}
          rowLabel={(r) => `${r.streamer.name}, ${r.campaign.name}`}
          loading={loading}
          error={error}
          onRetry={retry}
          columns={[
            {
              key: 'id',
              header: 'ID',
              sortValue: (r) => r.enrollment_id,
              cell: (r) => (
                <Link
                  className="link mono"
                  to={`/logs/${r.enrollment_id}`}
                  aria-label={`Execution ${r.enrollment_id}, ${r.streamer.name}`}
                >
                  #{r.enrollment_id}
                </Link>
              ),
            },
            {
              key: 'status',
              header: 'Status',
              sortValue: (r) => outreachStatus[r.status].label,
              cell: (r) => <Badge tone={outreachStatus[r.status].tone}>{outreachStatus[r.status].label}</Badge>,
            },
            {
              key: 'streamer',
              header: 'Streamer',
              sortValue: (r) => r.streamer.name,
              cell: (r) => (
                <Link className="link truncate" title={r.streamer.name} to={`/streamers/${r.streamer.id}`}>
                  {r.streamer.name}
                </Link>
              ),
            },
            {
              key: 'time',
              header: 'Last run',
              sortValue: (r) => r.updated_at,
              cell: (r) => (
                <time className="mono" dateTime={r.updated_at}>
                  {exactTime(r.updated_at)}
                </time>
              ),
            },
            { key: 'step', header: 'Current step', cell: executionStep },
            { key: 'channel', header: 'Channel', cell: (r) => (r.channel ? channelName[r.channel] : 'None yet') },
            {
              key: 'error',
              header: 'Error',
              cell: (r) =>
                r.error ? (
                  <span className="error-cell truncate" title={r.error}>
                    {r.error}
                  </span>
                ) : (
                  <span className="muted">None</span>
                ),
            },
            {
              key: 'actions',
              header: 'Actions',
              align: 'right',
              cell: (r) =>
                r.status === 'failed' && (
                  <Button size="sm" icon={RotateCw} aria-label={`Retry ${r.streamer.name}`} onClick={() => ask([r])}>
                    Retry
                  </Button>
                ),
            },
          ]}
          bulkActions={(selected) => {
            const failed = selected.filter((r) => r.status === 'failed');
            return (
              <Button size="sm" icon={RotateCw} disabled={!failed.length} onClick={() => ask(failed)}>
                Retry failed ({failed.length})
              </Button>
            );
          }}
          empty={
            data?.length ? (
              <EmptyState
                icon={Search}
                title="No executions match"
                description="Try a different streamer or filter."
                action={<Button onClick={filters.clear}>Clear filters</Button>}
              />
            ) : (
              <EmptyState
                icon={ScrollText}
                title="Nothing has run yet"
                description="Launch a campaign and each streamer's progress is recorded here."
                action={
                  <Link className="btn btn-secondary" to="/campaigns">
                    Go to campaigns
                  </Link>
                }
              />
            )
          }
        />
      </div>
      {dialog}
    </>
  );
}
