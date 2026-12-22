import { Copy, Ellipsis, Info, Megaphone, Pause, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { type FormEvent, useId, useState } from 'react';
import PageHeader from '../components/layout/PageHeader';
import Badge, { type Tone } from '../components/ui/Badge';
import Button from '../components/ui/Button';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import DataTable, { type Column } from '../components/ui/DataTable';
import Dropdown from '../components/ui/Dropdown';
import EmptyState from '../components/ui/EmptyState';
import Input, { Textarea } from '../components/ui/Input';
import Modal from '../components/ui/Modal';
import Select from '../components/ui/Select';
import Tabs from '../components/ui/Tabs';
import { useToast } from '../components/ui/Toast';
import Tooltip from '../components/ui/Tooltip';
import './components.css';

type Status = 'active' | 'paused' | 'draft' | 'failed';
interface Sample {
  id: number;
  name: string;
  status: Status;
  channel: string;
  streamers: number;
  done: number;
  owner: string;
}

const statuses: Record<Status, { label: string; tone: Tone }> = {
  active: { label: 'Active', tone: 'success' },
  paused: { label: 'Paused', tone: 'warning' },
  draft: { label: 'Draft', tone: 'neutral' },
  failed: { label: 'Needs attention', tone: 'error' },
};

const names = [
  'Spring creator intro calls',
  'Discord partner onboarding',
  'Contract renewals: variety streamers',
  'Charity marathon sign-ups',
  'Gaming chair sponsorship',
  'Missing payout details',
];
const statusOrder: Status[] = ['active', 'active', 'paused', 'draft', 'failed'];
const samples: Sample[] = Array.from({ length: 23 }, (_, i) => {
  const streamers = 24 + ((i * 53) % 260);
  return {
    id: i + 1,
    name: `${names[i % names.length]}${i < names.length ? '' : ` ${Math.floor(i / names.length) + 1}`}`,
    status: statusOrder[i % statusOrder.length] ?? 'draft',
    channel: ['Discord, Email', 'Discord', 'Email'][i % 3] ?? 'Email',
    streamers,
    done: Math.round((streamers * ((i * 17) % 100)) / 100),
    owner: ['Priya N.', 'Marcus L.', 'Elena R.'][i % 3] ?? '',
  };
});

const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 900));

function TableDemo({ onCreate }: { onCreate: () => void }) {
  const toast = useToast();
  const [rows, setRows] = useState(samples);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [state, setState] = useState<'ready' | 'loading' | 'empty' | 'error'>('ready');
  const [deleting, setDeleting] = useState<Sample[]>();

  const filtered = rows.filter(
    (r) => r.name.toLowerCase().includes(query.trim().toLowerCase()) && (!status || r.status === status),
  );
  const patch = (targets: Sample[], next: Status) =>
    setRows((all) => all.map((r) => (targets.includes(r) ? { ...r, status: next } : r)));

  const columns: Column<Sample>[] = [
    { key: 'name', header: 'Campaign', cell: (r) => r.name, sortValue: (r) => r.name },
    {
      key: 'status',
      header: 'Status',
      cell: (r) => <Badge tone={statuses[r.status].tone}>{statuses[r.status].label}</Badge>,
      sortValue: (r) => statuses[r.status].label,
    },
    { key: 'channel', header: 'Channels', cell: (r) => r.channel },
    { key: 'streamers', header: 'Streamers', align: 'right', cell: (r) => r.streamers, sortValue: (r) => r.streamers },
    {
      key: 'done',
      header: 'Completed',
      align: 'right',
      cell: (r) => `${r.done} of ${r.streamers}`,
      sortValue: (r) => r.done / r.streamers,
    },
    { key: 'owner', header: 'Owner', cell: (r) => r.owner, sortValue: (r) => r.owner },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      cell: (r) => (
        <Dropdown
          label={`Actions for ${r.name}`}
          icon={Ellipsis}
          variant="ghost"
          size="sm"
          items={[
            {
              label: 'Pause',
              icon: Pause,
              disabled: r.status !== 'active',
              onSelect: () => {
                patch([r], 'paused');
                toast(`${r.name} paused`);
              },
            },
            { label: 'Delete', icon: Trash2, danger: true, onSelect: () => setDeleting([r]) },
          ]}
        />
      ),
    },
  ];

  return (
    <Tabs
      label="Table state"
      value={state}
      onChange={setState}
      tabs={[
        { id: 'ready', label: 'With data' },
        { id: 'loading', label: 'Loading' },
        { id: 'empty', label: 'Empty' },
        { id: 'error', label: 'Error' },
      ]}
    >
      <div className="toolbar">
        <Input
          label="Search campaigns"
          hideLabel
          type="search"
          icon={Search}
          placeholder="Search campaigns"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Select label="Status" hideLabel value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          {Object.entries(statuses).map(([value, { label }]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      </div>
      <DataTable
        label="Campaigns"
        columns={columns}
        rows={state === 'empty' ? [] : filtered}
        rowKey={(r) => r.id}
        rowLabel={(r) => r.name}
        pageSize={10}
        loading={state === 'loading'}
        error={state === 'error' ? 'The server did not respond. Check your connection and try again.' : undefined}
        onRetry={() => setState('ready')}
        empty={
          state === 'ready' && rows.length > 0 ? (
            <EmptyState
              icon={Search}
              title="No campaigns match"
              description="Try a different name or status."
              action={
                <Button
                  onClick={() => {
                    setQuery('');
                    setStatus('');
                  }}
                >
                  Clear filters
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={Megaphone}
              title="No campaigns yet"
              description="Create a campaign to start contacting streamers on Discord and email."
              action={
                <Button icon={Plus} onClick={onCreate}>
                  Create campaign
                </Button>
              }
            />
          )
        }
        bulkActions={(selected, clear) => (
          <>
            <Button
              size="sm"
              icon={Pause}
              onClick={() => {
                const active = selected.filter((r) => r.status === 'active');
                patch(active, 'paused');
                clear();
                toast(
                  active.length ? `${active.length} paused` : 'None of these are active',
                  active.length ? 'success' : 'info',
                );
              }}
            >
              Pause
            </Button>
            <Button size="sm" icon={Trash2} onClick={() => setDeleting(selected)}>
              Delete
            </Button>
          </>
        )}
      />
      {deleting && (
        <ConfirmDialog
          title={deleting.length === 1 ? 'Delete campaign?' : `Delete ${deleting.length} campaigns?`}
          confirmLabel={deleting.length === 1 ? 'Delete campaign' : 'Delete campaigns'}
          icon={Trash2}
          onClose={() => setDeleting(undefined)}
          onConfirm={async () => {
            await pause();
            setRows((all) => all.filter((r) => !deleting.some((d) => d.id === r.id)));
            toast(deleting.length === 1 ? 'Campaign deleted' : `${deleting.length} campaigns deleted`);
          }}
        >
          Outreach stops and the message history is removed. This can't be undone.
        </ConfirmDialog>
      )}
    </Tabs>
  );
}

function CreateDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const formId = useId();
  const [name, setName] = useState('');
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError('Enter a campaign name.');
    setSaving(true);
    await pause();
    toast(`${name.trim()} created (sample only, not saved)`);
    onClose();
  };

  return (
    <Modal
      title="Create campaign"
      onClose={onClose}
      busy={saving}
      footer={
        <>
          <Button disabled={saving} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant="primary" loading={saving}>
            Create campaign
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="form">
        <Input
          label="Campaign name"
          value={name}
          error={error}
          onChange={(e) => {
            setName(e.target.value);
            setError(undefined);
          }}
        />
        <Textarea label="Goal" hint="What should each streamer do? For example: book an intro call." />
      </form>
    </Modal>
  );
}

export default function Components() {
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [failing, setFailing] = useState(false);

  return (
    <>
      <PageHeader
        title="Components"
        description="Review page for the shared interface. Development only, sample data."
        actions={
          <Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>
            Create campaign
          </Button>
        }
      />

      <section className="demo">
        <h2>Table</h2>
        <TableDemo onCreate={() => setCreating(true)} />
      </section>

      <section className="demo">
        <h2>Buttons and menus</h2>
        <div className="demo-row">
          <Button variant="primary" onClick={() => toast('Changes saved')}>
            Show success
          </Button>
          <Button onClick={() => toast('Discord is reconnecting', 'info')}>Show information</Button>
          <Button onClick={() => toast("Email wasn't sent. Check the address and try again.", 'error')}>
            Show error
          </Button>
          <Button variant="danger" icon={Trash2} onClick={() => setFailing(true)}>
            Delete (fails)
          </Button>
          <Button loading>Saving</Button>
          <Button disabled>Disabled</Button>
          <Dropdown
            label="More"
            items={[
              { label: 'Edit', icon: Pencil, onSelect: () => toast('Edit selected', 'info') },
              { label: 'Duplicate', icon: Copy, onSelect: () => toast('Duplicate selected', 'info') },
            ]}
          />
          <Tooltip label="Streamers who replied but have not finished the goal">
            <Button
              variant="ghost"
              icon={Info}
              aria-label="About pending responses"
              onClick={() => toast('Tooltips also open on keyboard focus', 'info')}
            />
          </Tooltip>
        </div>
      </section>

      <section className="demo">
        <h2>Form fields</h2>
        <div className="demo-grid">
          <Input label="Reply address" type="email" hint="Streamers reply to this address." />
          <Input label="Discord server ID" defaultValue="1182" error="A server ID has 17 to 20 digits." />
          <Input label="Sender name" defaultValue="Northwind Talent" success="Available" />
          <Input label="Organization" defaultValue="Northwind Talent" disabled />
          <Select label="First contact">
            <option>Discord</option>
            <option>Email</option>
          </Select>
          <Textarea label="Internal note" placeholder="Only your team sees this" />
        </div>
      </section>

      <section className="demo">
        <h2>Badges and type</h2>
        <div className="demo-row">
          {Object.values(statuses).map(({ label, tone }) => (
            <Badge key={label} tone={tone}>
              {label}
            </Badge>
          ))}
          <Badge tone="info">Waiting for reply</Badge>
          <code>exec_7f3a91c2</code>
        </div>
      </section>

      {creating && <CreateDialog onClose={() => setCreating(false)} />}
      {failing && (
        <ConfirmDialog
          title="Delete workflow?"
          confirmLabel="Delete workflow"
          icon={Trash2}
          onClose={() => setFailing(false)}
          onConfirm={async () => {
            await pause();
            throw new Error('This workflow is used by 2 active campaigns. Pause them first.');
          }}
        >
          This sample always fails, to show how errors appear.
        </ConfirmDialog>
      )}
    </>
  );
}
