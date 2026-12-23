import type { InboxItem, SystemStatus } from '@agentry/shared';
import {
  ClipboardList,
  Inbox,
  LayoutDashboard,
  type LucideIcon,
  Megaphone,
  ScrollText,
  Settings,
  Users,
  Workflow,
  Zap,
} from 'lucide-react';
import { useEffect } from 'react';
import { NavLink } from 'react-router';
import { CHANGED } from '../../lib/api';
import { channelName } from '../../lib/labels';
import { useUser } from '../../lib/session';
import { useApi } from '../../lib/useApi';
import AccountBar from './AccountBar';

const groups: { label?: string; items: { to: string; label: string; icon: LucideIcon }[] }[] = [
  {
    items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard },
      { to: '/inbox', label: 'Inbox', icon: Inbox },
    ],
  },
  {
    label: 'Outreach',
    items: [
      { to: '/campaigns', label: 'Campaigns', icon: Megaphone },
      { to: '/streamers', label: 'Streamers', icon: Users },
      { to: '/onboarding', label: 'Onboarding', icon: ClipboardList },
    ],
  },
  {
    label: 'Automation',
    items: [
      { to: '/workflows', label: 'Workflows', icon: Workflow },
      { to: '/logs', label: 'Execution logs', icon: ScrollText },
    ],
  },
  { label: 'Workspace', items: [{ to: '/settings', label: 'Settings', icon: Settings }] },
];

/** The links alone, shared by the sidebar and the small-screen menu. */
export function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const { data: replies = [], reload } = useApi<InboxItem[]>('/inbox', { pollMs: 30_000, keep: true });
  useEffect(() => {
    window.addEventListener(CHANGED, reload);
    return () => window.removeEventListener(CHANGED, reload);
  }, [reload]);
  return (
    <nav aria-label="Main" className="nav">
      {groups.map((group) => (
        <div key={group.label ?? 'main'}>
          {group.label && <p className="nav-group">{group.label}</p>}
          <ul className="nav-list">
            {group.items.map(({ to, label, icon: Icon }) => (
              <li key={to}>
                <NavLink to={to} end={to === '/'} className="nav-link" onClick={onNavigate}>
                  <Icon size={18} aria-hidden />
                  {label}
                  {to === '/inbox' && replies.length > 0 && (
                    <span className="nav-count">
                      {replies.length > 99 ? '99+' : replies.length}
                      <span className="sr-only"> waiting for you</span>
                    </span>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function ConnectionStatus() {
  const { data } = useApi<SystemStatus>('/status', { pollMs: 30_000, keep: true });
  if (!data) return null;
  return (
    <ul className="channel-status" aria-label="Connections">
      {(['discord', 'email'] as const).map((c) => {
        const { enabled, connected } = data.channels[c];
        return (
          <li key={c}>
            <NavLink to="/settings/connections">
              <span className={enabled && connected ? 'status-dot on' : 'status-dot'} aria-hidden />
              {channelName[c]}
              <span className="note">{enabled && connected ? 'Connected' : enabled ? 'Problem' : 'Not set up'}</span>
            </NavLink>
          </li>
        );
      })}
    </ul>
  );
}

export function Brand() {
  return (
    <span className="brand">
      <span className="brand-mark">
        <Zap size={18} aria-hidden />
      </span>
      Agentry
    </span>
  );
}

export default function AppSidebar() {
  const { organization } = useUser();
  return (
    <aside className="sidebar">
      <div className="sidebar-head">
        <Brand />
        <div className="note truncate">{organization}</div>
      </div>
      <NavLinks />
      <ConnectionStatus />
      <AccountBar />
    </aside>
  );
}
