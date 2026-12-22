import type { CreateCampaignInput } from '@agentry/shared';
import Input from '../ui/Input';

type Values = Required<CreateCampaignInput>;
type Errors = Partial<Record<keyof Values, string>>;

/** Same rules as the API (docs/API.md, POST /campaigns). */
export function campaignErrors({ name, goal_link }: Values): Errors {
  const errors: Errors = {};
  if (!name.trim()) errors.name = 'Enter a campaign name.';
  if (goal_link.trim() && !/^https?:\/\/\S+$/.test(goal_link.trim()))
    errors.goal_link = 'Enter the full link, starting with https://';
  return errors;
}

interface CampaignFieldsProps<T extends Values> {
  value: T;
  errors: Errors;
  onChange: (value: T) => void;
}

export default function CampaignFields<T extends Values>({ value, errors, onChange }: CampaignFieldsProps<T>) {
  return (
    <>
      <Input
        label="Campaign name"
        maxLength={120}
        value={value.name}
        error={errors.name}
        onChange={(e) => onChange({ ...value, name: e.target.value })}
      />
      <Input
        label="Goal"
        maxLength={500}
        hint="What each streamer should do, for example: book an intro call."
        value={value.goal}
        onChange={(e) => onChange({ ...value, goal: e.target.value })}
      />
      <Input
        label="Goal link"
        type="url"
        placeholder="https://"
        hint="The booking page or form. Leave empty if there isn't one."
        value={value.goal_link}
        error={errors.goal_link}
        onChange={(e) => onChange({ ...value, goal_link: e.target.value })}
      />
    </>
  );
}
