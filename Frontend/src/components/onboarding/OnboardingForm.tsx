import type { FormAnswers, FormField } from '@agentry/shared';
import { checkAnswers } from '@agentry/shared/onboarding';
import { CircleAlert } from 'lucide-react';
import { type FormEvent, useId, useRef, useState } from 'react';
import { ApiRequestError } from '../../lib/api';
import { errorMessage } from '../../lib/useApi';
import Button from '../ui/Button';
import Input, { Textarea } from '../ui/Input';
import Select from '../ui/Select';
import './onboarding.css';

const inputs = {
  text: { type: 'text' },
  email: { type: 'email', autoComplete: 'email' },
  phone: { type: 'tel', autoComplete: 'tel' },
  link: { type: 'url', placeholder: 'https://' },
  // Not type="number": it loses "50,000" and changes when scrolled.
  number: { type: 'text', inputMode: 'numeric' },
  date: { type: 'date' },
} as const;

interface QuestionProps {
  field: FormField;
  value: string | string[] | undefined;
  error?: string;
  onChange: (value: string | string[]) => void;
}

function Choices({ field, label, value, error, onChange }: QuestionProps & { label: string }) {
  const id = useId();
  const picked = Array.isArray(value) ? value : [];
  const note = error ?? field.hint;
  return (
    <fieldset className="check-group" aria-describedby={note && `${id}-note`}>
      <legend>{label}</legend>
      <div>
        {field.options?.map((o) => (
          <label key={o}>
            <input
              type="checkbox"
              checked={picked.includes(o)}
              aria-invalid={error ? true : undefined}
              onChange={(e) => onChange(e.target.checked ? [...picked, o] : picked.filter((p) => p !== o))}
            />
            {o}
          </label>
        ))}
      </div>
      {note && (
        <span id={`${id}-note`} className={`field-note ${error ? 'error' : ''}`}>
          {error && <CircleAlert size={14} aria-hidden />}
          {note}
        </span>
      )}
    </fieldset>
  );
}

function Question(props: QuestionProps) {
  const { field, error, onChange } = props;
  const label = field.required ? field.label : `${field.label} (optional)`;
  if (field.type === 'choices') return <Choices {...props} label={label} />;
  const shared = {
    label,
    hint: field.hint,
    error,
    value: typeof props.value === 'string' ? props.value : '',
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
  };
  if (field.type === 'long_text') return <Textarea {...shared} rows={4} />;
  if (field.type === 'choice')
    return (
      <Select {...shared}>
        <option value="">Choose…</option>
        {field.options?.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </Select>
    );
  return <Input {...shared} {...inputs[field.type]} />;
}

interface OnboardingFormProps {
  fields: FormField[];
  submitLabel: string;
  /** Errors thrown here are shown; ones about a question are shown next to it. */
  onSubmit: (answers: FormAnswers) => Promise<void> | void;
}

/** The questions a campaign asks, with the same rules as the server. */
export default function OnboardingForm({ fields, submitLabel, onSubmit }: OnboardingFormProps) {
  const form = useRef<HTMLFormElement>(null);
  const [values, setValues] = useState<FormAnswers>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);

  const show = (found: Record<string, string>, message: string) => {
    setErrors(found);
    setProblem(message);
    // After the errors are on the page.
    requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const { answers, errors: found } = checkAnswers(fields, values);
    const count = Object.keys(found).length;
    if (count)
      return show(found, count === 1 ? 'One answer needs another look.' : `${count} answers need another look.`);
    setBusy(true);
    setProblem(undefined);
    try {
      await onSubmit(answers);
    } catch (err) {
      const { fields: refused = {} } = ((err instanceof ApiRequestError && err.details) || {}) as {
        fields?: Record<string, string>;
      };
      show(refused, errorMessage(err));
    }
    setBusy(false);
  };

  return (
    <form ref={form} className="form onboarding-form" onSubmit={submit} noValidate>
      {fields.map((field) => (
        <Question
          key={field.id}
          field={field}
          value={values[field.id]}
          error={errors[field.id]}
          onChange={(value) => {
            setValues({ ...values, [field.id]: value });
            setProblem(undefined);
            setErrors(({ [field.id]: _fixed, ...rest }) => rest);
          }}
        />
      ))}
      {problem && (
        <p role="alert" className="inline-error">
          <CircleAlert size={16} aria-hidden />
          {problem}
        </p>
      )}
      <Button type="submit" variant="primary" loading={busy}>
        {submitLabel}
      </Button>
    </form>
  );
}
