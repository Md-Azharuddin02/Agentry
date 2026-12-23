import type {
  CampaignStatus,
  Channel,
  EnrollmentStatus,
  ExecutionRow,
  Intent,
  OnboardingStatus,
  Sequence,
  Step,
} from '@agentry/shared';
import { checks } from '@agentry/shared/workflow';
import type { Tone } from '../components/ui/Badge';

type Label = { label: string; tone: Tone };

export const campaignStatus: Record<CampaignStatus, Label> = {
  active: { label: 'Active', tone: 'success' },
  paused: { label: 'Paused', tone: 'warning' },
  draft: { label: 'Draft', tone: 'neutral' },
};
export const outreachStatus: Record<EnrollmentStatus, Label> = {
  active: { label: 'In progress', tone: 'info' },
  needs_human: { label: 'Needs a reply', tone: 'warning' },
  completed: { label: 'Completed', tone: 'success' },
  stopped: { label: 'Stopped', tone: 'neutral' },
  ended: { label: 'No response', tone: 'neutral' },
  failed: { label: 'Failed', tone: 'error' },
};
export const onboardingStatus: Record<OnboardingStatus, Label> = {
  not_invited: { label: 'Not invited', tone: 'neutral' },
  pending: { label: 'Pending', tone: 'warning' },
  form_submitted: { label: 'Form submitted', tone: 'info' },
  call_booked: { label: 'Call booked', tone: 'info' },
  documents_pending: { label: 'Documents pending', tone: 'warning' },
  completed: { label: 'Completed', tone: 'success' },
};
export const intents: Record<Intent, Label> = {
  interested: { label: 'Interested', tone: 'success' },
  goal_done: { label: 'Goal done', tone: 'success' },
  question: { label: 'Question', tone: 'warning' },
  not_interested: { label: 'Not interested', tone: 'neutral' },
  out_of_office: { label: 'Out of office', tone: 'neutral' },
  other: { label: 'Other', tone: 'neutral' },
};
export const channelName: Record<Channel, string> = { discord: 'Discord', email: 'Email' };
export const channelList = (channels: Channel[]) => channels.map((c) => channelName[c]).join(', ') || 'None yet';

const statusSteps = {
  needs_human: 'Hand over to a person',
  completed: 'Mark completed',
  stopped: 'Mark stopped',
};

export function stepName(step: Step): string {
  switch (step.type) {
    case 'trigger':
      return 'Added to campaign';
    case 'message':
      return `Send ${step.channel === 'email' ? 'email' : 'Discord message'}`;
    case 'wait':
      return `Wait ${step.days} ${step.days === 1 ? 'day' : 'days'}`;
    case 'branch':
      return 'Decide based on their reply';
    case 'condition':
      return `Check: ${checks[step.check].toLowerCase()}`;
    case 'check_goal':
      return 'Check booking or form';
    case 'update_status':
      return statusSteps[step.status];
    case 'stop':
      return 'End';
  }
}

/** Steps that do something, which is what people count. */
export const countedSteps = ({ steps }: Sequence) => steps.filter((s) => s.type !== 'trigger' && s.type !== 'stop');

const isFinished = (status: EnrollmentStatus) => status === 'completed' || status === 'stopped' || status === 'ended';

export const executionStep = ({ status, step }: ExecutionRow) =>
  isFinished(status) ? 'Finished' : step ? stepName(step) : 'Not on a step';

/** Where outreach stands. Someone who completed, stopped or never answered isn't on a step any more. */
export function stepPosition(sequence: Sequence, stepId: string | null, status: EnrollmentStatus): string {
  if (isFinished(status)) return 'Finished';
  const steps = countedSteps(sequence);
  const index = steps.findIndex((s) => s.id === stepId);
  const step = steps[index];
  return step ? `Step ${index + 1} of ${steps.length}: ${stepName(step)}` : 'Not on a step';
}
