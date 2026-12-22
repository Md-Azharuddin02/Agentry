import type { StreamerDetail, User } from '@agentry/shared';
import { Link, useParams } from 'react-router';
import PageHeader from '../components/layout/PageHeader';
import CampaignParticipation from '../components/streamer/CampaignParticipation';
import Composer from '../components/streamer/Composer';
import ContactPanel from '../components/streamer/ContactPanel';
import Timeline from '../components/streamer/Timeline';
import LoadState from '../components/ui/LoadState';
import { useApi } from '../lib/useApi';

export default function Streamer() {
  const { id = '' } = useParams();
  const { data: streamer, error, reload, retry } = useApi<StreamerDetail>(`/streamers/${id}`, { pollMs: 30_000 });
  const { data: users = [] } = useApi<User[]>('/users');

  if (!streamer) {
    return (
      <>
        <PageHeader title="Streamer" />
        <LoadState what="this streamer" error={error} onRetry={retry} />
        {error && (
          <Link className="link" to="/streamers">
            Back to streamers
          </Link>
        )}
      </>
    );
  }
  return (
    <>
      <PageHeader title={streamer.name} description="Profile, conversation and outreach controls." />
      <div className="split fill">
        <div className="stack">
          {/* Contact edits can change which channels are available. */}
          <Composer
            key={`${streamer.id}-${Boolean(streamer.email)}-${Boolean(streamer.discord_id ?? streamer.discord_handle)}`}
            streamer={streamer}
            onSent={reload}
          />
          <Timeline streamer={streamer} users={users} />
        </div>
        <div className="stack">
          <ContactPanel streamer={streamer} onSaved={reload} />
          <CampaignParticipation streamer={streamer} onChange={reload} />
        </div>
      </div>
    </>
  );
}
