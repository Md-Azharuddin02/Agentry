import type { WorkflowRow } from '@agentry/shared';
import { Search, Workflow } from 'lucide-react';
import { Link } from 'react-router';
import PageHeader from '../components/layout/PageHeader';
import Badge, { type Tone } from '../components/ui/Badge';
import Button from '../components/ui/Button';
import DataTable from '../components/ui/DataTable';
import EmptyState from '../components/ui/EmptyState';
import Input from '../components/ui/Input';
import Select from '../components/ui/Select';
import Time from '../components/ui/Time';
import { campaignStatus, channelList } from '../lib/labels';
import { useApi } from '../lib/useApi';
import { useFilters } from '../lib/useFilters';

const versions: Record<string, { label: string; tone: Tone }> = {
  published: { label: 'Published', tone: 'success' },
  changed: { label: 'Unpublished changes', tone: 'warning' },
  none: { label: 'Not published', tone: 'neutral' },
};
const versionOf = (w: WorkflowRow) => (!w.published_at ? 'none' : w.has_changes ? 'changed' : 'published');

export default function Workflows() {
  const { data, error, loading, retry } = useApi<WorkflowRow[]>('/workflows', { pollMs: 30_000, keep: true });
  const filters = useFilters();
  const query = filters.get('q').trim().toLowerCase();
  const version = filters.get('version');
  const rows = (data ?? []).filter(
    (w) => w.name.toLowerCase().includes(query) && (!version || versionOf(w) === version),
  );
  return (
    <>
      <PageHeader title="Workflows" description="The automated steps each campaign follows." />
      <div className="stack fill">
        <div className="toolbar">
          <Input
            label="Search workflows"
            hideLabel
            type="search"
            icon={Search}
            placeholder="Search workflows"
            value={filters.get('q')}
            onChange={(e) => filters.set('q', e.target.value)}
          />
          <Select label="Version" hideLabel value={version} onChange={(e) => filters.set('version', e.target.value)}>
            <option value="">All versions</option>
            {Object.entries(versions).map(([value, { label }]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </div>
        <DataTable
          label="Workflows"
          rows={rows}
          rowKey={(w) => w.campaign_id}
          rowLabel={(w) => w.name}
          loading={loading}
          error={error}
          onRetry={retry}
          columns={[
            {
              key: 'name',
              header: 'Campaign workflow',
              sortValue: (w) => w.name,
              cell: (w) => (
                <Link className="link truncate" title={w.name} to={`/workflows/${w.campaign_id}`}>
                  {w.name}
                </Link>
              ),
            },
            {
              key: 'version',
              header: 'Version',
              sortValue: (w) => versions[versionOf(w)]?.label ?? '',
              cell: (w) => <Badge tone={versions[versionOf(w)]?.tone}>{versions[versionOf(w)]?.label}</Badge>,
            },
            {
              key: 'campaign',
              header: 'Campaign',
              sortValue: (w) => campaignStatus[w.campaign_status].label,
              cell: (w) => (
                <Badge tone={campaignStatus[w.campaign_status].tone}>{campaignStatus[w.campaign_status].label}</Badge>
              ),
            },
            { key: 'steps', header: 'Steps', align: 'right', sortValue: (w) => w.steps, cell: (w) => w.steps },
            { key: 'channels', header: 'Channels', cell: (w) => channelList(w.channels) },
            {
              key: 'edited',
              header: 'Last edited',
              sortValue: (w) => w.edited_at,
              cell: (w) => <Time value={w.edited_at} />,
            },
          ]}
          empty={
            data?.length ? (
              <EmptyState
                icon={Search}
                title="No workflows match"
                description="Try a different name or version."
                action={<Button onClick={filters.clear}>Clear filters</Button>}
              />
            ) : (
              <EmptyState
                icon={Workflow}
                title="No workflows yet"
                description="Each campaign has one workflow. Create a campaign to build its workflow."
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
    </>
  );
}
