import { Navigate, NavLink, Route, Routes } from 'react-router';
import Placeholder from './pages/Placeholder';

// Screens from docs/EXECUTION-PLAN.md Phase 6; each is a placeholder until built.
export default function App() {
  return (
    <div className="shell">
      <aside className="side">
        <div className="brand">Agentry</div>
        <NavLink to="/" end className="nav">
          Campaigns
        </NavLink>
        <NavLink to="/inbox" className="nav">
          Inbox
        </NavLink>
        <NavLink to="/team" className="nav">
          Team
        </NavLink>
      </aside>
      <main>
        <Routes>
          <Route path="/" element={<Placeholder title="Campaigns" />} />
          <Route path="/campaigns/:id/:tab?" element={<Placeholder title="Campaign" />} />
          <Route path="/inbox" element={<Placeholder title="Inbox" />} />
          <Route path="/team" element={<Placeholder title="Team" />} />
          <Route path="/login" element={<Placeholder title="Sign in" />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
