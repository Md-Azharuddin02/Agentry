import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import MainLayout from './components/layout/MainLayout';
import ErrorBoundary from './components/ui/ErrorBoundary';
import { ToastProvider } from './components/ui/Toast';
import { RequireUser } from './lib/session';
import Dashboard from './pages/Dashboard';
import Login from './pages/Login';

// The first download has only the dashboard and sign-in, where people start.
const rest = () => import('./pages/rest');
const Campaign = lazy(() => rest().then((m) => ({ default: m.Campaign })));
const Campaigns = lazy(() => rest().then((m) => ({ default: m.Campaigns })));
const Execution = lazy(() => rest().then((m) => ({ default: m.Execution })));
const ExecutionLogs = lazy(() => rest().then((m) => ({ default: m.ExecutionLogs })));
const Inbox = lazy(() => rest().then((m) => ({ default: m.Inbox })));
const Onboarding = lazy(() => rest().then((m) => ({ default: m.Onboarding })));
const Settings = lazy(() => rest().then((m) => ({ default: m.Settings })));
const Streamer = lazy(() => rest().then((m) => ({ default: m.Streamer })));
const Streamers = lazy(() => rest().then((m) => ({ default: m.Streamers })));
const Workflows = lazy(() => rest().then((m) => ({ default: m.Workflows })));
const Workflow = lazy(() => import('./pages/Workflow'));
// For streamers, without an account, so it brings none of the team's pages along.
const Welcome = lazy(() => import('./pages/Welcome'));

// Component review page: `pnpm dev`, then /dev/components. Never part of a production build.
const Components = import.meta.env.DEV ? lazy(() => import('./dev/Components')) : null;

export default function App() {
  return (
    <ToastProvider>
      {__SAMPLE_DATA__ && (
        <aside className="sample-banner" aria-label="About this site">
          Sample data: nothing is sent or saved
        </aside>
      )}
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route
          path="/welcome/:token"
          element={
            <ErrorBoundary>
              <Suspense fallback={<main aria-busy="true">Loading…</main>}>
                <Welcome />
              </Suspense>
            </ErrorBoundary>
          }
        />
        <Route element={<RequireUser />}>
          {/* Its own full-window layout: the canvas needs the room. */}
          <Route
            path="/workflows/:id"
            element={
              <ErrorBoundary>
                <Suspense fallback={<main aria-busy="true">Loading editor…</main>}>
                  <Workflow />
                </Suspense>
              </ErrorBoundary>
            }
          />
          <Route element={<MainLayout />}>
            <Route path="/" element={<Dashboard />} />
            <Route path="/campaigns" element={<Campaigns />} />
            <Route path="/campaigns/:id/:tab?" element={<Campaign />} />
            <Route path="/streamers" element={<Streamers />} />
            <Route path="/streamers/:id" element={<Streamer />} />
            <Route path="/onboarding" element={<Onboarding />} />
            <Route path="/inbox" element={<Inbox />} />
            <Route path="/workflows" element={<Workflows />} />
            <Route path="/logs" element={<ExecutionLogs />} />
            <Route path="/logs/:id" element={<Execution />} />
            <Route path="/settings/:tab?" element={<Settings />} />
            <Route path="/team" element={<Navigate to="/settings/team" replace />} />
            {Components && (
              <Route
                path="/dev/components"
                element={
                  <Suspense>
                    <Components />
                  </Suspense>
                }
              />
            )}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Route>
      </Routes>
    </ToastProvider>
  );
}
