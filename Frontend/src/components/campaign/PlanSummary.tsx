import type { Campaign, Target } from '@agentry/shared';
import { outputs } from '@agentry/shared/workflow';
import { Workflow } from 'lucide-react';
import { Link } from 'react-router';
import { countedSteps, stepName } from '../../lib/labels';
import EmptyState from '../ui/EmptyState';
import { kindOf } from '../workflow/stepTypes';

/** The published workflow in words. Editing happens in the workflow editor. */
export default function PlanSummary({ campaign }: { campaign: Campaign }) {
  const steps = countedSteps(campaign.sequence);
  const editor = `/workflows/${campaign.id}`;
  if (steps.length === 0) {
    return (
      <div className="panel">
        <EmptyState
          icon={Workflow}
          title="No published workflow yet"
          description="The workflow decides what each streamer is sent, and when. Publish it before launching this campaign."
          action={
            <Link className="btn btn-primary" to={editor}>
              Build workflow
            </Link>
          }
        />
      </div>
    );
  }
  const describe = (target: Target | undefined) => {
    const index = steps.findIndex((s) => s.id === target);
    return index < 0 ? 'end' : `step ${index + 1}`;
  };
  return (
    <>
      <div className="section-head">
        <p className="muted">This is the published version.</p>
        <Link className="btn btn-secondary btn-sm" to={editor}>
          Edit workflow
        </Link>
      </div>
      <ol className="panel rows">
        {steps.map((step, i) => {
          const { icon: Icon } = kindOf(step);
          const ways = outputs(step);
          return (
            <li key={step.id}>
              <Icon size={16} aria-hidden className="muted" />
              <div>
                <h2 className="panel-title">
                  {i + 1}. {stepName(step)}
                </h2>
                {step.type === 'message' && (
                  <>
                    {step.subject && <p className="muted">Subject: {step.subject}</p>}
                    <p className="message-text">{step.body}</p>
                  </>
                )}
                {ways.length > 1 ? (
                  <dl className="facts">
                    {ways.map((way) => (
                      <div key={way.id} className="facts-row">
                        <dt>{way.label}</dt>
                        <dd>Go to {describe(way.target)}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="note">Then {describe(ways[0]?.target)}</p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}
