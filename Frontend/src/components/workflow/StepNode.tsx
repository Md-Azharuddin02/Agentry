import type { Step } from '@agentry/shared';
import { checks, outputs } from '@agentry/shared/workflow';
import { Handle, type Node, type NodeProps, Position } from '@xyflow/react';
import { CircleAlert } from 'lucide-react';
import { stepName } from '../../lib/labels';
import { kindOf } from './stepTypes';

export type StepNodeType = Node<{ step: Step; problems: number; path?: 'on' | 'off' }, 'step'>;

function summary(step: Step): string {
  switch (step.type) {
    case 'message':
      return (step.channel === 'email' && step.subject) || step.body || 'No message written yet';
    case 'condition':
      return `${checks[step.check]}?`;
    case 'update_status':
      return stepName(step);
    case 'wait':
      return `${stepName(step)}, or until they reply`;
    default:
      return kindOf(step).hint;
  }
}

export default function StepNode({ data: { step, problems, path }, selected }: NodeProps<StepNodeType>) {
  const { icon: Icon, label } = kindOf(step);
  const ways = outputs(step);
  const edge = step.type === 'trigger' || step.type === 'stop';
  return (
    <div
      className={`step-node${edge ? ' step-edge' : ''}${ways.length > 2 ? ' step-wide' : ''}${selected ? ' selected' : ''}${path ? ` path-${path}` : ''}`}
    >
      {step.type !== 'trigger' && <Handle type="target" position={Position.Top} />}
      <div className="step-head">
        <Icon size={16} aria-hidden />
        <span className="step-title">{label}</span>
        {problems > 0 && <CircleAlert size={16} aria-label="Not finished" className="tone-warning" />}
      </div>
      <p className="step-summary">{summary(step)}</p>
      {ways.length > 1 ? (
        <div className="step-ways">
          {ways.map((way) => (
            <div key={way.id} className="step-way">
              {way.label}
              <Handle id={way.id} type="source" position={Position.Bottom} className={way.target ? 'connected' : ''} />
            </div>
          ))}
        </div>
      ) : (
        ways.map((way) => (
          <Handle
            key={way.id}
            id={way.id}
            type="source"
            position={Position.Bottom}
            className={way.target ? 'connected' : ''}
          />
        ))
      )}
    </div>
  );
}
