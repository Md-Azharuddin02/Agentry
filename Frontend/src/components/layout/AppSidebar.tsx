import {
  Inbox,
  LayoutDashboard,
  type LucideIcon,
  Megaphone,
  ScrollText,
  Settings,
  Users,
  Workflow,
} from 'lucide-react';
import { NavLink } from 'react-router';
import { useUser } from '../../lib/session';
import AccountBar from './AccountBar';

const items: { to: string; label: string; icon: LucideIcon }[] = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/campaigns', label: 'Campaigns', icon: Megaphone },
  { to: '/streamers', label: 'Streamers', icon: Users },
  { to: '/inbox', label: 'Inbox', icon: Inbox },
  { to: '/workflows', label: 'Workflows', icon: Workflow },
  { to: '/logs', label: 'Execution logs', icon: ScrollText },
  { to: '/settings', label: 'Settings', icon: Settings },
];

/** The links alone, shared by the sidebar and the small-screen menu. */
export function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav aria-label="Main">
      <ul className="nav-list">
        {items.map(({ to, label, icon: Icon }) => (
          <li key={to}>
            <NavLink to={to} end={to === '/'} className="nav-link" onClick={onNavigate}>
              <Icon size={16} aria-hidden />
              {label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export default function AppSidebar() {
  const { organization } = useUser();
  return (
    <aside className="sidebar">
      <div className="brand">
        Agentry
        <div className="note truncate">{organization}</div>
      </div>
      <NavLinks />
      <AccountBar />
    </aside>
  );
}
