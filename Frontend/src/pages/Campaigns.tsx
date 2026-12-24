import type { CampaignRow, User } from '@agentry/shared';
import { Ellipsis, Megaphone, Pause, Play, Plus, Search, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import CreateCampaignDialog from '../components/campaign/CreateCampaignDialog';
import { useCampaignActions } from '../components/campaign/useCampaignActions';
import PageHeader from '../components/layout/PageHeader';
import Badge from '../components/ui/Badge';
import Button from '../components/ui/Button';
import DataTable from '../components/ui/DataTable';
import Dropdown from '../components/ui/Dropdown';
import EmptyState from '../components/ui/EmptyState';
import Input from '../components/ui/Input';
import Progress from '../components/ui/Progress';
import Select from '../components/ui/Select';
import Time from '../components/ui/Time';
import { campaignStatus, channelList, channelName } from '../lib/labels';
import { useApi } from '../lib/useApi';
import { useFilters } from '../lib/useFilters';

export default function Campaigns() {
  const { data, error, loading, reload, retry } = useApi<CampaignRow[]>('/campaigns', { pollMs: 30_000, keep: true });
  const { data: users = [] } = useApi<User[]>('/users');
  const filters = useFilters();
  const { ask, dialog } = useCampaignActions(reload);
  const [creating, setCreating] = useState(false);

  const query = filters.get('q').trim().toLowerCase();
  const status = filters.get('status');
  const channel = filters.get('channel');
  const owner = filters.get('owner');
  const rows = (data ?? []).filter(
    (c) =>
      c.name.toLowerCase().includes(query) &&
      (!status || c.status === status) &&
      (!channel || c.channels.some((name) => name === channel)) &&
      (!owner || String(c.owner?.id) === owner),
  );

  return (
    <>
      <PageHeader
        title="Campaigns"
        description="Every outreach campaign and how it is progressing."
        actions={
          <Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>
            Create campaign
          </Button>
        }
      />
      <div className="stack fill">
        <div className="toolbar">
          <Input
            label="Search campaigns"
            hideLabel
            type="search"
            icon={Search}
            placeholder="Search campaigns"
            value={filters.get('q')}
            onChange={(e) => filters.set('q', e.target.value)}
          />
          <Select label="Status" hideLabel value={status} onChange={(e) => filters.set('status', e.target.value)}>
            <option value="">All statuses</option>
            {Object.entries(campaignStatus).map(([value, { label }]) => (
              <option key={value} value={value}>
                {label}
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
          <Select label="Owner" hideLabel value={owner} onChange={(e) => filters.set('owner', e.target.value)}>
            <option value="">All owners</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </Select>
        </div>
        <DataTable
          label="Campaigns"
          rows={rows}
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
                <Link className="link truncate" title={c.name} to={`/campaigns/${c.id}`}>
                  {c.name}
                </Link>
              ),
            },
            {
              key: 'status',
              header: 'Status',
              sortValue: (c) => campaignStatus[c.status].label,
              cell: (c) => <Badge tone={campaignStatus[c.status].tone}>{campaignStatus[c.status].label}</Badge>,
            },
            { key: 'streamers', header: 'Streamers', align: 'right', sortValue: (c) => c.total, cell: (c) => c.total },
            { key: 'channels', header: 'Channels', cell: (c) => channelList(c.channels) },
            {
              key: 'progress',
              header: 'Completed',
              sortValue: (c) => (c.total ? c.completed / c.total : 0),
              cell: (c) => <Progress done={c.completed} total={c.total} />,
            },
            {
              key: 'last',
              header: 'Last activity',
              sortValue: (c) => c.last_activity_at,
              cell: (c) => <Time value={c.last_activity_at} empty="None yet" />,
            },
            {
              key: 'owner',
              header: 'Owner',
              sortValue: (c) => c.owner?.name ?? null,
              cell: (c) => c.owner?.name ?? <span className="muted">No owner</span>,
            },
            {
              key: 'actions',
              header: 'Actions',
              align: 'right',
              cell: (c) => (
                <Dropdown
                  label={`Actions for ${c.name}`}
                  icon={Ellipsis}
                  variant="ghost"
                  size="sm"
                  items={[
                    c.status === 'active'
                      ? { label: 'Pause', icon: Pause, onSelect: () => ask('pause', [c]) }
                      : { label: 'Launch', icon: Play, onSelect: () => ask('launch', [c]) },
                    { label: 'Delete', icon: Trash2, danger: true, onSelect: () => ask('delete', [c]) },
                  ]}
                />
              ),
            },
          ]}
          bulkActions={(selected) => {
            const active = selected.filter((c) => c.status === 'active');
            const inactive = selected.filter((c) => c.status !== 'active');
            return (
              <>
                <Button size="sm" icon={Play} disabled={!inactive.length} onClick={() => ask('launch', inactive)}>
                  Launch
                </Button>
                <Button size="sm" icon={Pause} disabled={!active.length} onClick={() => ask('pause', active)}>
                  Pause
                </Button>
                <Button size="sm" icon={Trash2} onClick={() => ask('delete', selected)}>
                  Delete
                </Button>
              </>
            );
          }}
          empty={
            data?.length ? (
              <EmptyState
                icon={Search}
                title="No campaigns match"
                description="Try a different name or filter."
                action={<Button onClick={filters.clear}>Clear filters</Button>}
              />
            ) : (
              <EmptyState
                icon={Megaphone}
                title="No campaigns yet"
                description="Create a campaign to start contacting streamers on Discord and email."
                action={
                  <Button icon={Plus} onClick={() => setCreating(true)}>
                    Create campaign
                  </Button>
                }
              />
            )
          }
        />
      </div>
      {creating && <CreateCampaignDialog onClose={() => setCreating(false)} />}
      {dialog}
    </>
  );
}
