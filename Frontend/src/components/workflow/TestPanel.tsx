import type { Channel, Route } from '@agentry/shared';
import { fillVariables, type Scenario, type Visit } from '@agentry/shared/workflow';
import { stepName } from '../../lib/labels';
import Select from '../ui/Select';
import { kindOf } from './stepTypes';

interface TestPanelProps {
  campaign: string;
  goalLink: string;
  scenario: Scenario;
  onScenario: (scenario: Scenario) => void;
  visits: Visit[];
}

const replies: [Route, string][] = [
  ['no_reply', "Doesn't reply"],
  ['interested', 'Is interested'],
  ['question', 'Asks a question'],
  ['not_interested', "Isn't interested"],
  ['other', 'Says something else'],
];
const contacts: Record<string, Channel[]> = {
  'Discord and email': ['discord', 'email'],
  'Discord only': ['discord'],
  'Email only': ['email'],
};

/** Follows one made-up streamer through the draft. The canvas shows the same path. */
export default function TestPanel({ campaign, goalLink, scenario, onScenario, visits }: TestPanelProps) {
  const reach = scenario.hasDiscord ? (scenario.hasEmail ? 'Discord and email' : 'Discord only') : 'Email only';
  const sample = {
    first_name: 'Alex',
    name: 'Alex Morgan',
    campaign,
    goal_link: goalLink || '(no link set)',
    onboarding_link: '(their onboarding link)',
  };
  const last = visits.at(-1)?.step;
  const finished = last?.type === 'stop' || last?.type === 'update_status';
  return (
    <div className="form">
      <p className="muted">See what an example streamer would go through. Nothing is sent.</p>
      <Select
        label="The streamer"
        value={scenario.reply}
        onChange={(e) => onScenario({ ...scenario, reply: e.target.value as Route })}
      >
        {replies.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </Select>
      <Select
        label="Booking or form"
        value={String(scenario.goalDone)}
        onChange={(e) => onScenario({ ...scenario, goalDone: e.target.value === 'true' })}
      >
        <option value="false">Not completed</option>
        <option value="true">Completed</option>
      </Select>
      <Select
        label="Can be reached on"
        value={reach}
        onChange={(e) => {
          const channels = contacts[e.target.value] ?? [];
          onScenario({
            ...scenario,
            hasDiscord: channels.includes('discord'),
            hasEmail: channels.includes('email'),
          });
        }}
      >
        {Object.keys(contacts).map((label) => (
          <option key={label}>{label}</option>
        ))}
      </Select>
      <section className="form" aria-label="Result" aria-live="polite">
        <h3>What happens</h3>
        <ol className="trace">
          {visits.map(({ step, choice }) => {
            const { icon: Icon } = kindOf(step);
            const unreachable =
              step.type === 'message' && !(step.channel === 'email' ? scenario.hasEmail : scenario.hasDiscord);
            return (
              <li key={step.id}>
                <Icon size={16} aria-hidden className="muted" />
                <div>
                  <p>
                    {stepName(step)}
                    {choice && <strong>: {choice}</strong>}
                  </p>
                  {step.type === 'message' && (
                    <p className="message-text message-in">
                      {step.subject && `${fillVariables(step.subject, sample)}\n\n`}
                      {fillVariables(step.body, sample) || 'No message written yet'}
                    </p>
                  )}
                  {unreachable && (
                    <p className="note">
                      Skipped: they have no {step.channel === 'email' ? 'email address' : 'Discord name'}.
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
        {!finished && <p className="field-note error">The workflow stops here because nothing is connected next.</p>}
      </section>
    </div>
  );
}
