import { KeyRound, LogOut } from 'lucide-react';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useUser } from '../../lib/session';
import { useAction } from '../../lib/useApi';
import PasswordDialog from '../settings/PasswordDialog';
import Avatar from '../ui/Avatar';
import Button from '../ui/Button';

export default function AccountBar() {
  const user = useUser();
  const { busy, run } = useAction();
  const [changing, setChanging] = useState(false);
  const signOut = async () => {
    const done = await run(() => api('/auth/logout', { method: 'POST' }), 'Signed out');
    if (done) window.dispatchEvent(new Event('agentry:signed-out'));
  };
  return (
    <div className="account">
      <Avatar id={user.id} name={user.name} />
      <div>
        <div className="account-name truncate">{user.name}</div>
        <div className="note truncate" title={user.email}>
          {user.role === 'admin' ? 'Admin' : 'Member'}
        </div>
      </div>
      <Button
        variant="ghost"
        size="sm"
        icon={KeyRound}
        aria-label="Change password"
        onClick={() => setChanging(true)}
      />
      <Button variant="ghost" size="sm" icon={LogOut} aria-label="Sign out" loading={busy} onClick={signOut} />
      {changing && <PasswordDialog onClose={() => setChanging(false)} />}
    </div>
  );
}
