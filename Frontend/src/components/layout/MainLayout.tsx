import { useEffect, useRef } from 'react';
import { Outlet, useLocation, useNavigationType } from 'react-router';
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
    window.scrollTo(0, 0);
  }, [pathname]);
  return (
    <div className="shell">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <AppSidebar />
      <AppHeader />
      <main ref={main} id="main" tabIndex={-1}>
        <Outlet />
      </main>
    </div>
  );
}
