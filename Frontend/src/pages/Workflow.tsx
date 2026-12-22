import type { WorkflowDetail } from '@agentry/shared';
import { Link, useParams } from 'react-router';
import PageHeader from '../components/layout/PageHeader';
import LoadState from '../components/ui/LoadState';
import WorkflowEditor from '../components/workflow/WorkflowEditor';
import { useApi } from '../lib/useApi';

export default function Workflow() {
  const { id = '' } = useParams();
  const { data, error, retry } = useApi<WorkflowDetail>(`/campaigns/${id}/workflow`);
  if (data) return <WorkflowEditor key={data.campaign_id} loaded={data} />;
  return (
    <main>
      <PageHeader title="Workflow" />
      <LoadState what="this workflow" error={error} onRetry={retry} />
      {error && (
        <Link className="link" to="/workflows">
          Back to workflows
        </Link>
      )}
    </main>
  );
}
