import { CircleAlert, CircleCheck } from 'lucide-react';
import { type ReactNode, useId } from 'react';

export interface FieldProps {
  label: string;
  /** Keep the label for screen readers only, e.g. a search box in a toolbar. */
  hideLabel?: boolean;
  hint?: string;
  error?: string;
  success?: string;
}

interface ControlProps {
  id: string;
  'aria-invalid': true | undefined;
  'aria-describedby': string | undefined;
}

/** Label and message wiring shared by Input, Textarea and Select. */
export default function Field({
  label,
  hideLabel,
  hint,
  error,
  success,
  children,
}: FieldProps & { children: (control: ControlProps) => ReactNode }) {
  const id = useId();
  const note = error ?? success ?? hint;
  const tone = error ? 'error' : success ? 'success' : '';
  const Icon = error ? CircleAlert : success ? CircleCheck : null;
  return (
    <div className="field">
      <label htmlFor={id} className={hideLabel ? 'sr-only' : undefined}>
        {label}
      </label>
      <div className="field-control">
        {children({
          id,
          'aria-invalid': error ? true : undefined,
          'aria-describedby': note ? `${id}-note` : undefined,
        })}
      </div>
      {note && (
        <span id={`${id}-note`} className={`field-note ${tone}`}>
          {Icon && <Icon size={14} aria-hidden className={`tone-${tone}`} />}
          {note}
        </span>
      )}
    </div>
  );
}
