import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  /** The useful next step, usually a Button. */
  action?: ReactNode;
}

export default function EmptyState({ icon: Icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="empty">
      <Icon size={18} aria-hidden className="muted" />
      <p className="panel-title">{title}</p>
      <p>{description}</p>
      {action}
    </div>
  );
}
