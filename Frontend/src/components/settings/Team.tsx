import type { Role, User } from '@agentry/shared';
import { Check, Ellipsis, KeyRound, Minus, Plus, ShieldCheck, Trash2, UserRound, Users } from 'lucide-react';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useUser } from '../../lib/session';
import { useApi } from '../../lib/useApi';
import Button from '../ui/Button';
import ConfirmDialog from '../ui/ConfirmDialog';
import DataTable from '../ui/DataTable';
import Dropdown from '../ui/Dropdown';
import EmptyState from '../ui/EmptyState';
import { useToast } from '../ui/Toast';
import AddMemberDialog from './AddMemberDialog';
import PasswordDialog from './PasswordDialog';

const roles: Record<Role, string> = { admin: 'Admin', member: 'Member' };
const permissions: [string, Record<Role, boolean>][] = [
  ['Create, launch and delete campaigns', { admin: true, member: true }],
  ['Edit and publish workflows', { admin: true, member: true }],
  ['Message streamers and handle replies', { admin: true, member: true }],
  ['Add and remove team members, change roles, set passwords', { admin: true, member: false }],
  ['Change organization settings', { admin: true, member: false }],
];

export default function Team() {
  const me = useUser();
  const { data = [], error, loading, reload, retry } = useApi<User[]>('/users');
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [asking, setAsking] = useState<{ kind: 'role' | 'remove'; user: User }>();
  const [resetting, setResetting] = useState<User>();
  const isAdmin = me.role === 'admin';

  const user = asking?.user;
  const nextRole: Role = user?.role === 'admin' ? 'member' : 'admin';
  const confirm = async () => {
    if (!asking) return;
    const path = `/users/${asking.user.id}`;
    if (asking.kind === 'remove') await api(path, { method: 'DELETE' });
    else await api(path, { method: 'PATCH', body: { role: nextRole } });
    toast(
      asking.kind === 'remove'
        ? `${asking.user.name} removed`
        : `${asking.user.name} is now ${nextRole === 'admin' ? 'an admin' : 'a member'}`,
    );
    reload();
  };

  return (
    <>
      <div className="section-head">
        <p className="muted">
          {isAdmin ? 'Everyone who can sign in to Agentry.' : 'Only admins can add people or change roles.'}
        </p>
        {isAdmin && (
          <Button size="sm" icon={Plus} onClick={() => setAdding(true)}>
            Add member
          </Button>
        )}
      </div>
      <DataTable
        label="Team members"
        rows={data}
        rowKey={(u) => u.id}
        rowLabel={(u) => u.name}
        loading={loading}
        error={error}
        onRetry={retry}
        columns={[
          {
            key: 'name',
            header: 'Name',
            sortValue: (u) => u.name,
            cell: (u) => (
              <>
                {u.name}
                {u.id === me.id && <span className="muted"> (you)</span>}
              </>
            ),
          },
          { key: 'email', header: 'Email', sortValue: (u) => u.email, cell: (u) => u.email },
          { key: 'role', header: 'Role', sortValue: (u) => roles[u.role], cell: (u) => roles[u.role] },
          ...(isAdmin
            ? [
                {
                  key: 'actions',
                  header: 'Actions',
                  align: 'right' as const,
                  cell: (u: User) =>
                    u.id !== me.id && (
                      <Dropdown
                        label={`Actions for ${u.name}`}
                        icon={Ellipsis}
                        variant="ghost"
                        size="sm"
                        items={[
                          {
                            label: u.role === 'admin' ? 'Make member' : 'Make admin',
                            icon: u.role === 'admin' ? UserRound : ShieldCheck,
                            onSelect: () => setAsking({ kind: 'role', user: u }),
                          },
                          { label: 'Set new password', icon: KeyRound, onSelect: () => setResetting(u) },
                          {
                            label: 'Remove from team',
                            icon: Trash2,
                            danger: true,
                            onSelect: () => setAsking({ kind: 'remove', user: u }),
                          },
                        ]}
                      />
                    ),
                },
              ]
            : []),
        ]}
        empty={<EmptyState icon={Users} title="No team members" description="Add someone to work with you." />}
      />
      <section className="stack" aria-labelledby="permissions">
        <h2 id="permissions">Permissions</h2>
        <div className="panel">
          <div className="table-scroll">
            <table className="table">
              <caption className="sr-only">What each role can do</caption>
              <thead>
                <tr>
                  <th scope="col">Can do</th>
                  {Object.values(roles).map((label) => (
                    <th key={label} scope="col">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {permissions.map(([what, allowed]) => (
                  <tr key={what}>
                    <td className="wrap">{what}</td>
                    {(Object.keys(roles) as Role[]).map((role) => (
                      <td key={role}>
                        <span className="permission">
                          {allowed[role] ? (
                            <Check size={16} aria-hidden className="tone-success" />
                          ) : (
                            <Minus size={16} aria-hidden className="muted" />
                          )}
                          {allowed[role] ? 'Yes' : 'No'}
                        </span>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
      {adding && (
        <AddMemberDialog
          onClose={() => setAdding(false)}
          onAdded={(name) => {
            toast(`${name} can now sign in`);
            reload();
          }}
        />
      )}
      {resetting && <PasswordDialog teammate={resetting} onClose={() => setResetting(undefined)} />}
      {asking && user && (
        <ConfirmDialog
          title={
            asking.kind === 'remove'
              ? `Remove ${user.name}?`
              : `Make ${user.name} ${nextRole === 'admin' ? 'an admin' : 'a member'}?`
          }
          confirmLabel={asking.kind === 'remove' ? 'Remove member' : 'Change role'}
          icon={asking.kind === 'remove' ? Trash2 : ShieldCheck}
          variant={asking.kind === 'remove' ? 'danger' : 'primary'}
          onConfirm={confirm}
          onClose={() => setAsking(undefined)}
        >
          {asking.kind === 'remove'
            ? "They lose access right away. Their messages and comments stay, and their campaigns are left without an owner. This can't be undone, but you can add them again."
            : nextRole === 'admin'
              ? 'They will be able to manage the team and organization, including your own access.'
              : 'They will no longer be able to manage the team or organization.'}
        </ConfirmDialog>
      )}
    </>
  );
}
