import { LogOut } from 'lucide-react';
import { api } from '../../lib/api';
import { useUser } from '../../lib/session';
import { useAction } from '../../lib/useApi';
import Button from '../ui/Button';

export default function AccountBar() {
  const user = useUser();
  const { busy, run } = useAction();
  const signOut = async () => {
    const done = await run(() => api('/auth/logout', { method: 'POST' }), 'Signed out');
    if (done) window.dispatchEvent(new Event('agentry:signed-out'));
  };
  return (
    <div className="account">
      <div>
        <div className="truncate">{user.name}</div>
        <div className="note truncate">{user.email}</div>
      </div>
      <Button variant="ghost" size="sm" icon={LogOut} aria-label="Sign out" loading={busy} onClick={signOut} />
    </div>
  );
}
