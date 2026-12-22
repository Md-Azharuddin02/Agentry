import { LoaderCircle, type LucideIcon } from 'lucide-react';
import type { ComponentProps } from 'react';

type ButtonProps = Omit<ComponentProps<'button'>, 'className'> & {
  /** Use one primary per view. */
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'md' | 'sm';
  icon?: LucideIcon;
  loading?: boolean;
};

/** Without children it renders as a square icon button and needs an aria-label. */
export default function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  loading = false,
  type = 'button',
  onClick,
  children,
  ...rest
}: ButtonProps) {
  const Icon = loading ? LoaderCircle : icon;
  return (
    <button
      {...rest}
      type={type}
      className={`btn btn-${variant}${size === 'sm' ? ' btn-sm' : ''}${children ? '' : ' btn-icon'}`}
      // aria-disabled, not disabled: a loading button must keep keyboard focus.
      aria-disabled={loading || undefined}
      onClick={loading ? (e) => e.preventDefault() : onClick}
    >
      {Icon && <Icon size={16} aria-hidden className={loading ? 'spin' : undefined} />}
      {children}
    </button>
  );
}
