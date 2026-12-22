import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import MainLayout from './components/layout/MainLayout';
import { ToastProvider } from './components/ui/Toast';
import { RequireUser } from './lib/session';
import Campaign from './pages/Campaign';
import Campaigns from './pages/Campaigns';
import Dashboard from './pages/Dashboard';
import Execution from './pages/Execution';
import ExecutionLogs from './pages/ExecutionLogs';
import Inbox from './pages/Inbox';
import Login from './pages/Login';
import Settings from './pages/Settings';
import Streamer from './pages/Streamer';
import Streamers from './pages/Streamers';
import Workflows from './pages/Workflows';

// The canvas library is large, so it loads only with the editor.
const Workflow = lazy(() => import('./pages/Workflow'));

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
        {/* Its own full-window layout: the canvas needs the room. */}
        <Route
          path="/workflows/:id"
          element={
            <RequireUser>
              <Suspense fallback={<main aria-busy="true">Loading editor…</main>}>
                <Workflow />
              </Suspense>
            </RequireUser>
          }
        />
        <Route
          element={
            <RequireUser>
              <MainLayout />
            </RequireUser>
          }
        >
          <Route path="/" element={<Dashboard />} />
          <Route path="/campaigns" element={<Campaigns />} />
          <Route path="/campaigns/:id/:tab?" element={<Campaign />} />
          <Route path="/streamers" element={<Streamers />} />
          <Route path="/streamers/:id" element={<Streamer />} />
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
      </Routes>
    </ToastProvider>
  );
}
