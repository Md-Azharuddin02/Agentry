import type { LucideIcon } from 'lucide-react';
import type { ComponentProps } from 'react';
import Field, { type FieldProps } from './Field';

type Own<Tag extends 'input' | 'textarea'> = FieldProps & Omit<ComponentProps<Tag>, 'id' | 'className'>;

export default function Input({
  label,
  hideLabel,
  hint,
  error,
  success,
  icon: Icon,
  ...rest
}: Own<'input'> & { icon?: LucideIcon }) {
  return (
    <Field {...{ label, hideLabel, hint, error, success }}>
      {(control) => (
        <>
          {Icon && <Icon size={16} aria-hidden />}
          <input {...rest} {...control} className={Icon ? 'input has-icon' : 'input'} />
        </>
      )}
    </Field>
  );
}

export function Textarea({ label, hideLabel, hint, error, success, ...rest }: Own<'textarea'>) {
  return (
    <Field {...{ label, hideLabel, hint, error, success }}>
      {(control) => <textarea {...rest} {...control} className="input" />}
    </Field>
  );
}
