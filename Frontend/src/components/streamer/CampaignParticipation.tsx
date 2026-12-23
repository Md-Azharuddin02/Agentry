import type { Participation, StreamerDetail } from '@agentry/shared';
import { CircleCheck, CircleStop, ClipboardList, Play } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../../lib/api';
import { countedSteps, onboardingStatus, outreachStatus, stepName, stepPosition } from '../../lib/labels';
import { useAction } from '../../lib/useApi';
import OnboardingDialog from '../onboarding/OnboardingDialog';
import Badge from '../ui/Badge';
import Button from '../ui/Button';
import ConfirmDialog from '../ui/ConfirmDialog';
import FormDialog from '../ui/FormDialog';
import Select from '../ui/Select';
import Time from '../ui/Time';
import { useToast } from '../ui/Toast';

function ResumeDialog({ item, onDone, onClose }: { item: Participation; onDone: () => void; onClose: () => void }) {
  const toast = useToast();
  const steps = countedSteps(item.sequence);
  const [step, setStep] = useState(item.step_id ?? steps[0]?.id ?? '');
  return (
    <FormDialog
      title="Resume outreach"
      submitLabel="Resume"
      onClose={onClose}
      onSubmit={async () => {
        await api(`/enrollments/${item.enrollment_id}/resume`, { method: 'POST', body: { step_id: step } });
        toast('Outreach resumed');
        onDone();
      }}
    >
      <Select
        label="Continue from step"
        hint="This step runs straight away."
        value={step}
        onChange={(e) => setStep(e.target.value)}
      >
        {steps.map((s, i) => (
          <option key={s.id} value={s.id}>
            {i + 1}. {stepName(s)}
          </option>
        ))}
      </Select>
    </FormDialog>
  );
}

interface CampaignParticipationProps {
  streamer: StreamerDetail;
  onChange: () => void;
}

/** Each campaign this streamer is in, with the manual controls for it. */
export default function CampaignParticipation({ streamer, onChange }: CampaignParticipationProps) {
  const { busy, run } = useAction();
  const toast = useToast();
  const [asking, setAsking] = useState<{ kind: 'resume' | 'stop' | 'onboarding'; item: Participation }>();
  const post = (item: Participation, action: string) =>
    api(`/enrollments/${item.enrollment_id}/${action}`, { method: 'POST' });

  return (
    <section className="panel">
      <div className="panel-head">
        <h2 className="panel-title">Campaigns ({streamer.participations.length})</h2>
      </div>
      {streamer.participations.length === 0 && <p className="panel-body muted">Not in any campaign.</p>}
      <ul className="rows">
        {streamer.participations.map((item) => (
          <li key={item.enrollment_id}>
            <div>
              <div className="timeline-head">
                <Link className="link" to={`/campaigns/${item.campaign_id}`}>
                  {item.campaign_name}
                </Link>
                <Badge tone={outreachStatus[item.status].tone}>{outreachStatus[item.status].label}</Badge>
              </div>
              <p>{stepPosition(item.sequence, item.step_id, item.status)}</p>
              {item.next_run_at && (
                <p className="note">
                  Next step <Time value={item.next_run_at} />
                </p>
              )}
              <div className="row-actions">
                {item.status !== 'active' && item.sequence.steps.length > 0 && (
                  <Button size="sm" icon={Play} onClick={() => setAsking({ kind: 'resume', item })}>
                    Resume
                  </Button>
                )}
                {item.status !== 'completed' && (
                  <Button
                    size="sm"
                    icon={CircleCheck}
                    disabled={busy}
                    onClick={async () => {
                      if (await run(() => post(item, 'complete'), 'Marked completed')) onChange();
                    }}
                  >
                    Mark completed
                  </Button>
                )}
                {(item.status === 'active' || item.status === 'needs_human') && (
                  <Button size="sm" icon={CircleStop} onClick={() => setAsking({ kind: 'stop', item })}>
                    Stop
                  </Button>
                )}
                {item.onboarding && (
                  <Button size="sm" icon={ClipboardList} onClick={() => setAsking({ kind: 'onboarding', item })}>
                    Onboarding: {onboardingStatus[item.onboarding].label.toLowerCase()}
                  </Button>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>
      {asking?.kind === 'resume' && (
        <ResumeDialog item={asking.item} onDone={onChange} onClose={() => setAsking(undefined)} />
      )}
      {asking?.kind === 'onboarding' && (
        <OnboardingDialog
          enrollmentId={asking.item.enrollment_id}
          name={streamer.name}
          onChange={onChange}
          onClose={() => setAsking(undefined)}
        />
      )}
      {asking?.kind === 'stop' && (
        <ConfirmDialog
          title={`Stop outreach to ${streamer.name}?`}
          confirmLabel="Stop outreach"
          icon={CircleStop}
          onClose={() => setAsking(undefined)}
          onConfirm={async () => {
            await post(asking.item, 'stop');
            toast('Outreach stopped');
            onChange();
          }}
        >
          They get no more automated messages from {asking.item.campaign_name}. You can resume later.
        </ConfirmDialog>
      )}
    </section>
  );
}
