import { Suspense, useEffect, useRef } from 'react';
import { Outlet, useLocation, useNavigationType } from 'react-router';
import ErrorBoundary from '../ui/ErrorBoundary';
import LoadState from '../ui/LoadState';
import AppHeader from './AppHeader';
import AppSidebar from './AppSidebar';

export default function MainLayout() {
  const main = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  const opened = useNavigationType() === 'PUSH';
  // Opening a page starts at its top, for keyboard and screen reader users too. Tabs replace the address, so they keep focus.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once per page opened
  useEffect(() => {
    if (!opened) return;
    main.current?.focus({ preventScroll: true });
    main.current?.scrollTo(0, 0); // desktop
    window.scrollTo(0, 0); // smaller screens
  }, [pathname]);
  useEffect(() => {
    import('../../pages/rest').catch(() => {}); // ready before the first click; opening a page tries again
  }, []);
  return (
    <div className="shell">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <AppSidebar />
      <AppHeader />
      <main ref={main} id="main" tabIndex={-1}>
        <ErrorBoundary resetKey={pathname}>
          <Suspense fallback={<LoadState what="this page" onRetry={() => location.reload()} />}>
            <Outlet />
          </Suspense>
        </ErrorBoundary>
      </main>
    </div>
  );
}
