import type { Campaign as CampaignData } from '@agentry/shared';
import { Pause, Play, Trash2, Upload } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import CampaignDetails from '../components/campaign/CampaignDetails';
import CampaignOnboarding from '../components/campaign/CampaignOnboarding';
import CampaignStreamers from '../components/campaign/CampaignStreamers';
import ImportDialog from '../components/campaign/ImportDialog';
import PlanSummary from '../components/campaign/PlanSummary';
import { useCampaignActions } from '../components/campaign/useCampaignActions';
import PageHeader from '../components/layout/PageHeader';
import Badge from '../components/ui/Badge';
import Button from '../components/ui/Button';
import LoadState from '../components/ui/LoadState';
import Tabs from '../components/ui/Tabs';
import { campaignStatus } from '../lib/labels';
import { useApi } from '../lib/useApi';

const tabs = [
  { id: 'streamers', label: 'Streamers' },
  { id: 'plan', label: 'Workflow' },
  { id: 'onboarding', label: 'Onboarding' },
  { id: 'details', label: 'Details' },
] as const;

export default function Campaign() {
  const { id = '', tab } = useParams();
  const navigate = useNavigate();
  const { data: campaign, error, reload, retry } = useApi<CampaignData>(`/campaigns/${id}`, { pollMs: 30_000 });
  const [importing, setImporting] = useState(false);
  // Remounts the streamer list so an import shows up at once.
  const [imports, setImports] = useState(0);
  const { ask, dialog } = useCampaignActions((kind) => (kind === 'delete' ? navigate('/campaigns') : reload()));
  const current = tabs.find((t) => t.id === tab)?.id ?? 'streamers';

  if (!campaign) {
    return (
      <>
        <PageHeader title="Campaign" />
        <LoadState what="this campaign" error={error} onRetry={retry} />
        {error && (
          <Link className="link" to="/campaigns">
            Back to campaigns
          </Link>
        )}
      </>
    );
  }

  const status = campaignStatus[campaign.status];
  return (
    <>
      <PageHeader
        title={campaign.name}
        description={campaign.goal ? `Goal: ${campaign.goal}` : 'No goal set'}
        actions={
          <>
            <Button icon={Trash2} aria-label="Delete campaign" onClick={() => ask('delete', [campaign])} />
            <Button icon={Upload} onClick={() => setImporting(true)}>
              Import streamers
            </Button>
            {campaign.status === 'active' ? (
              <Button icon={Pause} onClick={() => ask('pause', [campaign])}>
                Pause
              </Button>
            ) : (
              <Button variant="primary" icon={Play} onClick={() => ask('launch', [campaign])}>
                Launch
              </Button>
            )}
          </>
        }
      />
      <div className="meta">
        <Badge tone={status.tone}>{status.label}</Badge>
        <span>
          {campaign.total} {campaign.total === 1 ? 'streamer' : 'streamers'}
        </span>
        <span>{campaign.owner ? `Owned by ${campaign.owner.name}` : 'No owner'}</span>
      </div>
      <dl className="panel metrics">
        <div>
          <dt>Completed</dt>
          <dd>{campaign.completed}</dd>
        </div>
        <div>
          <dt>In progress</dt>
          <dd>{campaign.in_progress}</dd>
        </div>
        <div>
          <dt>Need a reply</dt>
          <dd>{campaign.needs_human}</dd>
        </div>
        <div>
          <dt>Dropped off</dt>
          <dd>{campaign.dropped}</dd>
        </div>
      </dl>
      <Tabs
        label="Campaign sections"
        tabs={[...tabs]}
        value={current}
        onChange={(next) => navigate(`/campaigns/${id}/${next}`, { replace: true })}
      >
        {current === 'streamers' && (
          <CampaignStreamers key={imports} campaign={campaign} onImport={() => setImporting(true)} onChange={reload} />
        )}
        {current === 'plan' && <PlanSummary campaign={campaign} />}
        {current === 'onboarding' && <CampaignOnboarding key={campaign.id} campaignId={campaign.id} />}
        {current === 'details' && <CampaignDetails key={campaign.id} campaign={campaign} onSaved={reload} />}
      </Tabs>
      {importing && (
        <ImportDialog
          campaignId={campaign.id}
          active={campaign.status === 'active'}
          onImported={() => {
            setImports((n) => n + 1);
            reload();
          }}
          onClose={() => setImporting(false)}
        />
      )}
      {dialog}
    </>
  );
}
