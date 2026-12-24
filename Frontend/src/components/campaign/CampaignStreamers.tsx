import type { Campaign, EnrollmentRow } from '@agentry/shared';
import { CircleCheck, CircleStop, Search, Upload, Users } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../../lib/api';
import { outreachStatus, stepPosition } from '../../lib/labels';
import { useApi } from '../../lib/useApi';
import { useFilters } from '../../lib/useFilters';
import Badge from '../ui/Badge';
import Button from '../ui/Button';
import ConfirmDialog from '../ui/ConfirmDialog';
import DataTable from '../ui/DataTable';
import EmptyState from '../ui/EmptyState';
import Input from '../ui/Input';
import Select from '../ui/Select';
import Time from '../ui/Time';
import { useToast } from '../ui/Toast';

const bulk = {
  complete: {
    title: 'Mark as completed?',
    label: 'Mark completed',
    done: 'marked completed',
    icon: CircleCheck,
    variant: 'primary',
    text: 'These streamers have reached the goal. They get no more automated messages from this campaign.',
  },
  stop: {
    title: 'Stop outreach?',
    label: 'Stop outreach',
    done: 'stopped',
    icon: CircleStop,
    variant: 'danger',
    text: 'These streamers get no more automated messages from this campaign. You can resume each one from their profile.',
  },
} as const;

interface CampaignStreamersProps {
  campaign: Campaign;
  onImport: () => void;
  onChange: () => void;
}

export default function CampaignStreamers({ campaign, onImport, onChange }: CampaignStreamersProps) {
  const { data, error, loading, reload, retry } = useApi<EnrollmentRow[]>(`/campaigns/${campaign.id}/enrollments`, {
    pollMs: 30_000,
    keep: true,
  });
  const filters = useFilters();
  const toast = useToast();
  const [asking, setAsking] = useState<{ kind: keyof typeof bulk; ids: number[]; clear: () => void }>();

  const query = filters.get('q').trim().toLowerCase();
  const status = filters.get('status');
  const rows = (data ?? []).filter(
    (r) =>
      (!status || r.status === status) &&
      [r.name, r.email, r.discord_handle].some((value) => value?.toLowerCase().includes(query)),
  );

  const confirm = async () => {
    if (!asking) return;
    const { kind, ids, clear } = asking;
    const results = await Promise.allSettled(ids.map((id) => api(`/enrollments/${id}/${kind}`, { method: 'POST' })));
    const failed = ids.filter((_, i) => results[i]?.status === 'rejected');
    reload();
    onChange();
    if (failed.length) {
      setAsking({ kind, ids: failed, clear });
      throw new Error(`${failed.length} of ${ids.length} couldn't be updated. Try again.`);
    }
    clear();
    toast(`${ids.length} ${ids.length === 1 ? 'streamer' : 'streamers'} ${bulk[kind].done}`);
  };

  return (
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
      </div>
      <DataTable
        label="Streamers"
        rows={rows}
        rowKey={(r) => r.id}
        rowLabel={(r) => r.name}
        loading={loading}
        error={error}
        onRetry={retry}
        columns={[
          {
            key: 'name',
            header: 'Streamer',
            sortValue: (r) => r.name,
            cell: (r) => (
              <Link className="link truncate" title={r.name} to={`/streamers/${r.streamer_id}`}>
                {r.name}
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
            key: 'step',
            header: 'Current step',
            cell: (r) => stepPosition(campaign.sequence, r.step_id, r.status),
          },
          {
            key: 'sent',
            header: 'Messages sent',
            align: 'right',
            sortValue: (r) => r.sent_count,
            cell: (r) => r.sent_count,
          },
          {
            key: 'reply',
            header: 'Last reply',
            sortValue: (r) => r.last_reply_at,
            cell: (r) => <Time value={r.last_reply_at} empty="None yet" />,
          },
          {
            key: 'updated',
            header: 'Last activity',
            sortValue: (r) => r.updated_at,
            cell: (r) => <Time value={r.updated_at} />,
          },
        ]}
        bulkActions={(selected, clear) =>
          (['complete', 'stop'] as const).map((kind) => (
            <Button
              key={kind}
              size="sm"
              icon={bulk[kind].icon}
              onClick={() => setAsking({ kind, ids: selected.map((r) => r.id), clear })}
            >
              {bulk[kind].label}
            </Button>
          ))
        }
        empty={
          data?.length ? (
            <EmptyState
              icon={Search}
              title="No streamers match"
              description="Try a different name or status."
              action={<Button onClick={filters.clear}>Clear filters</Button>}
            />
          ) : (
            <EmptyState
              icon={Users}
              title="No streamers yet"
              description="Paste them from a spreadsheet or upload a CSV file."
              action={
                <Button icon={Upload} onClick={onImport}>
                  Import streamers
                </Button>
              }
            />
          )
        }
      />
      {asking && (
        <ConfirmDialog
          title={bulk[asking.kind].title}
          confirmLabel={`${bulk[asking.kind].label} (${asking.ids.length})`}
          icon={bulk[asking.kind].icon}
          variant={bulk[asking.kind].variant}
          onConfirm={confirm}
          onClose={() => setAsking(undefined)}
        >
          {bulk[asking.kind].text}
        </ConfirmDialog>
      )}
    </div>
  );
}
