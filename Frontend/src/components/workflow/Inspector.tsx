import type { Check, Sequence, Step } from '@agentry/shared';
import {
  canConnect,
  checks,
  connect,
  outputs,
  type Problem,
  removeStep,
  updateStep,
  VARIABLES,
} from '@agentry/shared/workflow';
import { CircleAlert, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { stepName } from '../../lib/labels';
import Button from '../ui/Button';
import Dropdown from '../ui/Dropdown';
import Input, { Textarea } from '../ui/Input';
import Select from '../ui/Select';
import { kindOf } from './stepTypes';

type Of<T extends Step['type']> = Extract<Step, { type: T }>;
interface InspectorProps {
  draft: Sequence;
  step: Step;
  problems: Problem[];
  edit: (change: (seq: Sequence) => Sequence, tag?: string) => void;
  onDeleted: () => void;
}

const variableLabels: Record<string, string> = {
  first_name: 'First name',
  name: 'Full name',
  goal_link: 'Booking or form link',
  onboarding_link: 'Onboarding link',
  campaign: 'Campaign name',
};
const help: Partial<Record<Step['type'], string>> = {
  trigger:
    'Every streamer in this campaign starts here once the campaign is launched. Import streamers on the campaign page.',
  branch:
    "AI reads the streamer's latest reply and picks one of these paths. Unclear replies go to Other. Add a Wait before this step so they have time to answer.",
  check_goal:
    "Yes means a booking or form for this campaign has come in from the streamer. It's checked once, on arrival.",
  stop: 'The streamer gets no more automated messages from this campaign. Replies still arrive in the inbox.',
};

/** Tells apart two steps of the same kind. */
const stepRef = (step: Step) => {
  const text = step.type === 'message' ? step.subject || step.body : '';
  return text ? `${stepName(step)}: ${text.length > 32 ? `${text.slice(0, 32)}…` : text}` : stepName(step);
};

function MessageFields({ step, set }: { step: Of<'message'>; set: (next: Step, field: string) => void }) {
  const body = useRef<HTMLTextAreaElement>(null);
  const insert = (name: string) => {
    const at = body.current?.selectionStart ?? step.body.length;
    set({ ...step, body: `${step.body.slice(0, at)}{{${name}}}${step.body.slice(at)}` }, `insert ${name} ${at}`);
    body.current?.focus();
  };
  return (
    <>
      {step.channel === 'email' && (
        <Input
          label="Subject"
          value={step.subject ?? ''}
          onChange={(e) => set({ ...step, subject: e.target.value }, 'subject')}
        />
      )}
      <Textarea
        ref={body}
        label="Message"
        rows={8}
        value={step.body}
        hint="Details like {{first_name}} are filled in for each streamer."
        onChange={(e) => set({ ...step, body: e.target.value }, 'body')}
      />
      <div>
        <Dropdown
          label="Insert detail"
          size="sm"
          items={VARIABLES.map((name) => ({ label: variableLabels[name] ?? name, onSelect: () => insert(name) }))}
        />
      </div>
    </>
  );
}

function WaitField({ step, set }: { step: Of<'wait'>; set: (next: Step, field: string) => void }) {
  // Text, so "0." can be typed on the way to "0.5".
  const [text, setText] = useState(String(step.days));
  const toDays = (value: string) => Number(value) || 0;
  if (toDays(text) !== step.days) setText(String(step.days));
  return (
    <Input
      label="Days to wait"
      inputMode="decimal"
      value={text}
      hint="Use 0.5 for 12 hours. A reply ends the wait early only if the workflow checks their reply next."
      onChange={(e) => {
        setText(e.target.value);
        set({ ...step, days: toDays(e.target.value) }, 'days');
      }}
    />
  );
}

export default function Inspector({ draft, step, problems, edit, onDeleted }: InspectorProps) {
  const set = (next: Step, field: string) => edit((seq) => updateStep(seq, step.id, () => next), `${step.id} ${field}`);
  const mine = problems.filter((p) => p.stepId === step.id);
  const ways = outputs(step);
  const targets = draft.steps.filter((s) => canConnect(draft, step.id, s.id));
  const helpText = help[step.type];
  return (
    <div className="form">
      {mine.length > 0 && (
        <div className="todo">
          <CircleAlert size={16} aria-hidden className="tone-warning" />
          <div>
            <h3>To finish this step</h3>
            <ul>
              {mine.map((p) => (
                <li key={p.message}>{p.message}</li>
              ))}
            </ul>
          </div>
        </div>
      )}
      {helpText && <p className="muted">{helpText}</p>}
      {step.type === 'message' && <MessageFields step={step} set={set} />}
      {step.type === 'wait' && <WaitField step={step} set={set} />}
      {step.type === 'condition' && (
        <Select
          label="Question"
          value={step.check}
          onChange={(e) => set({ ...step, check: e.target.value as Check }, 'check')}
        >
          {Object.entries(checks).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      )}
      {step.type === 'update_status' && (
        <Select
          label="New status"
          value={step.status}
          hint={
            step.status === 'needs_human'
              ? 'Outreach pauses until a teammate resumes it.'
              : 'This also finishes the workflow for the streamer.'
          }
          onChange={(e) => set({ ...step, status: e.target.value as Of<'update_status'>['status'] }, 'status')}
        >
          <option value="needs_human">Needs a reply (hand over to a person)</option>
          <option value="completed">Completed</option>
          <option value="stopped">Stopped</option>
        </Select>
      )}
      {ways.length > 0 && (
        <fieldset className="form ways">
          <legend>{ways.length > 1 ? 'Where each answer goes' : 'What happens next'}</legend>
          {ways.map((way) => (
            <Select
              key={way.id}
              label={way.label}
              hideLabel={ways.length === 1}
              value={way.target ?? ''}
              onChange={(e) => edit((seq) => connect(seq, step.id, way.id, e.target.value || undefined))}
            >
              <option value="">Not connected</option>
              {targets.map((t) => (
                <option key={t.id} value={t.id}>
                  {stepRef(t)}
                </option>
              ))}
            </Select>
          ))}
        </fieldset>
      )}
      <div>
        <Button
          icon={Trash2}
          size="sm"
          aria-label={`Delete step: ${kindOf(step).label}`}
          onClick={() => {
            edit((seq) => removeStep(seq, step.id));
            onDeleted();
          }}
        >
          Delete step
        </Button>
      </div>
    </div>
  );
}
