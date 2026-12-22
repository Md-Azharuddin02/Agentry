import type { Step } from '@agentry/shared';
import type { DistributiveOmit } from '@agentry/shared/workflow';
import {
  BrainCircuit,
  CalendarCheck,
  CircleStop,
  GitBranch,
  Hourglass,
  type LucideIcon,
  Mail,
  MessageSquare,
  UserCog,
  Zap,
} from 'lucide-react';

export type Group = 'Start and end' | 'Messages' | 'Timing and decisions' | 'Streamer';

export interface StepKind {
  key: string;
  label: string;
  hint: string;
  group: Group;
  icon: LucideIcon;
  blank: DistributiveOmit<Step, 'id'>;
}

/** The step library. `blank` is what a newly added step starts with. */
export const stepKinds: StepKind[] = [
  {
    key: 'trigger',
    label: 'Trigger',
    hint: 'Starts when a streamer joins the campaign',
    group: 'Start and end',
    icon: Zap,
    blank: { type: 'trigger' },
  },
  {
    key: 'stop',
    label: 'End workflow',
    hint: 'No more automated messages',
    group: 'Start and end',
    icon: CircleStop,
    blank: { type: 'stop' },
  },
  {
    key: 'discord',
    label: 'Send Discord message',
    hint: 'Direct message from your bot',
    group: 'Messages',
    icon: MessageSquare,
    blank: { type: 'message', channel: 'discord', body: '' },
  },
  {
    key: 'email',
    label: 'Send email',
    hint: 'Email from your sender address',
    group: 'Messages',
    icon: Mail,
    blank: { type: 'message', channel: 'email', subject: '', body: '' },
  },
  {
    key: 'wait',
    label: 'Wait',
    hint: 'Pause; a reply ends it early',
    group: 'Timing and decisions',
    icon: Hourglass,
    blank: { type: 'wait', days: 2 },
  },
  {
    key: 'branch',
    label: 'AI reply classification',
    hint: 'AI reads the reply and picks a path',
    group: 'Timing and decisions',
    icon: BrainCircuit,
    blank: { type: 'branch', routes: {} },
  },
  {
    key: 'condition',
    label: 'Condition',
    hint: 'Yes or no question about the streamer',
    group: 'Timing and decisions',
    icon: GitBranch,
    blank: { type: 'condition', check: 'replied' },
  },
  {
    key: 'check_goal',
    label: 'Check booking or form',
    hint: 'Have they booked or submitted?',
    group: 'Timing and decisions',
    icon: CalendarCheck,
    blank: { type: 'check_goal' },
  },
  {
    key: 'update_status',
    label: 'Update streamer status',
    hint: 'Mark completed, stopped or needing a reply',
    group: 'Streamer',
    icon: UserCog,
    blank: { type: 'update_status', status: 'needs_human' },
  },
];

const byKey = new Map(stepKinds.map((k) => [k.key, k]));

export function kindOf(step: Step): StepKind {
  const kind = byKey.get(step.type === 'message' ? step.channel : step.type);
  if (!kind) throw new Error(`Unknown step type: ${step.type}`);
  return kind;
}
