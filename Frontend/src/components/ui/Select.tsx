import { ChevronDown } from 'lucide-react';
import type { ComponentProps } from 'react';
import Field, { type FieldProps } from './Field';

/** Native select: takes <option> children and keeps the platform's keyboard and mobile behaviour. */
export default function Select({
  label,
  hideLabel,
  hint,
  error,
  success,
  children,
  ...rest
}: FieldProps & Omit<ComponentProps<'select'>, 'id' | 'className'>) {
  return (
    <Field {...{ label, hideLabel, hint, error, success }}>
      {(control) => (
        <>
          <select {...rest} {...control} className="input">
            {children}
          </select>
          <ChevronDown size={16} aria-hidden className="select-arrow" />
        </>
      )}
    </Field>
  );
}
