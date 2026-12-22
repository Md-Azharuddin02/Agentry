import type { CreateUserInput, Role } from '@agentry/shared';
import { useState } from 'react';
import { api } from '../../lib/api';
import FormDialog from '../ui/FormDialog';
import Input from '../ui/Input';
import Select from '../ui/Select';

export default function AddMemberDialog({
  onAdded,
  onClose,
}: {
  onAdded: (name: string) => void;
  onClose: () => void;
}) {
  const [form, setForm] = useState<CreateUserInput>({ name: '', email: '', password: '', role: 'member' });
  const [checked, setChecked] = useState(false);
  const errors = {
    name: form.name.trim() ? undefined : 'Enter a name.',
    email: /^\S+@\S+\.\S+$/.test(form.email.trim()) ? undefined : 'Enter a valid email address.',
    password: form.password.length >= 8 ? undefined : 'Use at least 8 characters.',
  };
  const shown: Partial<typeof errors> = checked ? errors : {};
  return (
    <FormDialog
      title="Add team member"
      submitLabel="Add member"
      onClose={onClose}
      onSubmit={async () => {
        setChecked(true);
        if (Object.values(errors).some(Boolean)) return false;
        await api('/users', { method: 'POST', body: form });
        onAdded(form.name.trim());
      }}
    >
      <Input
        label="Name"
        autoComplete="off"
        value={form.name}
        error={shown.name}
        onChange={(e) => setForm({ ...form, name: e.target.value })}
      />
      <Input
        label="Email"
        type="email"
        autoComplete="off"
        value={form.email}
        error={shown.email}
        onChange={(e) => setForm({ ...form, email: e.target.value })}
      />
      <Input
        label="Password"
        type="password"
        autoComplete="new-password"
        hint="At least 8 characters. Share it with them privately: no invitation is sent."
        value={form.password}
        error={shown.password}
        onChange={(e) => setForm({ ...form, password: e.target.value })}
      />
      <Select label="Role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
        <option value="member">Member</option>
        <option value="admin">Admin</option>
      </Select>
    </FormDialog>
  );
}
