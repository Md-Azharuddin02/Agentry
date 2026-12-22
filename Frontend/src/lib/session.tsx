import type { CurrentUser } from '@agentry/shared';
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router';
import LoadState from '../components/ui/LoadState';
import { useApi } from './useApi';

const UserContext = createContext<{ user: CurrentUser; refresh: () => void } | null>(null);

/** The signed-in user. Call `refresh` after changing something it carries, such as the organization name. */
export function useSession() {
  const session = useContext(UserContext);
  if (!session) throw new Error('useSession needs RequireUser above it');
  return session;
}
export const useUser = () => useSession().user;

/** Shows the app only when signed in, and returns to it after signing in again. */
export function RequireUser({ children }: { children: ReactNode }) {
  const { data: user, error, reload, retry } = useApi<CurrentUser>('/auth/me');
  const [signedOut, setSignedOut] = useState(false);
  useEffect(() => {
    const onSignedOut = () => setSignedOut(true); // fired by api() on any 401
    window.addEventListener('agentry:signed-out', onSignedOut);
    return () => window.removeEventListener('agentry:signed-out', onSignedOut);
  }, []);
  const { pathname, search } = useLocation();
  if (signedOut) return <Navigate to={`/login?next=${encodeURIComponent(pathname + search)}`} replace />;
  if (!user) {
    return (
      <main>
        <LoadState what="your account" error={error} onRetry={retry} />
      </main>
    );
  }
  return <UserContext value={{ user, refresh: reload }}>{children}</UserContext>;
}
