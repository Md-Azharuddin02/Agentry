import { type ReactNode, useEffect } from 'react';

interface PageHeaderProps {
  title: string;
  /** Browser tab title, when it should differ from the heading. */
  tabTitle?: string;
  description?: ReactNode;
  /** Buttons; at most one primary. */
  actions?: ReactNode;
}

/** The page's only h1. Also sets the browser tab title. */
export default function PageHeader({ title, tabTitle = title, description, actions }: PageHeaderProps) {
  useEffect(() => {
    document.title = `${tabTitle} · Agentry`;
  }, [tabTitle]);
  return (
    <div className="page-header">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}
