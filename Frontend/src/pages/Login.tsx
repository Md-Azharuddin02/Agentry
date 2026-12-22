import type { LoginInput, User } from '@agentry/shared';
import { CircleAlert } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Brand } from '../components/layout/AppSidebar';
import Button from '../components/ui/Button';
import Input from '../components/ui/Input';
import { api } from '../lib/api';
import { errorMessage } from '../lib/useApi';

export default function Login() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [form, setForm] = useState<LoginInput>({ email: '', password: '' });
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.title = 'Sign in · Agentry';
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.email.trim() || !form.password) return setError('Enter your email and password.');
    setBusy(true);
    setError(undefined);
    try {
      await api<User>('/auth/login', { method: 'POST', body: form });
      const next = params.get('next') ?? '/';
      // Only paths inside the app: "//other.site" would leave it.
      navigate(/^\/(?![/\\])/.test(next) ? next : '/', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <main className="login">
      <form className="panel panel-body" onSubmit={submit} noValidate>
        <div>
          <Brand />
          <h1>Sign in</h1>
        </div>
        {__SAMPLE_DATA__ && (
          <p className="note">Sign in as priya@northwind.example with any made-up password. Don't enter a real one.</p>
        )}
        {error && (
          <p role="alert" className="inline-error">
            <CircleAlert size={16} aria-hidden />
            {error}
          </p>
        )}
        <Input
          label="Email"
          type="email"
          autoComplete="username"
          value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })}
        />
        <Input
          label="Password"
          type="password"
          autoComplete="current-password"
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
        />
        <Button type="submit" variant="primary" loading={busy}>
          Sign in
        </Button>
      </form>
    </main>
  );
}
