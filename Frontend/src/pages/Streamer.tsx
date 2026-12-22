import type { StreamerDetail, User } from '@agentry/shared';
import { Link, useParams } from 'react-router';
import PageHeader from '../components/layout/PageHeader';
import CampaignParticipation from '../components/streamer/CampaignParticipation';
import ContactPanel from '../components/streamer/ContactPanel';
import Conversation from '../components/streamer/Conversation';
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
      <div key={streamer.id} className="split fill">
        <Conversation streamer={streamer} users={users} onSent={reload} />
        <div className="stack">
          <ContactPanel streamer={streamer} onSaved={reload} />
          <CampaignParticipation streamer={streamer} onChange={reload} />
        </div>
      </div>
    </>
  );
}
