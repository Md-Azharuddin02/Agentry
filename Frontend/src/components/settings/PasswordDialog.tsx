import type { User } from '@agentry/shared';
import { useState } from 'react';
import { api } from '../../lib/api';
import FormDialog from '../ui/FormDialog';
import Input from '../ui/Input';
import { useToast } from '../ui/Toast';

/** Changes your own password, or as an admin sets one for a teammate who is locked out. */
export default function PasswordDialog({ teammate, onClose }: { teammate?: User; onClose: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({ current: '', password: '', repeat: '' });
  const [checked, setChecked] = useState(false);
  const errors = {
    current: teammate || form.current ? undefined : 'Enter your current password.',
    password: form.password.length >= 8 ? undefined : 'Use at least 8 characters.',
    repeat: form.repeat === form.password ? undefined : "The passwords don't match.",
  };
  const shown: Partial<typeof errors> = checked ? errors : {};
  return (
    <FormDialog
      title={teammate ? `Set a new password for ${teammate.name}` : 'Change your password'}
      submitLabel={teammate ? 'Set password' : 'Change password'}
      onClose={onClose}
      onSubmit={async () => {
        setChecked(true);
        if (Object.values(errors).some(Boolean)) return false;
        const { current, password } = form;
        if (teammate) await api(`/users/${teammate.id}/password`, { method: 'PUT', body: { password } });
        else await api('/auth/password', { method: 'PUT', body: { current, password } });
        toast(teammate ? `New password set for ${teammate.name}` : 'Password changed');
      }}
    >
      <p>
        {teammate
          ? 'They are signed out everywhere. Share the new password with them privately: no email is sent.'
          : 'You stay signed in here and are signed out on your other devices.'}
      </p>
      {!teammate && (
        <Input
          label="Current password"
          type="password"
          autoComplete="current-password"
          value={form.current}
          error={shown.current}
          onChange={(e) => setForm({ ...form, current: e.target.value })}
        />
      )}
      <Input
        label="New password"
        type="password"
        autoComplete="new-password"
        hint="At least 8 characters."
        value={form.password}
        error={shown.password}
        onChange={(e) => setForm({ ...form, password: e.target.value })}
      />
      <Input
        label="Repeat new password"
        type="password"
        autoComplete="new-password"
        value={form.repeat}
        error={shown.repeat}
        onChange={(e) => setForm({ ...form, repeat: e.target.value })}
      />
    </FormDialog>
  );
}
