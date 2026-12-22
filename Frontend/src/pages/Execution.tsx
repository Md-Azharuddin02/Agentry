import type { ExecutionDetail } from '@agentry/shared';
import { CircleAlert, RotateCw } from 'lucide-react';
import { Link, useParams } from 'react-router';
import ExecutionTimeline from '../components/automation/ExecutionTimeline';
import { useRetry } from '../components/automation/useRetry';
import PageHeader from '../components/layout/PageHeader';
import Badge from '../components/ui/Badge';
import Button from '../components/ui/Button';
import LoadState from '../components/ui/LoadState';
import Time, { exactTime } from '../components/ui/Time';
import { channelName, executionStep, outreachStatus } from '../lib/labels';
import { useApi } from '../lib/useApi';

export default function Execution() {
  const { id = '' } = useParams();
  const { data, error, reload, retry } = useApi<ExecutionDetail>(`/executions/${id}`, { pollMs: 30_000 });
  const { ask, dialog } = useRetry(reload);
  const back = (
    <Link className="link" to="/logs">
      Back to execution logs
    </Link>
  );
  if (!data) {
    return (
      <>
        <PageHeader title="Execution" />
        <LoadState what="this execution" error={error} onRetry={retry} />
        {error && back}
      </>
    );
  }
  const status = outreachStatus[data.status];
  return (
    <>
      <PageHeader
        title={`Execution #${data.enrollment_id}`}
        description={`${data.streamer.name} in ${data.campaign.name}`}
        actions={
          data.status === 'failed' && (
            <Button variant="primary" icon={RotateCw} onClick={() => ask([data])}>
              Retry
            </Button>
          )
        }
      />
      {data.error && (
        <section className="panel notice" aria-label="Error">
          <CircleAlert size={16} aria-hidden className="tone-error" />
          <div className="stack">
            <p>
              <strong>{data.error}</strong>
            </p>
            {data.error_detail && (
              <>
                <p className="note">Message from the provider</p>
                <pre className="error-detail">{data.error_detail}</pre>
              </>
            )}
          </div>
        </section>
      )}
      <div className="split">
        <section className="stack" aria-label="Execution history">
          <h2>Execution history</h2>
          <ExecutionTimeline history={data.history} />
        </section>
        <section className="stack" aria-label="Details">
          <h2>Details</h2>
          <div className="panel panel-body">
            <dl className="facts">
              <dt>Status</dt>
              <dd>
                <Badge tone={status.tone}>{status.label}</Badge>
              </dd>
              <dt>Streamer</dt>
              <dd>
                <Link className="link" to={`/streamers/${data.streamer.id}`}>
                  {data.streamer.name}
                </Link>
              </dd>
              <dt>Workflow</dt>
              <dd>
                <Link className="link" to={`/workflows/${data.campaign.id}`}>
                  {data.campaign.name}
                </Link>
              </dd>
              <dt>Current step</dt>
              <dd>{executionStep(data)}</dd>
              <dt>Last channel</dt>
              <dd>{data.channel ? channelName[data.channel] : 'None yet'}</dd>
              <dt>Last run</dt>
              <dd className="mono">{exactTime(data.updated_at)}</dd>
              <dt>Next run</dt>
              <dd>
                <Time value={data.next_run_at} empty="Not scheduled" />
              </dd>
            </dl>
          </div>
        </section>
      </div>
      {back}
      {dialog}
    </>
  );
}
