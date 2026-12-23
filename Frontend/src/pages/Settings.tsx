import { useNavigate, useParams } from 'react-router';
import Connections from '../components/integrations/Connections';
import PageHeader from '../components/layout/PageHeader';
import Notifications from '../components/settings/Notifications';
import OrganizationSettings from '../components/settings/OrganizationSettings';
import Team from '../components/settings/Team';
import Tabs from '../components/ui/Tabs';
import { useUser } from '../lib/session';

const allTabs = [
  { id: 'connections', label: 'Connections' },
  { id: 'team', label: 'Team and permissions' },
  { id: 'notifications', label: 'Notifications' },
  { id: 'organization', label: 'Organization' },
] as const;

export default function Settings() {
  const { tab } = useParams();
  const navigate = useNavigate();
  const { role } = useUser();
  const tabs = allTabs.filter((t) => t.id !== 'team' || role === 'admin');
  const current = tabs.find((t) => t.id === tab)?.id ?? 'connections';
  return (
    <>
      <PageHeader title="Settings" description="Connections, notifications and your organization." />
      <Tabs
        label="Settings sections"
        tabs={tabs}
        value={current}
        onChange={(next) => navigate(`/settings/${next}`, { replace: true })}
      >
        {current === 'connections' && <Connections />}
        {current === 'team' && <Team />}
        {current === 'notifications' && <Notifications />}
        {current === 'organization' && <OrganizationSettings />}
      </Tabs>
    </>
  );
}
